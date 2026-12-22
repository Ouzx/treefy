import { computed, signal } from "@preact/signals";
import { excused, openFlags } from "@treefy/core";
import type { Bodies, Review } from "@treefy/core";

import { name, project, reviewed, walks } from "../store";
import type { Route, View } from "../store";
import type { Entry, Note, Pr, PrGraph, Project } from "../types";
import { benched, byRank, holds } from "./inbox";
import { few } from "./queue";

const live = (p: Pr) => p.state !== "merged" && p.state !== "closed";

/** The head a review read in its own repo: marks and an approval here are for that commit alone, so a merge goes by it. */
export const headOf = (r?: Pick<Review, "repos">) =>
  r?.repos.find((x) => x.path === "")?.head || undefined;

/**
 * The stack a review's branch sits in, from the bottom up: the PRs it's stacked on, it, then the one stacked on it and so on up, one
 * still open before one merged or closed, else the first opened. None when it's alone, or no PR or branch has that entry.
 */
export function stackOf(prs: Pr[], entry: string): Pr[] | undefined {
  const me = prs.find((p) => p.entry === entry);
  if (!me) {
    return undefined;
  }
  const byId = new Map(prs.map((p) => [p.id, p]));
  const chain = [me];
  for (
    let p = byId.get(me.parent ?? "");
    p && !chain.includes(p);
    p = byId.get(p.parent ?? "")
  ) {
    chain.unshift(p);
  }
  for (let p: Pr | undefined = me; p;) {
    const at: Pr = p;
    p = prs
      .filter((q) => q.parent === at.id && !chain.includes(q))
      .sort(
        (a, b) =>
          Number(live(b)) - Number(live(a)) ||
          Date.parse(a.created) - Date.parse(b.created)
      )[0];
    if (p) {
      chain.push(p);
    }
  }
  return chain.length > 1 ? chain : undefined;
}

/** Something that's yours to look at now: an agent's branch with new commits, or a PR whose checks started failing. */
export interface Turn {
  kind: "commits" | "checks";
  pr: Pr;
}

/**
 * What changed between two reads of the PRs that's yours to look at: a branch here with new commits, or new, but not the base nor
 * the one your own checkout is on (`mine`); a PR whose branch is here and whose checks started failing. A branch that became a PR
 * is the same branch.
 */
export function turns(before: PrGraph, after: PrGraph, mine?: string): Turn[] {
  const out: Turn[] = [];
  for (const p of after.prs) {
    const was = before.prs.find(
      (q) => q.head === p.head && (q.id === p.id || q.tip)
    );
    if (
      p.tip &&
      p.head !== after.base &&
      p.head !== mine &&
      was?.tip !== p.tip
    ) {
      out.push({ kind: "commits", pr: p });
    }
    if (
      p.entry &&
      p.checks?.state === "fail" &&
      before.prs.find((q) => q.id === p.id)?.checks?.state !== "fail"
    ) {
      out.push({ kind: "checks", pr: p });
    }
  }
  return out;
}

/** The notes your agent answered since the last read: one that gained a reply, or was resolved. */
export const answered = (before: Note[], after: Note[]) =>
  after.filter(
    (n) =>
      (n.reply || n.resolved) &&
      before.some((b) => b.id === n.id && !b.reply && !b.resolved)
  );

/**
 * The note the PR body's panel adds to the review session: your agent answers the flags still open, keeping your answers, and opens
 * the change's PR, or updates it, with the body treefy writes, as the treefy skill's pull-request steps say.
 */
/**
 * The note that asks your agent to explain the code no node explains, as a must-fix naming each of its files once; none when every
 * change has a node.
 */
export function explainAsk(r: Pick<Review, "flags">) {
  const files = [
    ...new Set(
      r.flags.flatMap((f) => (f.kind === "unexplained" ? [f.file] : []))
    ),
  ].sort();
  return files.length
    ? {
        kind: "must-fix" as const,
        text: [
          "No node in any tree doc explains this code. For each file, point a tree doc's node at it, or add the node to the flow it belongs to, as the treefy skill says, so the review reads it by its flow. Then `treefy review` flags none of it.",
          "",
          ...few(files, "treefy review").map((f) => `- ${f}`),
        ].join("\n"),
      }
    : undefined;
}

