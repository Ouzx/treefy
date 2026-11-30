import { rmSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import type { Io } from "@treefy/core";
import { commit, git, repo, slow, write } from "@treefy/core/test/fixture";
import { describe, expect, onTestFinished, test } from "vitest";

import { io } from "./io";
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
        if (args.includes("ls-files") && ++lists === 2) {
          write(dir, { "src/job.ts": "c\n" });
        }
        return out;
      },
    });
    while (!lists) {
      await sleep(10);
    }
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
});
