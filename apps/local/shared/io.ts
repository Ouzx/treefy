import { execFile, spawn } from "node:child_process";
import { readFile, realpath, stat } from "node:fs/promises";
import { join, sep } from "node:path";

import type { Io } from "@treefy/core";

/**
 * What git is told over your config and the repo's own. core.fsmonitor off: a repo's own config can name a program for it, which git
 * status would run (your hooks stay yours). log.showSignature off: git log and git reflog would say who signed each commit in lines
 * of their own, among the ones read. submodule.recurse off: git grep refuses it beside the files git doesn't track yet. grep.column
 * off: git grep would put a column number before each line it finds.
 */
export const CONFIG = [
  "-c",
  "core.fsmonitor=false",
  "-c",
  "log.showSignature=false",
  "-c",
  "submodule.recurse=false",
  "-c",
  "grep.column=false",
];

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
    const git = spawn("git", [...CONFIG, ...args], {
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

/** Git and the files on disk, as the review reaches them from a shell. Git's exit 1 is its "no" (no match, no merge base), not a failure. */
export const io: Io = {
  git: (args) =>
    new Promise((done, failed) =>
      execFile(
        "git",
        [...CONFIG, ...args],
        { encoding: "utf-8", maxBuffer: Infinity },
        (err, out, text) =>
          err && err.code !== 1
            ? failed(new Error(text.trim() || err.message))
            : done(out)
      )
    ),
  // Regular files only: a link a repo holds to a device (/dev/zero) would never end. And only inside the folder the caller names (a
  // repo's or a worktree's), both with their links resolved: a link a repo commits to ~/.ssh/id_ed25519, or to a folder out of it
  // (link -> .., even onto another repo), reads as no file; one to a file or folder inside it as that file
  read: async (root, path) => {
    const real = await inside(root, path);
    return real ? readFile(real, "utf-8").catch(() => undefined) : undefined;
  },
  // The same file's size, so the review lists a big untracked file without reading it
  size: async (root, path) => {
    const real = await inside(root, path);
    return real ? (await stat(real).catch(() => undefined))?.size : undefined;
  },
  // One git reads them all: a name a line, each answered by a line that says its kind and its size in bytes, then the bytes
  texts: async (dir, names) => {
    // A name with a line break would be two: git show takes it as it is
    const asked = names.filter((n) => !n.includes("\n"));
    const out = asked.length
      ? await gitBytes(
          ["-C", dir, "cat-file", "--batch"],
          `${asked.join("\n")}\n`
        )
      : Buffer.alloc(0);
    const found = new Map<string, string>();
    let at = 0;
    for (const name of asked) {
      const end = out.indexOf(10, at);
      const [, kind, size] =
        /^[0-9a-f]+ (\w+) (\d+)$/.exec(out.toString("utf-8", at, end)) ?? [];
      at = end + 1;
      if (kind) {
        if (kind === "blob") {
          found.set(name, out.toString("utf-8", at, at + Number(size)));
        }
        at += Number(size) + 1;
      }
    }
    return Promise.all(
      names.map((n) =>
        n.includes("\n")
          ? io.git(["-C", dir, "show", n]).catch(() => undefined)
          : found.get(n)
      )
    );
  },
};

/** Runs a git command that writes: io's git takes exit 1 as git's "no", which here is a refusal, so any exit but 0 rejects with git's words. */
export const gitDo = (args: string[]) =>
  new Promise<void>((done, failed) =>
    execFile(
      "git",
      [...CONFIG, ...args],
      { encoding: "utf-8", maxBuffer: Infinity },
      (err, out, text) =>
        err
          ? failed(new Error(text.trim() || out.trim() || err.message))
          : done()
    )
  );

/** A regular file's real path when it is inside `root`, both with their links resolved; else undefined (io's read). */
export async function inside(root: string, path: string) {
  const [top, real] = await Promise.all(
    [root, join(root, path)].map((p) => realpath(p).catch(() => undefined))
  );
  if (!top || !real?.startsWith(top + sep)) {
    return undefined;
  }
  return (await stat(real).catch(() => undefined))?.isFile() ? real : undefined;
}

/** Git's output as bytes, for a blob that isn't text (an image), given `input` when it reads some; its failure rejects with its words. */
export const gitBytes = (args: string[], input = "") =>
  new Promise<Buffer>((done, failed) => {
    const git = execFile(
      "git",
      [...CONFIG, ...args],
      { encoding: "buffer", maxBuffer: Infinity },
      (err, out, text) =>
        err
          ? failed(new Error(text.toString().trim() || err.message))
          : done(out)
    );
    // Git gone before it read it all says why itself
    git.stdin?.on("error", () => {});
    git.stdin?.end(input);
  });
