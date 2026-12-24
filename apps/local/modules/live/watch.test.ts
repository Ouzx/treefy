import { cpSync, mkdirSync, renameSync, rmSync } from "node:fs";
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
  return { ready: w.ready, told, count: () => count, seen: w.seen };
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
        // The second time it lists the files, for a new folder: another change, the moment before it sets its watches again
        if (args.includes("-co") && ++lists === 2) {
          write(dir, { "src/job.ts": "c\n" });
        }
        return out;
      },
    });
    await w.ready;
    write(dir, { "lib/new.ts": "b\n" });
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

  test("a folder moved away and put back as a copy is watched again, the folders in it too", async () => {
    const dir = repo({ "src/pay/job.ts": "a\n" });
    const w = watched(dir);
    await w.ready;
    renameSync(join(dir, "src"), join(dir, "old"));
    cpSync(join(dir, "old"), join(dir, "src"), { recursive: true });
    expect(await w.told(1)).toBe(true);
    await sleep(300 * slow);
    const before = w.count();
    write(dir, { "src/pay/job.ts": "b\n" });
    expect(await w.told(before + 1)).toBe(true);
  });

  test("a file added to git's index alone tells no page, and counts as a change for whoever asks", async () => {
    const dir = repo({ "src/job.ts": "a\n" });
    write(dir, { "src/job.ts": "b\n" });
    const w = watched(dir);
    await w.ready;
    const before = w.seen();
    git(dir, "add", "-A");
    await sleep(300 * slow);
    expect([w.count(), typeof before]).toEqual([0, "number"]);
    expect(w.seen()).toBeGreaterThan(before!);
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

  test("a file saved, a commit or a note asks git for no folder again; a new folder, a worktree or a changed .gitignore does", async () => {
    const dir = repo({ ".gitignore": "*.js\n", "src/job.ts": "a\n" });
    let lists = 0;
    const w = watched(dir, {
      ...io,
      git: (args) => (args.includes("-co") && lists++, io.git(args)),
    });
    await w.ready;
    let told = 0;
    const after = async (change: () => unknown) => {
      lists = 0;
      change();
      expect(await w.told(++told)).toBe(true);
      // What came while it was told is told too, before the next one
      await sleep(200);
      told = w.count();
      return lists > 0;
    };
    expect(await after(() => write(dir, { "src/job.ts": "b\n" }))).toBe(false);
    expect(await after(() => write(dir, { "src/new.ts": "n\n" }))).toBe(false);
    expect(await after(() => rmSync(join(dir, "src/new.ts")))).toBe(false);
    expect(
      await after(() => git(dir, "update-ref", "refs/heads/x", "HEAD"))
    ).toBe(false);
    expect(await after(() => write(dir, { "lib/a.ts": "a\n" }))).toBe(true);
    expect(await after(() => write(dir, { ".gitignore": "\n" }))).toBe(true);
    const wt = `${dir}-wt`;
    onTestFinished(() => rmSync(wt, { recursive: true, force: true }));
    expect(await after(() => git(dir, "worktree", "add", "-q", wt, "x"))).toBe(
      true
    );
    expect(await after(() => write(wt, { "src/job.ts": "w\n" }))).toBe(false);
  });

  test("a folder that gets a file of its own name, ignored, is still watched: go build's cmd/server/server", async () => {
    const dir = repo({
      ".gitignore": "cmd/server/server\n",
      "cmd/server/main.go": "a\n",
    });
    const w = watched(dir);
    await w.ready;
    write(dir, { "cmd/server/server": "binary" });
    await sleep(400);
    const before = w.count();
    write(dir, { "cmd/server/main.go": "b\n" });
    expect(await w.told(before + 1)).toBe(true);
  });

  test("a file written all the time, as a log git ignores is, holds no other change back", async () => {
    const dir = repo({ ".gitignore": "*.log\n", "src/job.ts": "a\n" });
    const w = watched(dir);
    await w.ready;
    let n = 0;
    const log = setInterval(() => write(dir, { "dev.log": `${n++}` }), 20);
    onTestFinished(() => clearInterval(log));
    await sleep(100);
    write(dir, { "src/job.ts": "b\n" });
    expect(await w.told(1)).toBe(true);
  });

  test("while a slow pass runs, all that changes waits for one more, not one each", async () => {
    const dir = repo({ "src/job.ts": "a\n" });
    const w = watched(dir, {
      ...io,
      git: async (args) => (
        args.includes("check-ignore") && (await sleep(500)),
        io.git(args)
      ),
    });
    await w.ready;
    for (let i = 0; i < 6; i++) {
      write(dir, { "src/job.ts": `${i}\n` });
      await sleep(100);
    }
    const during = w.count();
    await sleep(1800);
    expect(w.count() - during).toBeLessThanOrEqual(2);
    expect(w.count()).toBeGreaterThan(0);
  });

  test("a submodule whose folder has a space in its name is watched too", async () => {
    const ws = repo({ "README.md": "ws\n" });
    git(ws, "submodule", "add", "-q", repo({ "l.ts": "l\n" }), "my lib");
    commit(ws, {}, "add my lib");
    const w = watched(ws);
    await w.ready;
    write(join(ws, "my lib"), { "l.ts": "b\n" });
    expect(await w.told(1)).toBe(true);
  });
});
