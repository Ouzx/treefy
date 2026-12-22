import { basename, join } from "node:path";

import {
  doubtsIn,
  each,
  laneOf,
  ontoOf,
  openFlags,
  plural,
  quiet,
  revOf,
  sizeOf,
  submodules,
} from "@treefy/core";
import type {
  Doubt,
  FileChange,
  Io,
  Left,
  Review,
  Reviewed,
} from "@treefy/core";

import { docView } from "../../app/shared/derive";
import { benched, byRank } from "../../app/shared/inbox";
import { needCount, needsOf } from "../../app/shared/needs";
import { ASK, askedOf } from "../../app/shared/queue";
import type {
  Entry,
  Far,
  Merged,
  Note,
  Pr,
  PrGraph,
  Project,
  Task,
  TaskClash,
  TaskPart,
  Tasks,
} from "../../app/types";
import { message } from "../../shared/http";
import {
  doubts,
  notes,
  prereview,
  reviewed,
  sessions,
  tourIn,
} from "../../shared/notes";
import { checked, flagsLeft } from "../../shared/ready";
import { joined, taskOf } from "../../shared/tasks";
import { clash } from "../prs/prs";
import type { Kept } from "../repos/keep";
import { numbered, ordered } from "./order";

/** A repo as its tasks are read from it (repos/repo.ts#repoAt). */
interface From {
  top: string;
  store: () => Promise<string>;
  path: () => Promise<string>;
  project: Kept<Project>;
  reviewOf: (id: string) => Kept<Review>;
  /** The PRs of a repo in it, by its path; "" for its own. */
  prsIn: (path: string) => Kept<PrGraph>;
  /** The branch a branch's open PR merges into in a repo in it, as its review goes by. */
  baseIn: (path: string, branch: string) => Promise<string | undefined>;
}

/** A workspace as its tasks are read, once for all of them: its repos by their paths, "" its own, each one's branches here with their tips, and its PRs. */
interface Here {
  io: Io;
  from: From;
  store: string;
  repos: string[];
  at: Map<
    string,
    { tips: Map<string, string>; prs: Pr[]; source?: PrGraph["source"] }
  >;
  /** The commits a branch is compared with now, by its repo and its PR's base there: read once for all that share them. */
  onto: Map<string, Promise<string[]>>;
  /** Its path from the top of the repo that keeps the store, "" for its own. */
  path: string;
  /** What you marked and answered, by entry. */
  mine: Record<string, Reviewed>;
  /** Every session's notes, and every doubt the agents had. */
  notes: Note[];
  doubts: Doubt[];
  /** The branches checked out where there are uncommitted changes. */
  dirty: Set<string | undefined>;
}

/** Told how far the read is, as it goes. */
type Say = (far: Far) => void;
/** Says a step begins, then, each time it's called, that one more of it is done. */
function counted(say: Say, step: NonNullable<Far["step"]>, of: number) {
  let done = 0;
  say({ step, done, of });
  return () => say({ step, done: ++done, of });
}

/** A branch of a task. */
interface Named {
  name: string;
  entry: Entry;
}

/** A task as it's read: with the files it changes, or merged. */
type Read = { task: Task; files: FileChange[] } | { merged: Merged };

const live = (p?: Pick<Pr, "state">) =>
  p?.state === "open" || p?.state === "draft";

const folder = ({ from }: Here, repo: string) => join(from.top, repo);

/** The repo a file of the workspace is in: the innermost that holds it. */
const repoOf = ({ repos }: Here, path: string) =>
  repos
    .filter((r) => !r || path.startsWith(`${r}/`))
    .sort((a, b) => b.length - a.length)[0]!;

/** A branch's PR in a repo, an open one first; none when it comes from a branch that isn't here. */
const prOf = ({ at }: Here, repo: string, branch: string) =>
  at
    .get(repo)!
    .prs.filter((p) => p.number && p.head === branch && p.entry)
    .sort(byRank)[0];

