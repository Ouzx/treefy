import { answered, quiet } from "./body";
import type { Io } from "./git";
import { hash } from "./marks";
import { headBranch, integration } from "./review/repo";
import { idOf } from "./review/target";
import type { Flag, Review, Target } from "./review/types";
import { escapeRegExp } from "./view";

// A flag by an id, and the answer an agent keeps to it till the PR body gives it (`treefy flag set`, `treefy review --body`)

/** An answer kept to a flag: found by the flag's id in the same piece of work, and only while the flag says the same. */
export interface Answer {
  id: string;
  /** The piece of work it's said in (`workOf`). */
  of: string;
  /** The flag's words then, as its own repo's review has them. */
  flag: string;
  why: string;
  /** ISO 8601. */
  written: string;
}

/** The repo of a review a flag is in, by its path there. */
const repoOf = (r: Pick<Review, "repos">, f: Flag) => {
  const path = f.kind === "unexplained" ? f.file : f.doc;
  return (
    r.repos
      .map((x) => x.path)
      .filter((x) => x && path.startsWith(`${x}/`))
      .sort((a, b) => b.length - a.length)[0] ?? ""
  );
};
/**
 * A flag's words, or its place, as the review of its own repo, at `repo` in this one, has them: that path off where a path of the
 * review stands (flags.ts), never in a reference as its doc has it, nor in a folder of the repo that has the repo's name.
 */
const own = (words: string, repo: string) =>
  repo
    ? words.replaceAll(
        new RegExp(`(^|: the root tree, | in )${escapeRegExp(repo)}/`, "g"),
        "$1"
      )
    : words;

/** What a flag is about, without what may change while it stays: how many hunks, or why a reference names nothing. */
const about = (f: Flag) =>
  f.kind === "unexplained"
    ? f.file
    : f.kind === "unbacked"
      ? f.text.slice(0, f.text.lastIndexOf(": "))
      : f.kind === "stale"
        ? f.text.slice(0, f.text.indexOf(`: ${f.ref}: `) + f.ref.length + 2)
        : f.text;

/**
 * Each flag's id in a review, by its words: short, and the same while the flag is about the same place, whichever repo of a workspace
 * the review starts from. `at`, the path in its workspace of the repo reviewed, when it's one inside it.
 */
export const flagIds = (r: Pick<Review, "repos" | "flags">, at = "") =>
  new Map(
    r.flags.map((f) => {
      const repo = repoOf(r, f);
      const whole = [at, repo].filter(Boolean).join("/");
      return [f.text, hash(`${whole} ${f.kind} ${own(about(f), repo)}`)];
    })
  );

/** Why an answer is none to a flag, if so: beside must-read code it takes none; and that no doc covers the code says only what the flag does. */
export const answerFlaw = (f: Flag, why: string) =>
  f.kind === "unexplained" && f.must
    ? "a must-read node names this file, so no answer closes the flag: name the code in its node"
    : answered({ repos: [], flags: [f] }, `- ${quiet(f.text)} → ${why}`)[f.text]
      ? undefined
      : why
        ? "that says what the flag does: say why the code needs no node, or draw the flow it's part of"
        : "an answer is a sentence on why it's right as it is";

/** The answers kept to a review's flags, by the flag's words: each one said in this piece of work, of the flag as it is now. */
export function keptAnswers(
  r: Pick<Review, "repos" | "flags">,
  all: readonly Answer[],
  of: string,
  at = ""
): Record<string, string> {
  const ids = flagIds(r, at);
  return Object.fromEntries(
    r.flags.flatMap((f) => {
      const words = own(f.text, repoOf(r, f));
      const a = all.findLast(
        (x) => x.of === of && x.id === ids.get(f.text) && x.flag === words
      );
      return a ? [[f.text, a.why]] : [];
    })
  );
}

/** An answer to keep to a flag of a review, `at` as `flagIds` takes it. */
export const answerTo = (
  r: Pick<Review, "repos" | "flags">,
  f: Flag,
  of: string,
  why: string,
  at = ""
): Answer => ({
  id: flagIds(r, at).get(f.text)!,
  of,
  flag: own(f.text, repoOf(r, f)),
  why,
  written: new Date().toISOString(),
});

/**
 * The piece of work a change is part of, seen from the folder `dir`, which what's said of it goes by: its branch, from the first
 * uncommitted line to the PR, a range that ends at the branch's head too; on the integration branch, or on none, what's on top of the
 * commit it's at, `commit:<that>..`, as the next change there is another.
 */
export async function workOf(
  io: Io,
  dir: string,
  target: Target
): Promise<string> {
  if (target.kind === "branch") {
    return idOf(target);
  }
  const at = target.kind === "worktree" ? target.path : dir;
  const asked = async (rev: string) =>
    (await io.git(["-C", at, "rev-parse", "-q", "--verify", rev])).trim();
  const here = await headBranch(io, at);
  if (target.kind === "worktree") {
    const main = (await integration(io, at)).includes(`refs/heads/${here}`);
    return here && !main ? `branch:${here}` : `commit:${await asked("HEAD")}..`;
  }
  const { from, rev } = target;
  if (from && (await asked(`refs/heads/${rev}`))) {
    return `branch:${rev}`;
  }
  // By its hash: HEAD, or a short name, is another commit later
  const whole = await asked(`${rev}^{commit}`);
  return from && here && whole === (await asked("HEAD"))
    ? `branch:${here}`
    : idOf({ ...target, rev: whole || rev });
}
