import { execFile } from "node:child_process";

import type { Io } from "@treefy/core";

import { CONFIG } from "./io";
import { known } from "./known";

/** What merging two commits would give: the tree it would write, and the files that conflict; nothing checked out, no ref moved. */
interface Merge {
  tree: string;
  files: string[];
}

const TREE = [
  "merge-tree",
  "--write-tree",
  "--name-only",
  "--no-messages",
  "-z",
];
/** By the two commits, as what they give never changes. */
const merges = known<Merge>();

/** What merging one commit into another would give, asked of git once; none when git can't merge them at all (no history in common). */
export const merging = (io: Io, dir: string, a: string, b: string) =>
  merges(`${a} ${b}`, async () => {
    const [tree = "", ...files] = (
      await io.git(["-C", dir, ...TREE, a, b]).catch(() => "")
    ).split("\0");
    return tree ? { tree, files: files.filter(Boolean) } : undefined;
  });

/** Makes merges with one git, in their order, until one it can't make ends it: what it printed till then. */
const made = (dir: string, keys: readonly string[]) =>
  new Promise<string[]>((done) => {
    const git = execFile(
      "git",
      [...CONFIG, "-C", dir, ...TREE, "--stdin"],
      { encoding: "utf-8", maxBuffer: Infinity },
      (_, out) => done(out.split("\0"))
    );
    git.stdin?.on("error", () => {});
    git.stdin?.end(`${keys.join("\n")}\n`);
  });

/**
 * Asks git ahead for all the merges in a repo that will be asked for one at a time (`merging`), as one git makes them all in the time
 * it takes to start a few. Two with no history in common end that git, and the next goes on after them; by a git too old for it,
 * each is asked for then.
 */
export async function mergeAhead(
  dir: string,
  pairs: readonly (readonly [string, string])[]
) {
  let left = [...new Set(pairs.map((p) => p.join(" ")))].filter(
    (key) => !merges.has(key)
  );
  while (left.length > 1) {
    const words = await made(dir, left);
    // Each merge: whether it's clean, its tree, the files that conflict, and an empty word that ends them
    let [n, at] = [0, 0];
    for (let end = words.indexOf("", at); end - at > 1; n++) {
      const [, tree = "", ...files] = words.slice(at, end);
      await merges(left[n]!, async () => ({ tree, files }));
      at = end + 1;
      end = words.indexOf("", at);
    }
    if (!n) {
      return;
    }
    left = left.slice(n + 1);
  }
}