/** Whether this change's notes already hold this request, still open: then it isn't sent again. */
export const asked = (notes: readonly Note[], entry: string, text: string) =>
  notes.some((n) => n.entry === entry && !n.resolved && n.text === text);

export function prAsk(
  r: Pick<Review, "flags">,
  answers: Record<string, string>
) {
  const said = r.flags.filter((f) => answers[f.text]?.trim());
  const open = r.flags.filter((f) => !answers[f.text]?.trim());
  const pr =
    "Then open or update the PR for this change with the body treefy writes, as the treefy skill's pull-request steps say: `treefy review --body`, each flag answered on its line, `treefy check`, then `treefy files` under `## Changed files`.";
  if (!r.flags.length) {
    return `This change has no flags. ${pr.replace("Then open", "Open")}`;
  }
  return [
    open.length
      ? `Answer the open flags of this change in its PR body, or fix what they point at: ${open.length === 1 ? "one is" : `${open.length} are`} still open.`
      : "Every flag is answered.",
    ...(open.length ? ["", "Open:", ...open.map((f) => `- ${f.text}`)] : []),
    ...(said.length
      ? [
          "",
          "My answers so far, to keep:",
          ...said.map((f) => `- ${f.text} → ${answers[f.text]!.trim()}`),
        ]
      : []),
    "",
    open.length ? pr : pr.replace("Then open", "Open"),
  ].join("\n");
}

/** Each change's PRs, by its review entry: one in each repo it has one in, the open ones first. */
type ByEntry = ReadonlyMap<string, readonly Pr[]>;

/**
 * Each branch here's PRs, one in each repo that has one: there, an open or draft one before a merged or closed one, the newest first;
 * a merged or closed one only while its branch is where it was then. The open ones first, then in their repos' order; a branch with
 * no PR has none.
 */
export function prsByEntry(prs: readonly Pr[]): ByEntry {
  const out = new Map<string, Pr[]>();
  for (const its of Map.groupBy(prs, (p) => p.repo).values()) {
    const seen = new Set<string>();
    for (const p of its
      .filter((x) => x.entry && x.number && holds(x))
      .sort(byRank)) {
      if (!seen.has(p.entry!)) {
        seen.add(p.entry!);
        out.set(p.entry!, [...(out.get(p.entry!) ?? []), p]);
      }
    }
  }
  for (const its of out.values()) {
    its.sort((a, b) => Number(live(b)) - Number(live(a)));
  }
  return out;
}

/** The PR graph outside the atlas, by project: the strip over a stacked review reads it (modules/prs/Prs.tsx#readPrs). */
export const graph = signal<{ at: string; g: PrGraph } | undefined>(undefined);
/** The PRs of the repos inside a workspace, each with its `repo`, read with its own. */
export const inside = signal<{ at: string; prs: Pr[] } | undefined>(undefined);

/** Every PR of the project's repos last read, its own first; none before they're read. */
export const allPrs = computed(() => [
  ...(graph.value?.at === name.value ? graph.value.g.prs : []),
  ...(inside.value?.at === name.value ? inside.value.prs : []),
]);
const byEntry = computed(() => prsByEntry(allPrs.value));
/** Each branch here's PRs, by its review entry, as the PRs last read say. */
export const prsHere = () => byEntry.value;

/** A repo's name, by its path from the workspace's top: its folder's; the workspace's own, "", the project's. */
export const repoName = (path = "") =>
  path.slice(path.lastIndexOf("/") + 1) || name.value;

/** The names of the repos a change is in, in a workspace of several; none where one repo is all there is. */
export function reposOf(e: Entry) {
  const variants = project.value?.catalog.variants ?? [];
  return variants.some((v) => v.repos.some(Boolean))
    ? (variants.find((v) => v.id === e.id)?.repos ?? [""]).map(repoName)
    : [];
}

