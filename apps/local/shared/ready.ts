import { execFileSync } from "node:child_process";
import { copyFileSync, existsSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, join } from "node:path";

import {
  commandsIn,
  deep,
  idOf,
  laneOf,
  mustReads,
  placeText,
  plural,
  provenBy,
  sizeOf,
} from "@treefy/core";
import type {
  Io,
  Lane,
  Proof,
  ProofState,
  Review,
  Size,
  TaskCard,
  Tour,
  Works,
} from "@treefy/core";

import { card, notes, prereview, proofs, sessions, tour } from "./notes";

// What an agent leaves its reviewer, checked against the change as it stands: the CLI's treefy ready and the app's queue read the same

/** A line of the card with how good it is, the run behind it, and the commands it names. */
export type Shown = Works & {
  state: ProofState;
  run?: Proof;
  commands: string[];
};

/** A change's own things, read once: what's left of them, and what the queue shows. */
export interface Checked {
  left: string[];
  card?: TaskCard;
  /** Written before the change's last commit. */
  old: boolean;
  works: Shown[];
  size: Size;
  lane: Lane;
  /** The pre-review's ✗ and ? calls, current or not. */
  wrong: number;
  looks: number;
  must: boolean;
}

const list = (head: string, items: string[]) =>
  items.length ? [`- ${head}`, ...items.map((x) => `  - ${x}`)] : [];

/** The branch a folder has checked out, if any. */
export const branchAt = async (io: Pick<Io, "git">, dir: string) =>
  (
    await io
      .git(["-C", dir, "symbolic-ref", "-q", "--short", "HEAD"])
      .catch(() => "")
  ).trim() || undefined;

/**
 * The tree of a repo's files as they are, uncommitted ones too, with git's index left as it was: written from a copy of it. So a run
 * before the commit is still of the code the commit holds.
 */
export function treeHere(top: string) {
  const at = mkdtempSync(join(tmpdir(), "treefy-proof-"));
  const index = join(at, "index");
  const git = (args: string[], env = process.env) =>
    execFileSync("git", ["-C", top, ...args], {
      encoding: "utf-8",
      env,
      maxBuffer: Infinity,
      stdio: ["ignore", "pipe", "ignore"],
    }).trim();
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
    return git(["write-tree"], env);
  } finally {
    rmSync(at, { recursive: true, force: true });
  }
}

/**
 * Whether a run's code is the change's as it stands: the tree it ran on is one of the change's repos' at its head, or differs from it
 * in Markdown alone, as a commit of docs after the tests leaves it.
 */
async function currentRuns(
  io: Pick<Io, "git">,
  root: string,
  { target, repos }: Pick<Review, "target" | "repos">,
  runs: readonly Proof[]
) {
  const git = (at: string, ...args: string[]) =>
    io.git(["-C", at, ...args]).catch(() => undefined);
  const now = new Set<string>();
  const heads = runs.length
    ? target.kind === "worktree"
      ? [{ at: target.path, tree: treeHere(target.path) }]
      : await Promise.all(
          repos.map(async ({ path, head }) => {
            const at = join(root, path);
            const tree = await git(
              at,
              "rev-parse",
              "-q",
              "--verify",
              `${head}^{tree}`
            );
            return { at, tree: tree?.trim() };
          })
        )
    : [];
  for (const { at, tree } of heads) {
    for (const old of new Set(runs.map((p) => p.tree))) {
      if (!(tree && /^[0-9a-f]{40,64}$/.test(old))) {
        continue;
      }
      const moved =
        old === tree
          ? ""
          : await git(at, "diff", "--name-only", "-z", old, tree);
      if (
        moved
          ?.split("\0")
          .filter(Boolean)
          .every((f) => /\.md$/i.test(f))
      ) {
        now.add(old);
      }
    }
  }
  return (p: Proof) => now.has(p.tree);
}

/** The runs kept for a change, each with whether it's of the change's code as it stands. */
export async function runsOf(
  io: Pick<Io, "git">,
  store: string,
  root: string,
  whole: Pick<Review, "target" | "repos">
) {
  const { target } = whole;
  const branch =
    target.kind === "worktree" ? await branchAt(io, target.path) : undefined;
  const runs = [
    ...proofs(store, idOf(target)),
    ...(branch ? proofs(store, `branch:${branch}`) : []),
  ];
  return { runs, now: await currentRuns(io, root, whole, runs) };
}

