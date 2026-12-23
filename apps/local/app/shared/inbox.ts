import { heldAt, turnOf } from "@treefy/core";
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
  /** Its PRs, one in each repo that has one, the open ones first (perRepo); else its branch with none, as the PRs' graph has it. */
  prs?: readonly Pr[];
  /** ISO 8601: its newest commit. */
  date?: string;
  /** The worktree its branch is checked out in has uncommitted changes. */
  dirty?: boolean;
  rev?: string;
  /** The head its review read in each repo, by its path (headsOf): what its marks and an approval here are for. */
  heads?: Readonly<Record<string, string>>;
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

/** A branch no longer anyone's turn sits out of the inbox and G, unless a PR of it is open or draft, or its worktree has uncommitted changes. */
export const benched = (c: Pick<Change, "stale" | "prs" | "dirty">) =>
  !!c.stale &&
  !c.prs?.some((p) => p.state === "open" || p.state === "draft") &&
  !c.dirty;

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

const live = (p: Pr) =>
  p.state === "open" || p.state === "draft" || p.state === "local";

/**
 * The section a change sits in, why in a few words, and what to do next, by all of its PRs, a word on one of several naming it; none
 * for closed PRs, or ones merged over a week ago whose branch is gone. Merged, every one: clean-up offered while its branch is here
 * and hasn't moved past what merged. The agent's: a must-fix open or changes requested, or on GitHub for a PR not reviewed here.
 * Ready to merge: approved here or on GitHub, or every change reviewed, its checks passing or running; failing checks or a conflict
 * with its base make it the agent's again. In progress: still being written, with no verdict and nothing looked at as it is: a draft,
 * uncommitted changes, a commit in the last few minutes. Else yours: ready, or new since you looked. A branch that is no longer
 * anyone's turn (in the integration branch already, gone on origin, or idle) sits in none, but merged lately, unless an open PR or
 * uncommitted changes in its worktree say it's live.
 */