/** A PR by its number, with its repo's name when it's in one inside, or when others are beside it (`named`): `#7`, `app #7`. */
export const refOf = (p: Pr, named = false) =>
  `${p.repo || named ? `${repoName(p.repo)} ` : ""}#${p.number}`;
/** A change's PRs so, one after the other: `app #7, web #3`. */
export const refsOf = (prs: readonly Pr[], sep = ", ") =>
  prs.map((p) => refOf(p, prs.length > 1)).join(sep);

/** What the PR of each repo a change is in answers its flags with, by the repo's path in the change: read as `openFlags` does. */
export const bodiesOf = (entry: string): Bodies =>
  Object.fromEntries(
    (prsHere().get(entry) ?? []).flatMap((p) =>
      p.said ? [[p.repo ?? "", p.said]] : []
    )
  );

const words = new WeakMap<
  Review,
  { bodies: string; by: Map<string, string> }
>();
/** Each file of a change its agent says needs no node, and why: worked out once a review, as each of its cards asks. */
export function excusedIn(entry: string, r: Review) {
  const bodies = bodiesOf(entry);
  const key = JSON.stringify(bodies);
  let said = words.get(r);
  if (said?.bodies !== key) {
    said = {
      bodies: key,
      by: new Map(excused(r, bodies).map((x) => [x.file, x.why])),
    };
    words.set(r, said);
  }
  return said.by;
}

/** A change's flags no one answered yet: not in its PR's body, nor by you. What a red number counts. */
export const openIn = (entry: string, r: Pick<Review, "repos" | "flags">) =>
  openFlags(r, bodiesOf(entry), reviewed.value[entry]?.answers);

/** Each change's PRs: a branch's own, and a worktree's its branch's, the branch checked out in that worktree. */
export function withWorktrees(entries: readonly Entry[], by: ByEntry) {
  const out = new Map(by);
  for (const e of entries) {
    const at = e.target.kind === "worktree" ? e.target.path : undefined;
    const b = at && entries.find((x) => x.worktree === at && by.has(x.id));
    if (b) {
      out.set(e.id, by.get(b.id)!);
    }
  }
  return out;
}

/**
 * The change picker's groups: the PRs first, each once with its worktree right after it, then the branches and worktrees with none,
 * then the branches only origin has (`remote`, ADR-121), then the commits; each with what it says when it has none. While gh hasn't
 * answered (`loading`), the PRs say so, and the branches say nothing of having none, as some of them may be PRs.
 */
export function pickerGroups(
  entries: readonly Entry[],
  by: ByEntry,
  loading = false,
  remote: readonly Entry[] = []
) {
  const all = withWorktrees(entries, by);
  const rows = (keep: (e: Entry) => boolean) =>
    entries
      .filter(keep)
      .map((entry) => ({ entry, prs: all.get(entry.id) ?? [] }));
  const prs = rows((e) => all.has(e.id));
  // A PR's rows together, where its first one stands
  const firsts = prs.map((r) => r.prs[0]);
  return [
    {
      title: "Pull requests",
      rows: prs.sort(
        (a, b) => firsts.indexOf(a.prs[0]) - firsts.indexOf(b.prs[0])
      ),
      empty: loading ? "Loading PRs…" : "No pull request",
      loading,
    },
    {
      title: "Branches and worktrees",
      rows: [
        ...rows((e) => e.target.kind !== "commit" && !all.has(e.id)),
        ...remote.map((entry) => ({ entry, prs: [] })),
      ],
      empty: loading ? "" : "No other branch",
      loading: false,
    },
    {
      title: "Commits",
      rows: rows((e) => e.target.kind === "commit"),
      empty: "No commit",
      loading: false,
    },
  ];
}

/** A change by its id: one here, else a branch only origin has (ADR-121). */
export const entryIn = (
  p: Pick<Project, "entries" | "remote">,
  id: string | undefined
) => [...p.entries, ...(p.remote ?? [])].find((e) => e.id === id);

