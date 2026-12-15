import { turnOf } from "@treefy/core";
import type { Seen, Verdict } from "@treefy/core";

import type { Entry, Lane, Note, Pr } from "../types";

/** The inbox's sections, in Overview's order: your turn, the agent's, ready to merge, in progress, merged lately. */
export const SECTIONS = [
  "yours",
  "agent",
  "merge",
  "writing",
  "merged",
] as const;
export type Section = (typeof SECTIONS)[number];
/** What's next, in Overview's order: the sections waiting on someone, then where work stands (each branch against the base), then merged lately. */
export const OVERVIEW = [
  ...SECTIONS.filter((s) => s !== "merged"),
  "lanes",
  "merged",
] as const;

/** What a row offers next: its review, Merge when ready, Clean up, or Review in a worktree for a PR whose branch isn't here. */
export type Next = "review" | "merge" | "cleanup" | "checkout";

/** How long a change still counts as being written after its newest commit. */
export const WRITING = 5 * 60_000;
/** How long a merged PR whose branch is gone stays in merged lately. */
export const LATELY = 7 * 86_400_000;

/** A change as the inbox sorts it: what turnOf reads (its revision once its review is read), and what its PR and worktree say. */
export interface Change {
  kind: "branch" | "worktree" | "pr";
  pr?: Pr;
  /** ISO 8601: its newest commit. */
  date?: string;
  /** The worktree its branch is checked out in has uncommitted changes. */
  dirty?: boolean;
  rev?: string;
  /** The head its review read in its own repo (headOf): what its marks and an approval here are for. */
  head?: string;
  notes?: readonly Note[];
  seen?: Seen;
  verdict?: Verdict;
  /** Every change of it marked reviewed here. */
  marked?: boolean;
  /** A PR whose branch isn't here changed since you looked (isNews). */
  news?: boolean;
  /** Other PRs merge into its branch (the base, a dev or main): never one to clean up. */
  into?: boolean;
  /** A branch no longer anyone's turn, and why (Entry's stale). */
  stale?: Entry["stale"];
}

/** A branch no longer anyone's turn sits out of the inbox and G, unless its PR is open or draft, or its worktree has uncommitted changes. */
export const benched = (c: Pick<Change, "stale" | "pr" | "dirty">) =>
  !!c.stale && c.pr?.state !== "open" && c.pr?.state !== "draft" && !c.dirty;

export interface Sorted {
  section: Section;
  why: string;
  next?: Next;
}

/** A row's why that only says what its section's title does, which its row leaves out: waiting on your review, under Your turn. */
const ECHOES: Partial<Record<Section, string>> = {
  yours: "waiting on your review",
  merged: "merged",
};
export const echoes = (s: Sorted) => ECHOES[s.section] === s.why;

const live = (p?: Pr) =>
  !!p && (p.state === "open" || p.state === "draft" || p.state === "local");

/**
 * The section a change sits in, why in a few words, and what to do next; none for a closed PR, or one merged over a week ago whose
 * branch is gone. Merged: clean-up offered while its branch is here and hasn't moved past what merged. The agent's: a must-fix
 * open or changes requested, or on GitHub for a PR not reviewed here. Ready to merge: approved here or on GitHub, or every change
 * reviewed, its checks passing or running; failing checks or a conflict with its base make it the agent's again. In progress:
 * still being written, with no verdict and nothing looked at as it is: a draft, uncommitted changes, a commit in the last few
 * minutes. Else yours: ready, or new since you looked. A branch that is no longer anyone's turn (in the integration branch already, gone
 * on origin, or idle) sits in none, but merged lately, unless an open PR or uncommitted changes in its worktree say it's live.
 */
