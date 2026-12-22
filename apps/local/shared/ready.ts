import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import {
  commandsIn,
  deep,
  doubtsIn,
  idOf,
  mustReads,
  placeOfRun,
  placeText,
  plural,
  provenBy,
  sizeOf,
  submodules,
} from "@treefy/core";
import type {
  Io,
  Left,
  Proof,
  ProofState,
  Review,
  TaskCard,
  Tour,
  Works,
} from "@treefy/core";

import { known } from "./known";
import {
  card,
  doubts,
  notes,
  prereview,
  proofs,
  sessions,
  tour,
} from "./notes";
import { branchesOf } from "./tasks";

// What an agent leaves its reviewer, checked against the change as it stands: the CLI's treefy ready and the app's queue read the same

/** A line of the card with how good it is, the run behind it, and the commands it names. */
export type Shown = Works & {
  state: ProofState;
  run?: Proof;
  commands: string[];
};

/** A change's own things, read once: what's left of them, and what the queue shows. */
export interface Checked {
  left: Left[];
  card?: TaskCard;
  /** Written before the change's last commit. */
  old: boolean;
  works: Shown[];
  /** The pre-review's ✗ calls, current or not. */
  wrong: number;
  must: boolean;
}

const list = (text: string, how: string, items: string[]): Left[] =>
  items.length ? [{ text, how, items }] : [];
const one = (on: unknown, text: string, how: string): Left[] =>
  on ? [{ text, how }] : [];

/** What's left of the card's own: it holds nothing back in the app by itself. */
const ofCard = (left: Left[]) => left.map((l): Left => ({ ...l, card: true }));

/** The flags still open, as what's left: in which repo, when there are several. */
export const flagsLeft = (flags: string[], where = "") =>
  list(
    `${plural(flags.length, "open flag")}${where}`,
    'fix what each points at, or answer it in the PR body as "- <flag> → <answer>"',
    flags
  );

/** The branch a folder has checked out, if any. */
export const branchAt = async (io: Pick<Io, "git">, dir: string) =>
  (
    await io
      .git(["-C", dir, "symbolic-ref", "-q", "--short", "HEAD"])
      .catch(() => "")
  ).trim() || undefined;

/** A repo's name, a worktree's its main one's: its git folder is <repo>/.git, or <home>/.git/modules/<path>. */
export const repoName = async (io: Pick<Io, "git">, top: string) =>
  basename(
    (
      await io.git([
        "-C",
        top,
        "rev-parse",
        "--path-format=absolute",
        "--git-common-dir",
      ])
    )
      .trim()
      .replace(/\/\.git$/, "")
  );

/**
 * The tree of a repo's files as they are, uncommitted ones too, with git's index left as it was: written from a copy of it. So a run
 * before the commit is still of the code the commit holds. A tree has of a submodule its commit alone: with one changed in its own
 * files, or off that commit, no tree holds what's here, "", and `apart` names each.
 */