/** The repos of a workspace, each with its branches and PRs; a repo whose PRs can't be read has none. */
async function hereOf(
  io: Io,
  from: From,
  { head, entries }: Project,
  say: Say
): Promise<Here> {
  const [store, path, inside] = await Promise.all([
    from.store(),
    from.path(),
    submodules(io, from.top),
  ]);
  const repos = ["", ...inside.map(([, prefix]) => prefix.slice(0, -1))];
  const read = counted(say, "prs", repos.length);
  const at = await each(repos, 4, async (repo) => {
    const [refs, graph] = await Promise.all([
      io
        .git([
          "-C",
          join(from.top, repo),
          "for-each-ref",
          "--format=%(objectname) %(refname:lstrip=2)",
          "refs/heads",
        ])
        .catch(() => ""),
      from
        .prsIn(repo)
        .now()
        .catch(() => undefined),
    ]);
    read();
    const tips = refs
      .split("\n")
      .filter(Boolean)
      .map((l): [string, string] => {
        const i = l.indexOf(" ");
        return [l.slice(i + 1), l.slice(0, i)];
      });
    return [
      repo,
      { tips: new Map(tips), prs: graph?.prs ?? [], source: graph?.source },
    ] as const;
  });
  return {
    io,
    from,
    store,
    repos,
    at: new Map(at),
    onto: new Map(),
    path: path.replaceAll("\\", "/"),
    mine: reviewed(store, path),
    notes: sessions(store).flatMap((s) => notes(store, s.id)),
    doubts: doubts(store),
    dirty: new Set([
      ...(head.dirty ? [head.branch] : []),
      ...entries.map((e) => e.branch),
    ]),
  };
}

/** The commits a branch is compared with in a repo now. */
async function ontoNow(here: Here, repo: string, name: string) {
  const base = await here.from.baseIn(repo, name);
  const key = `${repo}\0${base ?? ""}`;
  const now =
    here.onto.get(key) ??
    ontoOf(here.io, folder(here, repo), base).then((x) => x.tips);
  here.onto.set(key, now);
  return now;
}

/**
 * A branch's review as it stands: the copy kept, read again once a repo's branch has moved past it, or the branch it merges into has,
 * or another repo has it.
 */
async function current(here: Here, { name, entry }: Named) {
  const kept = here.from.reviewOf(entry.id);
  const r = await kept.value();
  const has = here.repos.filter((p) => here.at.get(p)!.tips.has(name));
  const same = await Promise.all(
    r.repos.map(
      async (x) =>
        here.at.get(x.path)?.tips.get(name) === x.head &&
        String(await ontoNow(here, x.path, name)) === String(x.onto)
    )
  );
  return has.length === r.repos.length && same.every(Boolean)
    ? r
    : kept.again();
}

/** A branch's part in each repo it changes or has a PR in; the PR at the head its review read there, what a verdict on it is for. */
const partsOf = (here: Here, { name, entry }: Named, r?: Review) =>
  here.repos.flatMap((repo): TaskPart[] => {
    const lines = (r?.files ?? [])
      .filter((f) => repoOf(here, f.path) === repo)
      .flatMap((f) => f.hunks.flatMap((h) => h.lines));
    const count = (mark: string) => lines.filter((l) => l[0] === mark).length;
    const [added, removed] = [count("+"), count("-")];
    const own = prOf(here, repo, name);
    if (!added && !removed && !own) {
      return [];
    }
    const { files: _, mentions: _m, lead: _l, ...pr } = own ?? {};
    const { conflicts: _c, ...brief } = pr as Pr;
    const head = r?.repos.find((x) => x.path === repo)?.head;
    return [
      {
        repo,
        name: basename(folder(here, repo)),
        branch: name,
        entry: entry.id,
        added,
        removed,
        ...(own
          ? { pr: { ...brief, ...(head && { tip: head }) } }
          : here.at.get(repo)!.source === "github" && { early: true as const }),
        ...(own?.worktree && { worktree: own.worktree }),
      },
    ];
  });

/** What stops a part's open PR on GitHub, for its agent: checks that fail, a conflict with the branch it merges into. */
function blocked({ name, pr }: TaskPart): Left[] {
  if (!live(pr)) {
    return [];
  }
  const { number, checks, merge, base } = pr!;
  return [
    ...(checks?.state === "fail"
      ? [
          {
            text: `${name} #${number}: its checks fail`,
            items: checks.failing.map((c) => c.name),
          },
        ]
      : []),
    ...(merge === "conflicts"
      ? [{ text: `${name} #${number}: it conflicts with ${base}` }]
      : []),
  ];
}

/** What's left without the queue's own asks among your notes: the task says apart that it was asked. */
function notAsks(l: Left): Left[] {
  const items = l.notes && l.items?.filter((x) => !x.startsWith(ASK));
  return !items || items.length === l.items!.length
    ? [l]
    : items.length
      ? [{ ...l, items, text: `${plural(items.length, "open note")} on it` }]
      : [];
}

const EMOJI =
  /^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|\u200D|\uFE0F|\s)+/u;
/** A PR's title as a sentence, so a list of them reads as one: no emoji, `type(scope):` or `(scope)` before it, its first letter up. */
export function plain(title: string) {
  const words = title
    .replace(EMOJI, "")
    .replace(
      /^(?:(?:[a-z][\w-]*|\w[\w-]*\([^)]*\))!?:|\([A-Za-z][\w ,/-]*\):?)\s+(?=\S)/,
      ""
    )
    .replace(EMOJI, "");
  return words ? words[0]!.toUpperCase() + words.slice(1) : title;
}

