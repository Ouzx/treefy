import { execFile, spawn } from "node:child_process";
import { existsSync } from "node:fs";
import { readFile, realpath, stat } from "node:fs/promises";
import { dirname, join, resolve, sep } from "node:path";

import type { Io } from "@treefy/core";

/**
 * Runs git, handing each line of its output to `line` as it comes, until `line` has enough (false), `signal` aborts or git ends;
 * git is ended then, its output never read whole. Its exit 1 is its "no"; a failure rejects with its words, an abort with the abort.
 */
export const gitLines = (
  args: string[],
  line: (text: string) => boolean,
  signal?: AbortSignal
) =>
  new Promise<void>((done, failed) => {
    const git = spawn("git", ["-c", "core.fsmonitor=false", ...args], {
      signal,
      stdio: ["ignore", "pipe", "pipe"],
    });
    let [rest, said, enough] = ["", "", false];
    git.stdout.setEncoding("utf-8").on("data", (chunk: string) => {
      const parts = (rest + chunk).split("\n");
      rest = parts.pop() ?? "";
      for (const p of parts) {
        if (!enough && !line(p)) {
          enough = true;
          git.kill();
        }
      }
    });
    git.stderr.setEncoding("utf-8").on("data", (c: string) => (said += c));
    git.on("error", failed);
    git.on("close", (code) => {
      if (enough) {
        return done();
      }
      if (rest) {
        line(rest);
      }
      return code === 0 || code === 1
        ? done()
        : failed(new Error(said.trim() || `git exited with ${code}`));
    });
  });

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