export function sortOf(c: Change, now = Date.now()): Sorted | undefined {
  const prs = c.prs ?? [];
  const merged = (p: Pr) =>
    p.state === "merged" && (c.kind === "pr" || !p.sha || p.tip === p.sha);
  const done = prs.filter((p) => p.state !== "closed");
  if (done.length && done.every(merged)) {
    const here = done.filter((p) => p.entry);
    if (here.length && c.into) {
      return {
        section: "merged",
        why: "merged; other PRs merge into its branch, which stays",
      };
    }
    if (here.length) {
      return {
        section: "merged",
        why: here.some((p) => p.worktree)
          ? "merged; its branch and worktree are still here"
          : "merged; its branch is still here",
        next: "cleanup",
      };
    }
    return done.some((p) => p.closed && now - Date.parse(p.closed) < LATELY)
      ? { section: "merged", why: "merged" }
      : undefined;
  }
  // A closed or merged PR is no longer the branch's
  const open = prs.filter(live);
  if (c.kind === "pr" && !open.length) {
    return undefined;
  }
  if (benched({ stale: c.stale, prs: open, dirty: c.dirty })) {
    return undefined;
  }
  const look: Next =
    c.kind === "pr" && !open.some((p) => p.entry) ? "checkout" : "review";
  // Which of several a word is on: `app #12`
  const which = (p: Pr) =>
    `${p.repo ? `${folder(p.repo)} ` : ""}${p.number ? `#${p.number}` : p.head}`;
  const only = open.length < 2;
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
  const asks = open.find((p) => p.review === "changes");
  if (!t && asks) {
    return {
      section: "agent",
      why: `changes requested on GitHub${only ? "" : ` in ${which(asks)}`}`,
      next: look,
    };
  }
  // Looked at as it is now: nothing in it was written since
  const looked = !!c.seen && c.rev !== undefined && heldAt(c.seen.rev, c.rev);
  const draft = open.find((p) => p.state === "draft");
  if (draft && !looked) {
    return {
      section: "writing",
      why: only ? "a draft PR" : `${which(draft)} is a draft`,
      next: look,
    };
  }
  const how =
    t?.state === "changes"
      ? undefined
      : t?.state === "approved"
        ? "approved"
        : open.length && open.every((p) => p.review === "approved")
          ? "approved on GitHub"
          : c.marked
            ? "every change reviewed"
            : undefined;
  if (how) {
    const fails = open.find((p) => p.checks?.state === "fail");
    if (fails) {
      return {
        section: "agent",
        why: `${how}, but ${only ? "its" : `${which(fails)}'s`} checks fail`,
        next: look,
      };
    }
    const clash = open.find((p) => p.merge === "conflicts");
    if (clash) {
      return {
        section: "agent",
        why: `${how}, but ${only ? "it" : which(clash)} conflicts with ${clash.base}`,
        next: look,
      };
    }
    const merges = open.filter(
      (p) => p.state === "open" && !!p.number && !!p.sha
    );
    // GitHub merges its own head: one reviewed here only when it's the head this review read, unless GitHub approved it
    const unseen = merges.find(
      (p) => p.review !== "approved" && c.heads?.[p.repo ?? ""] !== p.sha
    );
    const checks = open.flatMap((p) => p.checks?.state ?? []);
    const why = [
      how,
      checks.length &&
        (checks.includes("pending") ? "checks running" : "checks passing"),
      c.kind === "worktree"
        ? "not committed yet"
        : draft
          ? only
            ? "still a draft"
            : `${which(draft)} still a draft`
          : !open.some((p) => p.number) && "no PR yet",
      unseen &&
        `GitHub's head${only ? "" : ` of ${which(unseen)}`} isn't the one reviewed here`,
    ]
      .filter(Boolean)
      .join(", ");
    if (open.length && open.every((p) => p.auto)) {
      return { section: "merge", why: `${why}; auto-merge on` };
    }
    return {
      section: "merge",
      why,
      next:
        merges.length && merges.length === open.length && !unseen
          ? "merge"
          : look,
    };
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
        : open.some((p) => p.review === "required")
          ? "review required"
          : open.some((p) => p.entry)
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

/** A row of the inbox: a branch or worktree here, or a branch origin has a PR for, with its PRs; or PRs with no row, by the first one's id. */
export interface Row {
  id: string;
  entry?: Entry;
  /** One in each repo that has one, the open ones first; else its branch with none, as the PRs' graph has it. */
  prs: Pr[];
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

/** A repo's folder, by its path from the workspace's top. */
export const folder = (repo = "") => repo.slice(repo.lastIndexOf("/") + 1);

/** The change a PR is reviewed as: its branch's here, else, open, origin's copy of it (ADR-121); none for a fork's or one not fetched. */
export const reviewOf = (p: Pr) =>
  p.entry ?? (p.origin ? `branch:${p.head}` : undefined);

/** A branch's PRs, the one it reads as in each repo (byRank): the open ones first, then in their repos' order. */
export const perRepo = (prs: readonly Pr[]): Pr[] =>
  [...Map.groupBy(prs, (p) => p.repo).values()]
    .map((its) => its.toSorted(byRank)[0]!)
    .sort((a, b) => Number(live(b)) - Number(live(a)));

/**
 * Every branch and worktree here, and each branch origin has a PR for (`away`), a branch with its PRs, one in each repo; then the PRs
 * with no row: whose branch isn't here nor on origin, or is here with no change of its own left; those of one branch name in several
 * repos are one row, the newest of each. A branch with no PR is its own row only; a commit is none.
 */
export function rowsOf(
  entries: readonly Entry[],
  prs: readonly Pr[],
  away: readonly Entry[] = []
): Row[] {
  const changes = [
    ...entries.filter((e) => e.target.kind !== "commit"),
    ...away,
  ];
  const ids = new Set(changes.map((e) => e.id));
  const by = Map.groupBy(prs.filter(holds), reviewOf);
  const rows = changes.map((e): Row => {
    const its = by.get(e.id) ?? [];
    const open = its.filter((p) => p.number);
    const dirty = !!e.worktree && ids.has(`worktree:${e.worktree}`);
    return {
      id: e.id,
      entry: e,
      prs: perRepo(open.length ? open : its),
      ...(dirty && { dirty }),
    };
  });
  const loose = new Map<string, Row[]>();
  for (const p of prs
    .filter((x) => x.number && !ids.has(reviewOf(x) ?? ""))
    .toSorted((a, b) => Date.parse(b.created) - Date.parse(a.created))) {
    const same = loose.get(p.head) ?? [];
    const row = same.find((r) => !r.prs.some((x) => x.repo === p.repo));
    if (row) {
      row.prs = perRepo([...row.prs, p]);
    } else {
      loose.set(p.head, [...same, { id: p.id, prs: [p] }]);
    }
  }
  return [...rows, ...[...loose.values()].flat()];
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