/** One task, its own name's branch first: read whole while it's open; none once no one's turn, as the inbox has it. */
async function readTask(
  here: Here,
  id: string,
  branches: Named[]
): Promise<Read | undefined> {
  const prs = branches.flatMap(({ name }) =>
    here.repos.flatMap((repo) => prOf(here, repo, name) ?? [])
  );
  const date = branches
    .flatMap(({ entry }) => entry.date ?? [])
    .sort((a, b) => Date.parse(b) - Date.parse(a))[0];
  const base = {
    id,
    title: prs[0] ? plain(prs[0].title) : id,
    ...(date && { date }),
  };
  if (!prs.some(live)) {
    // Its work with no PR, in a repo of it, is still to come, unless that's merged too
    const more = here.repos.some((repo) =>
      here.at
        .get(repo)!
        .prs.some(
          (p) =>
            p.state === "local" &&
            branches.some(
              ({ name, entry }) => name === p.head && entry.stale !== "merged"
            )
        )
    );
    if (prs.length && !more && prs.every((p) => p.state === "merged")) {
      return {
        merged: {
          ...base,
          branches: branches.map((b) => ({ name: b.name, entry: b.entry.id })),
          parts: branches.flatMap((b) => partsOf(here, b)),
        },
      };
    }
    if (
      branches.every(({ name, entry }) =>
        benched({ stale: entry.stale, dirty: here.dirty.has(name) })
      )
    ) {
      return undefined;
    }
  }
  // Where GitHub has none open for it, in a repo of it: a repo GitHub can't be asked of has only branches
  const early =
    !prs.some(live) &&
    branches.some(({ name }) =>
      [...here.at.values()].some(
        (x) => x.source === "github" && x.tips.has(name)
      )
    );
  const views = await Promise.all(
    branches.map(async (branch) => {
      const r = await current(here, branch);
      const pre = prereview(here.store, branch.entry.id);
      const bodies = Object.fromEntries(
        here.repos.flatMap((repo) => {
          const pr = prOf(here, repo, branch.name);
          return pr?.said ? [[repo, pr.said]] : [];
        })
      );
      return {
        branch,
        r,
        parts: partsOf(here, branch, r),
        flags: openFlags(r, bodies, here.mine[branch.entry.id]?.answers),
        own: await checked(here.io, here.store, here.from.top, r),
        // Counted where the trees mark them (shared/needs.ts#needsOf)
        looks: needCount(
          needsOf(
            r,
            r.docs.map((d) => docView(r, d)),
            pre && tourIn(pre, here.path),
            doubtsIn(r.files, here.doubts)
          )
        ),
      };
    })
  );
  const { card, works } = views[0]!.own;
  const asked = askedOf(here.notes, branches[0]!.entry.id);
  const first = views[0]!.own.left.flatMap(notAsks);
  const said = new Set(first.map((l) => JSON.stringify(l)));
  const files = views.flatMap((v) => v.r.files);
  const size = sizeOf(...views.map((v) => v.r));
  const parts = views.flatMap((v) => v.parts);
  const flags = views.flatMap((v) => v.flags);
  const wrong = views.reduce((n, v) => n + v.own.wrong, 0);
  const looks = views.reduce((n, v) => n + v.looks, 0);
  const must = views.some((v) => v.own.must);
  const lead = prs.find((p) => p.lead)?.lead;
  return {
    files,
    task: {
      ...base,
      branches: views.map(({ branch: { name, entry }, r }) => ({
        name,
        entry: entry.id,
        rev: revOf(r),
      })),
      parts,
      ...(card ? { card, title: card.title } : lead && { lead }),
      ...(views.some((v) => v.own.old) && { old: true }),
      ...(early && { early }),
      works,
      lane: laneOf(size, {
        must,
        wrong,
        looks: looks + (card?.needs.length ?? 0),
        // One with nothing but its agent's word isn't enough to go by
        card: !!card && !first.some((l) => l.card),
      }),
      size,
      must,
      wrong,
      looks,
      open: flags.length,
      ...(asked && { asked }),
      left: [
        ...flagsLeft(flags.map((f) => quiet(f.text))),
        ...parts.flatMap(blocked),
        ...first,
        // Another branch of it: what the first didn't say already, by its name
        ...views
          .slice(1)
          .flatMap(({ branch, own }) =>
            own.left
              .filter((l) => !said.has(JSON.stringify(l)))
              .map((l) => ({ ...l, text: `${branch.name}: ${l.text}` }))
          ),
      ],
      after: [],
      clashes: [],
    },
  };
}

