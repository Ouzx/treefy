import { computed, signal } from "@preact/signals";
import { excused, openFlags } from "@treefy/core";
import type { Bodies, Review } from "@treefy/core";

import { name, project, reviewed } from "../store";
import type { Route, View } from "../store";
import type { Entry, Note, Pr, PrGraph, Project } from "../types";
import { benched, folder, holds, perRepo, reviewOf } from "./inbox";
import { ago, few } from "./util";

const live = (p: Pr) => p.state !== "merged" && p.state !== "closed";

/** The head a review read in each repo, by its path: marks and an approval here are for those commits alone, so a merge goes by them. */
export const headsOf = (
  r?: Pick<Review, "repos">
): Readonly<Record<string, string>> =>
  Object.fromEntries(
    (r?.repos ?? []).flatMap((x) => (x.head ? [[x.path, x.head]] : []))
  );

/**
 * The stack a review's branch sits in, from the bottom up: the PRs it's stacked on, it, then the one stacked on it and so on up, one
 * still open before one merged or closed, else the first opened. None when it's alone, or no PR or branch has that entry.
 */
export function stackOf(prs: Pr[], entry: string): Pr[] | undefined {
  const me = prs.find((p) => reviewOf(p) === entry);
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

/**
 * The stack over a change's review, of its repos' stacks the longest: of the repos where its PR is still open, once it's open in one,
 * so a part merged long ago lends it no stack.
 */
export function stackIn(all: readonly PrGraph[], entry: string) {
  const mine = all.flatMap((g) => {
    const me = g.prs.find((p) => reviewOf(p) === entry);
    return me ? [{ chain: stackOf(g.prs, entry), on: live(me) }] : [];
  });
  const open = mine.some((x) => x.on);
  return mine
    .flatMap((x) => (x.chain && x.on === open ? [x.chain] : []))
    .sort((a, b) => b.length - a.length)[0];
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
 * Each branch's PRs, by the change it's reviewed as (reviewOf), one in each repo that has one: there, an open or draft one before a
 * merged or closed one, the newest first; a merged or closed one only while its branch is where it was then. The open ones first,
 * then in their repos' order; a branch with no PR has none.
 */
export function prsByEntry(prs: readonly Pr[]): ByEntry {
  const by = Map.groupBy(
    prs.filter((p) => p.number && reviewOf(p) && holds(p)),
    (p) => reviewOf(p)!
  );
  return new Map([...by].map(([entry, its]) => [entry, perRepo(its)]));
}

/** The project's own PR graph: the strip over a stacked review reads it too (modules/prs/Prs.tsx#readPrs). */
export const graph = signal<{ at: string; g: PrGraph } | undefined>(undefined);
/** The graph of each repo inside a workspace, naming it, read with its own. */
export const inside = signal<{ at: string; graphs: PrGraph[] } | undefined>(
  undefined
);

/** The PR graph of each of the project's repos as last read, its own first; none before they're read. */
export const graphs = computed(() => [
  ...(graph.value?.at === name.value ? [graph.value.g] : []),
  ...(inside.value?.at === name.value ? inside.value.graphs : []),
]);
/** Every PR of them, and each branch with none. */
export const allPrs = computed(() => graphs.value.flatMap((g) => g.prs));
/** The graph a PR is in: its base, its repo's merge method and the PRs beside it. */
export const graphOf = (p: Pick<Pr, "repo">) =>
  graphs.value.find((g) => (g.repo ?? "") === (p.repo ?? ""));
const byEntry = computed(() => prsByEntry(allPrs.value));
/** Each branch's PRs, by its review entry, as the PRs last read say. */
export const prsHere = () => byEntry.value;

/** Where a PR opens: its review, its branch here or origin's copy of it, else its card on the PRs page. */
export const routeTo = (p: Pr): Route => {
  const entry = reviewOf(p);
  return entry ? { view: "review", entry } : { view: "prs", pr: p.id };
};

/** A PR's files, by their paths from the workspace's top, as its docs and reviews name them. */
export const filesOf = (p: Pick<Pr, "files" | "repo">) =>
  p.repo ? p.files.map((f) => `${p.repo}/${f}`) : p.files;

/** Whether the project has other repos inside it, so a PR's repo is worth saying. */
export const isWorkspace = () => graphs.value.some((g) => g.repo);

/** A repo's name, by its path from the workspace's top: its folder's; the workspace's own, "", the project's. */
export const repoName = (path = "") => folder(path) || name.value;

/** The names of the repos a change is in, in a workspace of several; none where one repo is all there is. */
export function reposOf(e: Entry) {
  const variants = project.value?.catalog.variants ?? [];
  return e.repos || variants.some((v) => v.repos.some(Boolean))
    ? (variants.find((v) => v.id === e.id)?.repos ?? e.repos ?? [""]).map(
        repoName
      )
    : [];
}

/** A PR by its number, with its repo's name when it's in one inside, or when others are beside it (`named`): `#7`, `app #7`. */
export const refOf = (p: Pr, named = false) =>
  `${p.repo || named ? `${repoName(p.repo)} ` : ""}#${p.number}`;
/** A change's PRs so, one after the other: `app #7, web #3`. */
export const refsOf = (prs: readonly Pr[], sep = ", ") =>
  prs.map((p) => refOf(p, prs.length > 1)).join(sep);

/** How merging a PR stands: `ok` with nothing in its way, `wait` for what holds it, `bad` in conflict, or its end; and in words. */
export interface Standing {
  tone: "ok" | "wait" | "bad" | "draft" | "local" | "merged" | "closed";
  words: string;
}

/** Whether it can't merge as it is: GitHub says so, or its branch here conflicts with its base. */
export const conflicted = (p: Pr) =>
  p.merge === "conflicts" || !!p.conflicts?.some((c) => c.with === p.base);

/** What holds an open PR that GitHub blocks: a check, a review, or something it doesn't name. */
const held = (p: Pr) =>
  p.checks?.state === "fail"
    ? "a check fails"
    : p.review === "changes"
      ? "changes are requested"
      : p.review === "required"
        ? "it waits for a review"
        : p.checks?.state === "pending"
          ? "its checks are running"
          : "GitHub holds it";

/** How merging a PR stands, as each mention of it shows (shared/PrMark.tsx): GitHub's word, and a conflict git finds here before it. */
export function standingOf(p: Pr): Standing {
  const on = p.closed ? ` ${ago(p.closed)}` : "";
  if (p.state === "merged") {
    return { tone: "merged", words: `merged${on}` };
  }
  if (p.state === "closed") {
    return { tone: "closed", words: `closed${on}, not merged` };
  }
  if (p.state === "local") {
    return { tone: "local", words: "no PR yet" };
  }
  const state = p.state === "draft" ? "a draft" : "open";
  if (conflicted(p)) {
    return { tone: "bad", words: `${state}, conflicts with ${p.base}` };
  }
  if (p.state === "draft") {
    return { tone: "draft", words: "a draft, not ready to merge" };
  }
  return p.merge === "behind"
    ? { tone: "wait", words: `open, behind ${p.base}` }
    : p.merge === "blocked"
      ? { tone: "wait", words: `open, can't merge yet: ${held(p)}` }
      : { tone: "ok", words: p.merge ? "open, ready to merge" : "open" };
}

/** The PR a tree's `pr#42@wt/upload` names, or `pr#42`: the one of that number, on that branch; none where two repos have it. */
export function prCalled(ref: string): Pr | undefined {
  const [, n, head] = /^pr#(\d+)(?:@(.+))?$/.exec(ref) ?? [];
  const all = n
    ? allPrs.value.filter(
        (p) => p.number === Number(n) && (!head || p.head === head)
      )
    : [];
  return all.length === 1 ? all[0] : undefined;
}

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
 * The change picker's groups: the PRs first, each once with its worktree right after it, those of a branch only origin has (`remote`,
 * ADR-121) last; then the branches and worktrees with none, origin's last too, then the commits; each with what it says when it has none. While gh hasn't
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
    [...entries, ...remote]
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
      rows: rows((e) => e.target.kind !== "commit" && !all.has(e.id)),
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

/**
 * The branches only origin has: those the project lists, then each an open PR comes from that it leaves out, idle or past the newest,
 * so every open PR has its change (ADR-142).
 */
export function remotesOf(
  p: Pick<Project, "entries" | "remote"> | undefined,
  prs: readonly Pr[]
): Entry[] {
  const out = new Map((p?.remote ?? []).map((e) => [e.id, e]));
  const here = new Set(p?.entries.map((e) => e.id));
  const loose = prs.filter((x) => x.origin && !here.has(reviewOf(x)!));
  for (const [id, its] of Map.groupBy(loose, (x) => reviewOf(x)!)) {
    if (!out.has(id)) {
      out.set(id, {
        id,
        target: { kind: "branch", name: its[0]!.head },
        label: its[0]!.head,
        place: "origin",
        repos: its.map((x) => x.repo ?? ""),
      });
    }
  }
  return [...out.values()];
}
/** Those of the project open. */
export const remotes = computed(() => remotesOf(project.value, allPrs.value));

/** A change of the project open by its id: one here, else a branch only origin has (ADR-121). */
export const entryIn = (p: Pick<Project, "entries">, id: string | undefined) =>
  p.entries.find((e) => e.id === id) ?? remotes.value.find((e) => e.id === id);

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
export const changesOf = (
  entries: readonly Entry[],
  by: ByEntry,
  remote?: readonly Entry[]
) => pickerGroups(entries, by, false, remote).flatMap((g) => g.rows);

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
      prs: by.get(e.id),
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
    (view === "review" || view === "wizard" || view === "diff"
      ? leadEntry(entries, by)?.id
      : undefined);
  const pr =
    view === "prs" && entry
      ? withWorktrees(entries, by).get(entry)?.[0]?.id
      : undefined;
  return { view, ...(entry && { entry }), ...(pr && { pr }) };
}
