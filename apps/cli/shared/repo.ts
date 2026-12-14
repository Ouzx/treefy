import { execFileSync } from "node:child_process";
import { lstatSync, realpathSync } from "node:fs";
import { dirname, resolve, sep } from "node:path";

import { targetOf } from "@treefy/core";
import type { Target } from "@treefy/core";
import { io } from "@treefy/local/shared/io";
import { linkedRepos } from "@treefy/local/shared/links";
import { home, named } from "@treefy/local/shared/notes";

// What the verbs share: the repo around a folder, and the change a word names in it

export const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf-8", maxBuffer: Infinity });

/** The repo's top folder around a folder. */
export const topOf = (dir: string) =>
  git("-C", dir, "rev-parse", "--show-toplevel").trim();

/**
 * Whether a path to write is inside the repo at `root` by its real path, as io's `inside` reads: the path or its nearest folder
 * that is there, links resolved, so a link the repo commits can't lead a write out of it; a link that leads nowhere is outside.
 */
export function inRepo(root: string, path: string) {
  let at = resolve(path);
  while (!lstatSync(at, { throwIfNoEntry: false })) {
    at = dirname(at);
  }
  try {
    const [top, real] = [realpathSync(root), realpathSync(at)];
    return real === top || real.startsWith(top + sep);
  } catch {
    return false;
  }
}

/** A word for what to review: a path to a worktree starts with . or /; any other word is a name. */
export const folder = (word?: string, from = ".") =>
  word && /^[./]/.test(word) ? resolve(from, word).replaceAll("\\", "/") : word;

/** A word for notes and tours: a path to a worktree (it starts with . or /), any submodule's included, else a name. */
export const entryWord = (word: string, from = ".") =>
  /^[./]/.test(word) ? `worktree:${resolve(from, word)}` : word;

/** A worktree a word names by its path or folder, read as treefy run in it reads it: its branch once it has commits of its own. worktree:<path> keeps its uncommitted changes. */
const asRun = async (t: Target, word?: string) =>
  t.kind === "worktree" && word && !word.startsWith("worktree:")
    ? targetOf(io, t.path)
    : t;

/** What a word names in the repo at `top`, a path from the folder `from`: a worktree as treefy run in it reads it. */
export const targetIn = async (top: string, word?: string, from = ".") =>
  asRun(await targetOf(io, top, folder(word, from)), word);

/** The home around a folder, its store, and the change a word names for its notes and tours; with none, the one treefy review reads. */
export async function changeAt(dir: string, word?: string) {
  const { root, store } = await home(io, dir);
  const target = word
    ? await asRun(await named(io, root, entryWord(word, dir)), word)
    : await targetOf(io, topOf(dir));
  return { root, store, target };
}

/** The repos linked to the project around a folder, by name: a link whose first folder is one's name resolves there. */
export const linkedAt = async (dir: string) =>
  linkedRepos((await home(io, dir)).store);