/** A task that can't be read, listed still: what's known without its review, and why. */
const unread = (
  here: Here,
  id: string,
  branches: Named[],
  e: unknown
): Read => ({
  files: [],
  task: {
    id,
    title: id,
    branches: branches.map(({ name, entry }) => ({
      name,
      entry: entry.id,
      rev: "",
    })),
    parts: branches.flatMap((b) => partsOf(here, b)),
    works: [],
    lane: "look",
    size: sizeOf(),
    must: false,
    wrong: 0,
    looks: 0,
    open: 0,
    left: [{ text: `It couldn't be read: ${message(e)}` }],
    after: [],
    clashes: [],
  },
});

/**
 * The files git can't merge between two tasks, in each repo both have a branch in; only where they change a file both, so few merges
 * are tried. A submodule's pointer both moved is none: whoever merges last sets it again.
 */
async function colliding(
  here: Here,
  a: { task: Task; files: FileChange[] },
  b: { task: Task; files: FileChange[] }
) {
  const names = (f: FileChange) => (f.from ? [f.path, f.from] : [f.path]);
  const theirs = new Set(b.files.flatMap(names));
  const shared = new Set(
    a.files
      .flatMap(names)
      .filter((p) => theirs.has(p) && !here.repos.includes(p))
      .map((p) => repoOf(here, p))
  );
  const files = new Set<string>();
  for (const repo of shared) {
    const tips = ({ branches }: Task) =>
      branches.flatMap((x) => here.at.get(repo)!.tips.get(x.name) ?? []);
    for (const x of tips(a.task)) {
      for (const y of tips(b.task)) {
        for (const f of await clash(here.io, folder(here, repo), x, y)) {
          files.add(join(repo, f));
        }
      }
    }
  }
  return [...files].filter((f) => !here.repos.includes(f)).sort();
}

/**
 * The work here as tasks (ADR-133): each branch name with changes in the workspace's repos, or several linked by hand, is one, with
 * its parts and their PRs, its card, what it costs to review, what's left for its agent, what merges before it and what it collides
 * with, in the order they're best merged; one with no open PR last, clashing with none and holding none. A branch no longer
 * anyone's turn, as the inbox has it, is none, unless a PR of it is open; one whose PRs all merged is listed apart, to clean up.
 */
export async function tasksOf(
  io: Io,
  from: From,
  say: Say = () => {}
): Promise<Tasks> {
  const project = await from.project.now();
  const here = await hereOf(io, from, project, say);
  const links = joined(here.store);
  const named = project.entries.flatMap((entry): Named[] =>
    entry.target.kind === "branch" ? [{ name: entry.target.name, entry }] : []
  );
  const groups = Map.groupBy(named, (b) => taskOf(links, b.name));
  const told = counted(say, "tasks", groups.size);
  const read = await each([...groups], 4, async ([id, all]) => {
    const branches = all.sort(
      (a, b) => Number(b.name === id) - Number(a.name === id)
    );
    return readTask(here, id, branches)
      .catch((e: unknown) => unread(here, id, branches, e))
      .finally(told);
  });
  const found = read.flatMap((x) => (x && "task" in x ? [x] : []));

  // What each is built on, as its PRs or its branches say, and what its card names
  const up = found.filter((x) => !x.task.early);
  const ids = new Set(up.map((x) => x.task.id));
  for (const { task } of found) {
    const names = new Set(task.branches.map((b) => b.name));
    const under = [...here.at.values()].flatMap(({ prs }) =>
      prs
        .filter((p) => names.has(p.head) && (live(p) || p.state === "local"))
        .map((p) => p.base)
    );
    const said = (task.card?.order ?? []).map((o) => o.after);
    task.after = [
      ...new Set([...under, ...said].map((b) => taskOf(links, b))),
    ].filter((id) => id !== task.id && ids.has(id));
  }

  const pairs = up.flatMap((a, i) =>
    up.slice(i + 1).map((b) => [a, b] as const)
  );
  const looked = counted(say, "clashes", pairs.length);
  await each(pairs, 6, async ([a, b]) => {
    if (a.task.after.includes(b.task.id) || b.task.after.includes(a.task.id)) {
      looked();
      return;
    }
    const files = await colliding(here, a, b);
    looked();
    for (const [me, other] of [
      [a, b],
      [b, a],
    ] as const) {
      const numbers = numbered(me.files, other.files);
      if (files.length || numbers.length) {
        me.task.clashes.push({
          with: other.task.id,
          files,
          numbers,
        } satisfies TaskClash);
      }
    }
  });
  // The pairs end in any order: an answer that says the same as before is the same
  for (const { task } of up) {
    task.clashes.sort((a, b) => (a.with < b.with ? -1 : 1));
  }
  return {
    tasks: ordered(found.map((x) => x.task)),
    merged: read.flatMap((x) => (x && "merged" in x ? [x.merged] : [])),
  };
}