export function sortOf(c: Change, now = Date.now()): Sorted | undefined {
  const p = c.pr;
  const look: Next = c.kind === "pr" && !p?.entry ? "checkout" : "review";
  if (p?.state === "merged" && (c.kind === "pr" || !p.sha || p.tip === p.sha)) {
    if (p.entry && c.into) {
      return {
        section: "merged",
        why: "merged; other PRs merge into its branch, which stays",
      };
    }
    if (p.entry) {
      return {
        section: "merged",
        why: p.worktree
          ? "merged; its branch and worktree are still here"
          : "merged; its branch is still here",
        next: "cleanup",
      };
    }
    return p.closed && now - Date.parse(p.closed) < LATELY
      ? { section: "merged", why: "merged" }
      : undefined;
  }
  // A closed or merged PR is no longer the branch's
  const pr = live(p) ? p : undefined;
  if (c.kind === "pr" && !pr) {
    return undefined;
  }
  if (benched({ stale: c.stale, pr, dirty: c.dirty })) {
    return undefined;
  }
  const t =
    c.rev === undefined
      ? undefined
      : turnOf({
          rev: c.rev,
          notes: c.notes ?? [],
          seen: c.seen,
          verdict: c.verdict,
        });
  if (t?.turn === "agent") {
    return { section: "agent", why: t.why, next: look };
  }
  if (!t && pr?.review === "changes") {
    return { section: "agent", why: "changes requested on GitHub", next: look };
  }
  // Looked at as it is now: nothing in it was written since
  const looked = !!c.seen && c.seen.rev === c.rev;
  if (pr?.state === "draft" && !looked) {
    return { section: "writing", why: "a draft PR", next: look };
  }
  const how =
    t?.state === "changes"
      ? undefined
      : t?.state === "approved"
        ? "approved"
        : pr?.review === "approved"
          ? "approved on GitHub"
          : c.marked
            ? "every change reviewed"
            : undefined;
  if (how) {
    if (pr?.checks?.state === "fail") {
      return {
        section: "agent",
        why: `${how}, but its checks fail`,
        next: look,
      };
    }
    if (pr?.merge === "conflicts") {
      return {
        section: "agent",
        why: `${how}, but it conflicts with ${pr.base}`,
        next: look,
      };
    }
    const open = pr?.state === "open" && !!pr.number && !!pr.sha;
    // GitHub merges its own head: one reviewed here only when it's the head this review read, unless GitHub approved it
    const unseen = open && pr?.review !== "approved" && c.head !== pr?.sha;
    const why = [
      how,
      pr?.checks &&
        (pr.checks.state === "pending" ? "checks running" : "checks passing"),
      c.kind === "worktree"
        ? "not committed yet"
        : pr?.state === "draft"
          ? "still a draft"
          : !pr?.number && "no PR yet",
      unseen && "GitHub's head isn't the one reviewed here",
    ]
      .filter(Boolean)
      .join(", ");
    if (pr?.auto) {
      return { section: "merge", why: `${why}; auto-merge on` };
    }
    return { section: "merge", why, next: open && !unseen ? "merge" : look };
  }
  const fresh = c.date !== undefined && now - Date.parse(c.date) < WRITING;
  if (
    !c.verdict &&
    !t?.state &&
    !looked &&
    (c.kind === "worktree" || c.dirty || fresh)
  ) {
    return {
      section: "writing",
      why:
        c.kind === "worktree"
          ? "uncommitted changes"
          : c.dirty
            ? "uncommitted changes in its worktree"
            : "committed in the last few minutes",
      next: look,
    };
  }
  if (c.kind === "pr") {
    return {
      section: "yours",
      why: c.news
        ? "changed since you looked"
        : pr!.review === "required"
          ? "review required"
          : pr!.entry
            ? "no change of its own here"
            : "its branch isn't here",
      next: look,
    };
  }
  return {
    section: "yours",
    why: t?.why ?? (c.seen ? "waiting on your review" : "not reviewed yet"),
    next: "review",
  };
}

/**
 * Whose turn a change is, as the app says it: turnOf's; but a commit already in the integration branch with nothing asked of it,
 * no changes requested and no approval, is done, no one's to review. One with changes asked for or approved keeps that state.
 */
export function turnFor(
  e: Pick<Entry, "integrated"> | undefined,
  x: Parameters<typeof turnOf>[0]
) {
  const t = turnOf(x);
  return e?.integrated && !t.state
    ? { turn: "done" as const, why: `already in ${e.integrated}` }
    : t;
}

/**
 * The change a lane of where work stands opens, and whose section it shows: its branch's; its worktree's when only uncommitted changes
 * there show it, as a fresh agent's worktree has, since its branch has none of its own to review.
 */
export const laneEntry = (l: Lane, dirty: ReadonlySet<string>) =>
  l.ahead === 0 && l.worktree && dirty.has(l.worktree)
    ? `worktree:${l.worktree}`
    : `branch:${l.name}`;

/** A row of the inbox: a branch or worktree here, with its branch's PR; or a PR with no row here, by its own id. */
export interface Row {
  id: string;
  entry?: Entry;
  pr?: Pr;
  /** The worktree its branch is checked out in has uncommitted changes. */
  dirty?: boolean;
}

const RANK: Record<Pr["state"], number> = {
  open: 0,
  draft: 0,
  local: 1,
  merged: 2,
  closed: 3,
};

/** Whether a PR is the one its branch here reads as: open or draft, or merged or closed while the branch is where it was then. */
export const holds = (p: Pr) =>
  (p.state !== "merged" && p.state !== "closed") || !p.sha || p.tip === p.sha;

/** A branch's PRs in the order it takes the first: an open or draft one, then merged, then closed, the newest first. */
export const byRank = (a: Pr, b: Pr) =>
  RANK[a.state] - RANK[b.state] || (b.number ?? 0) - (a.number ?? 0);

/**
 * Every branch and worktree here, a branch with its PR (an open or draft one first, then the newest), then each PR whose branch
 * has no row: not here, or here with no change of its own left. A branch with no PR is its own row only; a commit is none.
 */
export function rowsOf(entries: Entry[], prs: Pr[]): Row[] {
  const ids = new Set(
    entries.filter((e) => e.target.kind !== "commit").map((e) => e.id)
  );
  const rows: Row[] = entries.flatMap((e) => {
    if (e.target.kind === "commit") {
      return [];
    }
    const name = e.target.kind === "branch" ? e.target.name : undefined;
    const pr = prs
      .filter((p) => p.head === name && p.entry === e.id && holds(p))
      .sort(byRank)[0];
    const dirty = !!e.worktree && ids.has(`worktree:${e.worktree}`);
    return [{ id: e.id, entry: e, ...(pr && { pr }), ...(dirty && { dirty }) }];
  });
  for (const p of prs) {
    if (p.number && !(p.entry && ids.has(p.entry))) {
      rows.push({ id: p.id, pr: p });
    }
  }
  return rows;
}

/** The sections with rows, in their order, each newest first: a row with no date, a worktree being written, first. */
export function groupOf<T extends { sorted: Sorted; date?: string }>(
  rows: T[]
): [Section, T[]][] {
  const at = (r: T) => (r.date ? Date.parse(r.date) : Infinity);
  return SECTIONS.flatMap((s) => {
    const mine = rows
      .filter((r) => r.sorted.section === s)
      .sort((a, b) => at(b) - at(a));
    return mine.length ? [[s, mine] as [Section, T[]]] : [];
  });
}
