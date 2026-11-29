import { execFile } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, realpath, stat } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";

import type { Io } from "@treefy/core";

/** The working tree a path is in: the nearest folder above it that holds a .git, a submodule's or a worktree's own; none outside any. */
const treeOf = (path: string) => {
  for (let d = dirname(path); ; d = dirname(d)) {
    if (existsSync(join(d, ".git"))) {
      return d;
    }
    if (dirname(d) === d) {
      return undefined;
    }
  }
};

/**
 * Git and the files on disk, as the review reaches them from a shell. Git's exit 1 is its "no" (no match, no merge base), not a failure.
 * Git runs with core.fsmonitor off: a repo's own config can name a program for it, which git status would run (your hooks stay yours).
 */
export const io: Io = {
  git: (args) =>
    new Promise((done, failed) =>
      execFile(
        "git",
        ["-c", "core.fsmonitor=false", ...args],
        { encoding: "utf-8", maxBuffer: Infinity },
        (err, out, text) =>
          err && err.code !== 1
            ? failed(new Error(text.trim() || err.message))
            : done(out)
      )
    ),
  // Regular files only: a link a repo holds to a device (/dev/zero) would never end. And only inside the working tree the path is
  // in, its links followed: a link a repo commits to ~/.ssh/id_ed25519 reads as no file, one to a file beside it as that file
  read: async (path) => {
    const real = await realpath(path).catch(() => undefined);
    const tree = treeOf(resolve(path));
    const top = tree && (await realpath(tree).catch(() => undefined));
    if (!real || (tree && !(top && real.startsWith(top + sep)))) {
      return undefined;
    }
    return (await stat(real).catch(() => undefined))?.isFile()
      ? readFile(real, "utf-8").catch(() => undefined)
      : undefined;
  },
};