export function treeHere(top: string): { tree: string; apart: string[] } {
  const at = mkdtempSync(join(tmpdir(), "treefy-proof-"));
  const index = join(at, "index");
  const git = (args: string[], env = process.env) =>
    execFileSync("git", ["-C", top, ...args], {
      encoding: "utf-8",
      env,
      maxBuffer: Infinity,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
  // Each line of a submodule says S and what's off: its commit, its files, its new files
  const apart = git([
    "status",
    "--porcelain=v2",
    "--ignore-submodules=none",
    "--untracked-files=no",
  ])
    .split("\n")
    .flatMap(
      (l) => /^1 \S+ S(?!\.\.\.)\S+(?: \S+){5} (.+)$/.exec(l)?.[1] ?? []
    );
  if (apart.length) {
    return { tree: "", apart };
  }
  try {
    const own = git([
      "rev-parse",
      "--path-format=absolute",
      "--git-path",
      "index",
    ]);
    if (existsSync(own)) {
      copyFileSync(own, index);
    }
    const env = { ...process.env, GIT_INDEX_FILE: index };
    git(["add", "-A"], env);
    return { tree: git(["write-tree"], env), apart };
  } finally {
    rmSync(at, { recursive: true, force: true });
  }
}

// What git says of commits and trees by their ids: a commit's tree and time, the commit a repo holds of one inside it, and whether
// two trees of a repo differ in Markdown alone
const trees = known<string>();
const times = known<number>();
const pointers = known<string>();
const docsAlone = known<boolean>();
const repoNames = known<string>();

/**
 * Whether a run's code is the change's as it stands: the tree it ran on is one of the change's repos' at its head, or differs from it
 * in Markdown alone, as a commit of docs after the tests leaves it. A repo's tree holds the ones inside it by their commits, so its
 * runs are of the change only while those commits are the change's too.
 */
async function currentRuns(
  io: Pick<Io, "git">,
  root: string,
  { target, repos }: Pick<Review, "target" | "repos">,
  runs: readonly Proof[],
  names: readonly string[]
) {
  const now = new Set<Proof>();
  if (!runs.length) {
    return () => false;
  }
  const git = (at: string, ...args: string[]) =>
    io.git(["-C", at, ...args]).then(
      (out) => out.trim(),
      () => undefined
    );
  type At = Pick<Review["repos"][number], "path" | "head">;
  const under = (a: At, b: At) =>
    a.path !== b.path && (!a.path || b.path.startsWith(`${a.path}/`));
  /** Whether each of a change's repos under one is at the commit the innermost of them around it holds of it. */
  const held = async (top: At, all: readonly At[]) => {
    const same = await Promise.all(
      all
        .filter((x) => under(top, x))
        .map(async (x) => {
          const by = all
            .filter((y) => under(y, x))
            .sort((a, b) => b.path.length - a.path.length)[0]!;
          const spec = `${by.head}:${x.path.slice(by.path ? by.path.length + 1 : 0)}`;
          const commit = await pointers(spec, () =>
            git(join(root, by.path), "rev-parse", "-q", "--verify", spec)
          );
          return commit === x.head;
        })
    );
    return same.every(Boolean);
  };
  const treesOf = (all: readonly At[]) =>
    Promise.all(
      all.map(async (x) => {
        const at = join(root, x.path);
        const spec = `${x.head}^{tree}`;
        const tree = (await held(x, all))
          ? await trees(spec, () =>
              git(at, "rev-parse", "-q", "--verify", spec)
            )
          : undefined;
        return { at, tree };
      })
    );
  // A worktree's files as they are; else each repo at the change's head, and at each other branch of its task
  const heads: { at: string; tree?: string }[] = [];
  if (target.kind === "worktree") {
    heads.push({ at: target.path, tree: treeHere(target.path).tree });
  } else {
    const others = names.filter(
      (b) => target.kind === "branch" && b !== target.name
    );
    const inside = others.length ? await submodules(io, root) : [];
    const paths = ["", ...inside.map(([, prefix]) => prefix.slice(0, -1))];
    const more = await Promise.all(
      others.map(async (b) => {
        const all = await Promise.all(
          paths.map(async (path): Promise<At[]> => {
            const head = await git(
              join(root, path),
              "rev-parse",
              "-q",
              "--verify",
              `refs/heads/${b}`
            );
            return head ? [{ path, head }] : [];
          })
        );
        return all.flat();
      })
    );
    for (const all of [repos, ...more]) {
      heads.push(...(await treesOf(all)));
    }
  }
  for (const { at, tree } of heads) {
    const name =
      tree &&
      (await repoNames(at, () => repoName(io, at).catch(() => undefined)));
    // By the run too: made again, a tree git had dropped is there once more
    const docs = ({ at: ran, tree: old }: Proof) =>
      docsAlone(`${ran} ${old} ${tree}`, async () => {
        const moved = await git(at, "diff", "--name-only", "-z", old, tree!);
        return !!moved
          ?.split("\0")
          .filter(Boolean)
          .every((f) => /\.md$/i.test(f));
      });
    for (const p of runs) {
      if (
        name === p.repo &&
        /^[0-9a-f]{40,64}$/.test(p.tree) &&
        (p.tree === tree || (await docs(p)))
      ) {
        now.add(p);
      }
    }
  }
  return (p: Proof) => now.has(p);
}

/** The entry whose card a change has: its own, or for a branch linked to another's task, that task's; with none there, its own, else another branch's of it. */
export function cardEntry(store: string, entry: string) {
  if (!entry.startsWith("branch:")) {
    return entry;
  }
  const [task, ...rest] = branchesOf(store, entry.slice("branch:".length)).map(
    (b) => `branch:${b}`
  );
  return (
    [task!, entry, ...rest].find((e) => card(store, e) !== undefined) ?? task!
  );
}

/** The runs kept for a change, or only those these lines of its card name, and whether each is of the change's code as it stands. */
export async function runsOf(
  io: Pick<Io, "git">,
  store: string,
  root: string,
  whole: Pick<Review, "target" | "repos">,
  works?: readonly Works[]
) {
  const { target } = whole;
  const branch =
    target.kind === "worktree"
      ? await branchAt(io, target.path)
      : target.kind === "branch"
        ? target.name
        : undefined;
  const names = branch ? branchesOf(store, branch) : [];
  const all = [
    ...(target.kind === "branch" ? [] : proofs(store, idOf(target))),
    ...names.flatMap((b) => proofs(store, `branch:${b}`)),
  ];
  const named = works && new Set(works.flatMap((w) => commandsIn(w.text, all)));
  const runs = named ? all.filter((p) => named.has(p.command)) : all;
  return { runs, now: await currentRuns(io, root, whole, runs, names) };
}

const SAID: Record<string, (p?: Proof) => string> = {
  said: () => "never run with treefy proof",
  old: () => "ran on code that has changed since",
  failed: (p) => `failed, exit ${p?.code}, in ${p && placeOfRun(p)}`,
};

/**
 * What's left of a change's own things: one tour and one pre-review for all of it, missing, older than its last commit or with no step
 * in one of its repos; its card, missing, older or claiming more than its runs show; both reviews on a deep change; the places a
 * current pre-review calls ✗; the notes open on it. What its PR on GitHub shows is the CLI's to add (apps/cli/verbs/ready.ts).
 */
export async function checked(
  io: Pick<Io, "git">,
  store: string,
  root: string,
  whole: Review
): Promise<Checked> {
  const entry = idOf(whole.target);
  // The change's last commit, in ms; none for uncommitted changes
  const committed = await Promise.all(
    whole.repos
      .filter((x) => x.head)
      .map(({ path, head }) =>
        times(
          head,
          async () =>
            Number(
              await io.git([
                "-C",
                join(root, path),
                "log",
                "-1",
                "--format=%ct",
                head,
              ])
            ) * 1000
        )
      )
  );
  const last = Math.max(0, ...committed.map((t) => t ?? 0));
  const old = (x: { written: string }) => Date.parse(x.written) < last;
  // One tour and one pre-review cover the whole change: each of its repos needs a step there, as another repo's agent may write over
  // its part. A place is in a submodule by its path; in the home's own repo, outside them all
  const inRepo = (p: string, path: string) =>
    path
      ? p.startsWith(`${path}/`)
      : !whole.repos.some((o) => o.path && p.startsWith(`${o.path}/`));
  const missed = (x?: Tour) =>
    x && !old(x) && whole.repos.some((o) => o.path)
      ? whole.repos
          .filter(
            ({ path }) =>
              !x.steps.some((s) =>
                [s.at.doc, s.at.file].some(
                  (p) => p !== undefined && inRepo(p, path)
                )
              )
          )
          .map((o) => o.path || basename(root))
      : [];
  const walk = tour(store, entry);
  const pre = prereview(store, entry);
  const [unwalked, unjudged] = [missed(walk), missed(pre)];
  const wrong = pre && !old(pre) ? pre.steps.filter((s) => s.call === "✗") : [];
  const notesOn = sessions(store)
    .flatMap((s) => notes(store, s.id))
    .filter((n) => n.entry === entry && !n.resolved);
  // A branch linked to another's task has that task's card
  const mine = card(store, cardEntry(store, entry));
  const { runs, now } = await runsOf(io, store, root, whole, mine?.works ?? []);
  const works = (mine?.works ?? []).map((w): Shown => ({
    ...w,
    ...provenBy(w, runs, now),
    commands: commandsIn(w.text, runs),
  }));
  const size = sizeOf(whole);
  const calls = (call: string) =>
    pre?.steps.filter((s) => s.call === call).length ?? 0;
  const [must, wrongs] = [mustReads(whole).size > 0, calls("✗")];
  const found = {
    must,
    wrong: wrongs,
    looks:
      calls("?") +
      doubtsIn(whole.files, doubts(store)).length +
      (mine?.needs.length ?? 0),
  };
  const claims = works.filter((w) => w.state in SAID && w.commands.length);
  const left = [
    ...one(!walk, "No tour", "write one with treefy tour --write <tour.md>"),
    ...one(
      walk && old(walk),
      "The tour is older than the change's last commit",
      "check it still holds, then write it again with treefy tour --write <tour.md>"
    ),
    ...one(
      unwalked.length,
      `The tour has no step in ${unwalked.join(", ")}`,
      "one tour covers the whole change, so print it with treefy tour, add steps there, and write it again"
    ),
    ...one(
      !pre,
      "No pre-review",
      "have a fresh agent write one with treefy prereview --write <prereview.md>"
    ),
    ...one(
      pre && old(pre),
      "The pre-review is older than the change's last commit",
      "have a fresh agent pre-review it again"
    ),
    ...one(
      unjudged.length,
      `The pre-review has no step in ${unjudged.join(", ")}`,
      "one covers the whole change, so have a fresh agent add its calls there"
    ),
    ...ofCard(
      one(
        !mine,
        "No task card",
        "write one with treefy card --write <card.md>, the four things the reviewer reads first"
      )
    ),
    ...one(
      mine && old(mine),
      "The task card is older than the change's last commit",
      "check it still holds, then write it again with treefy card --write <card.md>"
    ),
    ...ofCard([
      ...list(
        `${plural(claims.length, "proven line")} on the card with no passing run on this code`,
        'run each command with treefy proof -- <command>, or say "not proven"',
        claims.map((w) => `${w.text}: ${SAID[w.state]!(w.run)}`)
      ),
      ...one(
        mine && works.every((w) => w.state === "said" && !w.commands.length),
        "Nothing on the card is backed by a run",
        "keep one with treefy proof -- <command> and end its line with it in backticks, or say openly what is not proven"
      ),
    ]),
    ...one(
      mine && deep(size, found) && mine.reviews.length < 2,
      `Deep, without both reviews (${must ? "must-read code" : `${size.code} lines of code to read`})`,
      "have two fresh reviews of it, the regular one and one on performance, security, simplicity and logic, fix what holds, and say what each found under the card's ## Reviews"
    ),
    ...list(
      `${plural(wrong.length, "place")} the pre-review calls ✗`,
      "fix each and pre-review again, or say why in the PR body",
      wrong.map(
        (s) => `${s.title}${placeText(s.at) ? ` (${placeText(s.at)})` : ""}`
      )
    ),
    ...list(
      `${plural(notesOn.length, "open note")} on it`,
      'act on each, then treefy notes --resolve <id> --reply "<what you did>"',
      notesOn.map((n) => `${n.id}: ${n.text.split("\n")[0]}`)
    ).map((l): Left => ({ ...l, notes: true })),
  ];
  return {
    left,
    ...(mine && { card: mine }),
    old: !!mine && old(mine),
    works,
    wrong: wrongs,
    must,
  };
}