/**
 * A branch's place in the change picker, small and quiet (ADR-121): here alone, origin alone, or both, with how far it is ahead of
 * origin's and behind it when they differ; its words in full for its tooltip. None for a worktree or a commit, which are here.
 */
export function placeMark(e: Entry) {
  if (e.place === "local") {
    return { text: "local", title: "Here only: not on origin" };
  }
  if (e.place === "origin") {
    return {
      text: "origin",
      title: "On origin only: reviewed as origin has it, nothing checked out",
    };
  }
  if (e.place !== "both") {
    return undefined;
  }
  const { ahead = 0, behind = 0 } = e;
  const off = [
    ...(ahead
      ? [`${ahead} commit${ahead === 1 ? "" : "s"} ahead of origin's`]
      : []),
    ...(behind ? [`${behind} behind`] : []),
  ];
  return {
    text: [
      "both",
      ...(ahead ? [`↑${ahead}`] : []),
      ...(behind ? [`↓${behind}`] : []),
    ].join(" "),
    title: off.length
      ? `Here and on origin: ${off.join(", ")}`
      : "Here and on origin, the same",
  };
}

/** Every change in the picker's order, as the box lists them: the PRs first, then the branches and worktrees with none, then the commits. */
export const changesOf = (entries: readonly Entry[], by: ByEntry) =>
  pickerGroups(entries, by).flatMap((g) => g.rows);

/**
 * A change's name as it's read: a PR's number and title, its branch and the one it merges into beneath (`wt/x → main`); PRs in several
 * repos, the first one's title, each one's repo and number beneath; else its label and its newest commit's subject. In a workspace,
 * the repos it's in (`repos`, reposOf) first beneath.
 */
export function titleOf(
  e: Entry,
  prs: readonly Pr[] = [],
  repos: readonly string[] = []
) {
  const [pr] = prs;
  const beneath = (...parts: (string | undefined)[]) =>
    parts.filter(Boolean).join(" · ") || undefined;
  return pr && prs.length > 1
    ? { title: pr.title, sub: beneath(refsOf(prs, " · "), e.label) }
    : pr
      ? {
          title: `#${pr.number} ${pr.title}`,
          sub: beneath(
            repos.length ? repoName(pr.repo) : "",
            pr.base ? `${e.label} → ${pr.base}` : e.label
          ),
        }
      : { title: e.label, sub: beneath(repos.join(", "), e.subject) };
}

/**
 * The change Review opens on with none picked: the first with an open or draft PR, else the first branch or worktree, else the first
 * commit; never a branch that is no longer anyone's turn, as the inbox leaves it out (`benched`). None when that is all there is.
 */
export function leadEntry(entries: readonly Entry[], by: ByEntry) {
  const ids = new Set(entries.map((e) => e.id));
  const due = (e: Entry) =>
    !benched({
      stale: e.stale,
      pr: by.get(e.id)?.[0],
      dirty: !!e.worktree && ids.has(`worktree:${e.worktree}`),
    });
  return (
    entries.find((e) => {
      const p = by.get(e.id)?.[0];
      return p?.state === "open" || p?.state === "draft";
    }) ??
    entries.find((e) => e.target.kind !== "commit" && due(e)) ??
    entries.find(due)
  );
}

/** Where a view opens: on the change open; Review, the Wizard and Diff on the lead change when none is; the PRs on the open change's PR, picked. */
export function viewOn(
  view: View,
  entries: readonly Entry[],
  by: ByEntry,
  open?: string
): Route {
  const entry =
    open ??
    (view === "review" || walks(view) || view === "diff"
      ? leadEntry(entries, by)?.id
      : undefined);
  // The PRs page has the project's own alone
  const pr =
    view === "prs" && entry
      ? withWorktrees(entries, by)
          .get(entry)
          ?.find((p) => !p.repo)?.id
      : undefined;
  return { view, ...(entry && { entry }), ...(pr && { pr }) };
}
