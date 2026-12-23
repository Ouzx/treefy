import { mkdirSync, rmSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import type { Io } from "@treefy/core";
import { commit, git, repo, slow, write } from "@treefy/core/test/fixture";
import { describe, expect, onTestFinished, test } from "vitest";

import { io } from "../../shared/io";
import { watchRepo } from "./watch";

/** Watches a repo through `through`, counting the changes it tells; `told(n)` waits until it has told `n`, false after `ms`. */
const watched = (dir: string, through: Io = io) => {
  let count = 0;
  const w = watchRepo(through, dir, () => count++, 50);
  onTestFinished(() => w.stop());
  const told = async (n: number, ms = 2000 * slow) => {
    const end = Date.now() + ms;
    while (count < n && Date.now() < end) {
      await sleep(10);
    }
    return count >= n;
  };
  return { ready: w.ready, told };
};

describe("watchRepo", () => {
  test("a change made once it's ready is told, however long git takes to list the folders", async () => {
    const dir = repo({ "src/job.ts": "a\n" });
    const w = watched(dir, {
      ...io,
      git: async (args) => (await sleep(100), io.git(args)),
    });
    await w.ready;
    write(dir, { "src/job.ts": "b\n" });
    expect(await w.told(1)).toBe(true);
  });

  test("a change made just as it sets its watches again is told too", async () => {
    const dir = repo({ "src/job.ts": "a\n" });
    let lists = 0;
    const w = watched(dir, {
      ...io,
      git: async (args) => {
        const out = await io.git(args);
        // The second time it lists the files, for the first change: another, the moment before it sets its watches again
        if (args.includes("-co") && ++lists === 2) {
          write(dir, { "src/job.ts": "c\n" });
        }
        return out;
      },
    });
    await w.ready;
    write(dir, { "src/job.ts": "b\n" });
    expect(await w.told(2)).toBe(true);
  });

  test("a folder removed and made again is watched again", async () => {
    const dir = repo({ "src/job.ts": "a\n" });
    const w = watched(dir);
    await w.ready;
    rmSync(join(dir, "src"), { recursive: true });
    write(dir, { "src/job.ts": "b\n" });
    expect(await w.told(1)).toBe(true);
    write(dir, { "src/job.ts": "c\n" });
    expect(await w.told(2)).toBe(true);
  });

  test("a new folder git doesn't track yet is watched once a file is in it: that file's later edits are told", async () => {
    const dir = repo({ "src/job.ts": "a\n" });
    const w = watched(dir);
    await w.ready;
    write(dir, { "lib/new.ts": "a\n" });
    expect(await w.told(1)).toBe(true);
    write(dir, { "lib/new.ts": "b\n" });
    expect(await w.told(2)).toBe(true);
  });

  test("an empty new folder is watched: a file written in it long after is told", async () => {
    const dir = repo({ "src/job.ts": "a\n" });
    const w = watched(dir);
    await w.ready;
    mkdirSync(join(dir, "lib"));
    expect(await w.told(1)).toBe(true);
    write(dir, { "lib/new.ts": "a\n" });
    expect(await w.told(2)).toBe(true);
  });

  test("an image kept for a note, or the server's own copies, is no change; a note is", async () => {
    const dir = repo({ "src/job.ts": "a\n" });
    write(dir, {
      ".git/treefy/images/a.png": "x",
      ".git/treefy/sessions/s1.json": "{}",
    });
    const w = watched(dir);
    await w.ready;
    write(dir, { ".git/treefy/images/b.png": "x" });
    expect(await w.told(1, 400)).toBe(false);
    write(dir, { ".git/treefy/sessions/s1.json": "[]" });
    expect(await w.told(1)).toBe(true);
  });

  test("a file git ignores, written in a folder it tracks, is no change: an editor's swap file, a build's output; a file it doesn't ignore beside them still is", async () => {
    const dir = repo({ ".gitignore": "*.swp\n*.js\n", "src/job.ts": "a\n" });
    let lists = 0;
    const w = watched(dir, {
      ...io,
      git: (args) => (args.includes("-co") && lists++, io.git(args)),
    });
    await w.ready;
    write(dir, { "src/.job.ts.swp": "x", "src/job.js": "x", "a.js": "x" });
    rmSync(join(dir, "src/.job.ts.swp"));
    expect(await w.told(1, 500 * slow)).toBe(false);
    // Not even its folders listed again
    expect(lists).toBe(1);
    write(dir, { "src/job.js": "y", "src/job.ts": "b\n" });
    expect(await w.told(1)).toBe(true);
  });

  test("an agent's edit in a worktree of a submodule is told, as a workspace's tasks run there", async () => {
    const lib = repo({ "l.ts": "l\n" });
    const ws = repo({ ".gitignore": "worktrees/\n" });
    git(ws, "submodule", "add", "-q", lib, "lib");
    commit(ws, {}, "add lib");
    const wt = join(ws, "worktrees/wt-lib-x");
    git(join(ws, "lib"), "worktree", "add", "-q", "-b", "wt/x", wt);
    const w = watched(ws);
    await w.ready;
    write(wt, { "l.ts": "b\n" });
    expect(await w.told(1)).toBe(true);
  });

  test("a commit in a submodule that keeps its git folder in its checkout is told", async () => {
    const lib = repo({ "l.ts": "l\n" });
    const ws = repo({ "README.md": "ws\n" });
    git(ws, "clone", "-q", lib, "lib");
    git(ws, "submodule", "add", "-q", lib, "lib");
    commit(ws, {}, "add lib");
    const w = watched(ws);
    await w.ready;
    // Only git's folder changes: a new branch at the commit checked out
    git(join(ws, "lib"), "branch", "x");
    expect(await w.told(1)).toBe(true);
  });

  test("a ref moved twice is told twice: git replaces its file each time", async () => {
    const dir = repo({ "src/job.ts": "a\n" });
    commit(dir, { "src/job.ts": "b\n" });
    git(dir, "branch", "x");
    const w = watched(dir);
    await w.ready;
    git(dir, "branch", "-f", "x", "HEAD~");
    expect(await w.told(1)).toBe(true);
    git(dir, "branch", "-f", "x", "HEAD");
    expect(await w.told(2)).toBe(true);
  });

  test("a fetch that brings nothing is no change: git writes FETCH_HEAD each time; a ref it moves still is (ADR-117)", async () => {
    const dir = repo({ "src/job.ts": "a\n" });
    const w = watched(dir);
    await w.ready;
    write(dir, { ".git/FETCH_HEAD": "x\n" });
    expect(await w.told(1, 400 * slow)).toBe(false);
    git(dir, "update-ref", "refs/remotes/origin/main", "HEAD");
    expect(await w.told(1)).toBe(true);
  });
});