const SAID: Record<string, (p?: Proof) => string> = {
  said: () => "never run with treefy proof",
  old: () => "ran on code that has changed since",
  failed: (p) => `failed, exit ${p?.code}`,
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
  const last = Math.max(
    0,
    ...(await Promise.all(
      whole.repos
        .filter((x) => x.head)
        .map(
          async (x) =>
            Number(
              await io.git([
                "-C",
                join(root, x.path),
                "log",
                "-1",
                "--format=%ct",
                x.head,
              ])
            ) * 1000
        )
    ))
  );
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
  const mine = card(store, entry);
  const { runs, now } = await runsOf(io, store, root, whole);
  const works = (mine?.works ?? []).map((w): Shown => ({
    ...w,
    ...provenBy(w, runs, now),
    commands: commandsIn(w.text, runs),
  }));
  const size = sizeOf(whole);
  const must = mustReads(whole).size > 0;
  const calls = (call: string) =>
    pre?.steps.filter((s) => s.call === call).length ?? 0;
  const claims = works.filter((w) => w.state in SAID && w.commands.length);
  const left = [
    ...(walk
      ? old(walk)
        ? [
            "- The tour is older than the change's last commit: check it still holds, then write it again with treefy tour --write <tour.md>",
          ]
        : []
      : ["- No tour: write one with treefy tour --write <tour.md>"]),
    ...(unwalked.length
      ? [
          `- The tour has no step in ${unwalked.join(", ")}: one tour covers the whole change, so print it with treefy tour, add steps there, and write it again`,
        ]
      : []),
    ...(pre
      ? old(pre)
        ? [
            "- The pre-review is older than the change's last commit: have a fresh agent pre-review it again",
          ]
        : []
      : [
          "- No pre-review: have a fresh agent write one with treefy prereview --write <prereview.md>",
        ]),
    ...(unjudged.length
      ? [
          `- The pre-review has no step in ${unjudged.join(", ")}: one covers the whole change, so have a fresh agent add its calls there`,
        ]
      : []),
    ...(mine
      ? [
          ...(old(mine)
            ? [
                "- The task card is older than the change's last commit: check it still holds, then write it again with treefy card --write <card.md>",
              ]
            : []),
          ...list(
            `${plural(claims.length, "proven line")} on the card with no passing run on this code: run each command with treefy proof -- <command>, or say "not proven"`,
            claims.map((w) => `${w.text}: ${SAID[w.state]!(w.run)}`)
          ),
          ...(works.every((w) => w.state === "said" && !w.commands.length)
            ? [
                "- Nothing on the card is backed by a run: keep one with treefy proof -- <command> and end its line with it in backticks, or say openly what is not proven",
              ]
            : []),
        ]
      : [
          "- No task card: write one with treefy card --write <card.md>, the four things the reviewer reads first",
        ]),
    ...(mine && deep(size, must) && mine.reviews.length < 2
      ? [
          `- This change is deep (${must ? "must-read code" : `${size.code} lines of code to read`}): have two fresh reviews of it, the regular one and one on performance, security, simplicity and logic, fix what holds, and say what each found under the card's ## Reviews`,
        ]
      : []),
    ...list(
      `${plural(wrong.length, "place")} the pre-review calls ✗: fix each and pre-review again, or say why in the PR body`,
      wrong.map(
        (s) => `${s.title}${placeText(s.at) ? ` (${placeText(s.at)})` : ""}`
      )
    ),
    ...list(
      `${plural(notesOn.length, "open note")} on it: act on each, then treefy notes --resolve <id> --reply "<what you did>"`,
      notesOn.map((n) => `${n.id}: ${n.text.split("\n")[0]}`)
    ),
  ];
  return {
    left,
    ...(mine && { card: mine }),
    old: !!mine && old(mine),
    works,
    size,
    lane: laneOf(size, {
      must,
      wrong: calls("✗"),
      looks: calls("?") + (mine?.needs.length ?? 0),
    }),
    wrong: calls("✗"),
    looks: calls("?"),
    must,
  };
}
