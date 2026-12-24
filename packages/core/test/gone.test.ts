import { rmSync } from "node:fs";

import { describe, expect, test } from "vitest";

import { gone, unheld } from "../src";
import type { Doubt, Io } from "../src";
import { branch, commit, git, io, repo, scratch, write } from "./fixture";

const JOB =
  "export function send(batch: string[]) {\n  return batch.length\n}\n";

const doubt = (id: string, line: string): Doubt => ({
  id,
  file: "src/job.ts",
  line: 2,
  lines: [line],
  why: "I guessed it",
  created: "2026-12-01T09:00:00.000Z",
});

describe("gone: an entry whose change git no longer has, in the repo and its submodules", () => {
  test("a branch none has, a worktree none lists, a commit none holds; any other id never", async () => {
    const dir = repo({ "src/job.ts": JOB });
    branch(dir, "wt/kept", { "src/job.ts": JOB.replace("length", "size") });
    branch(dir, "wt/old", { "src/job.ts": JOB.replace("batch", "items") });
    const old = git(dir, "rev-parse", "wt/old").trim();
    git(dir, "branch", "-qD", "wt/old");
    const kept = `${scratch()}/wt-kept`;
    git(dir, "worktree", "add", "-q", "-b", "wt/a", kept);
    // A worktree's folder deleted without git worktree remove: git lists it as prunable
    const deleted = `${scratch()}/wt-deleted`;
    git(dir, "worktree", "add", "-q", "-b", "wt/b", deleted);
    rmSync(deleted, { recursive: true });
    const head = git(dir, "rev-parse", "HEAD").trim();
    const none = "0123456789abcdef0123456789abcdef01234567";
    const ids = [
      "branch:wt/kept",
      "branch:wt/old",
      `worktree:${dir}`,
      `worktree:${kept}`,
      `worktree:${deleted}`,
      `commit:${head}`,
      `commit:${old}`,
      `commit:${none}`,
      `commit:${head}..${none}`,
      `commit:${none}..${head}`,
      "pr:7",
      "nothing",
    ];
    expect(await gone(io, dir, ids)).toEqual(
      new Set([
        "branch:wt/old",
        `worktree:${deleted}`,
        `commit:${none}`,
        `commit:${head}..${none}`,
        `commit:${none}..${head}`,
      ])
    );
  });

  test("a branch only origin has is kept, as its review reads origin's copy (ADR-121)", async () => {
    const dir = repo({ "src/job.ts": JOB });
    branch(dir, "wt/theirs", { "src/job.ts": JOB.replace("length", "size") });
    git(
      dir,
      "update-ref",
      "refs/remotes/origin/wt/theirs",
      git(dir, "rev-parse", "wt/theirs").trim()
    );
    git(dir, "branch", "-qD", "wt/theirs");
    expect(await gone(io, dir, ["branch:wt/theirs", "branch:wt/none"])).toEqual(
      new Set(["branch:wt/none"])
    );
  });

  test("a branch, worktree or commit a submodule has is kept from the workspace's top", async () => {
    const lib = repo({ "src/job.ts": JOB });
    const ws = repo({ ".gitignore": "worktrees/\n" });
    git(ws, "submodule", "add", "-q", lib, "lib");
    commit(ws, {}, "add lib");
    const wt = `${ws}/worktrees/wt-lib-send`;
    git(`${ws}/lib`, "worktree", "add", "-q", "-b", "wt/send", wt);
    const sent = commit(wt, { "src/job.ts": JOB.replace("length", "size") });
    expect(
      await gone(io, ws, [
        "branch:wt/send",
        `worktree:${wt}`,
        `commit:${sent}`,
        "branch:wt/none",
      ])
    ).toEqual(new Set(["branch:wt/none"]));
  });

  test("one a submodule has is kept while the submodule isn't checked out: on a commit from before it was added, or deinitialized", async () => {
    const inner = repo({ "in.ts": "i\n" });
    const lib = repo({ "src/job.ts": JOB });
    git(lib, "submodule", "add", "-q", inner, "inner");
    commit(lib, {}, "add inner");
    const ws = repo({ "README.md": "ws\n" });
    git(ws, "submodule", "add", "-q", lib, "deps/lib");
    git(ws, "submodule", "update", "-q", "--init", "--recursive");
    const added = commit(ws, {}, "add lib");
    const wt = `${scratch()}/wt-send`;
    git(`${ws}/deps/lib`, "worktree", "add", "-q", "-b", "wt/send", wt);
    const sent = commit(wt, { "src/job.ts": JOB.replace("length", "size") });
    git(`${ws}/deps/lib/inner`, "branch", "wt/inner");
    const ids = [
      "branch:wt/send",
      `worktree:${wt}`,
      `commit:${sent}`,
      "branch:wt/inner",
      "branch:wt/none",
    ];
    git(ws, "checkout", "-q", "HEAD~1");
    rmSync(`${ws}/deps`, { recursive: true, force: true });
    expect(await gone(io, ws, ids)).toEqual(new Set(["branch:wt/none"]));
    git(ws, "checkout", "-q", added);
    git(ws, "submodule", "deinit", "-q", "-f", "deps/lib");
    expect(await gone(io, ws, ids)).toEqual(new Set(["branch:wt/none"]));
  });

  test("git failing in a submodule rejects, never calling its branches gone", async () => {
    const lib = repo({ "src/job.ts": JOB });
    const ws = repo({ "a.md": "a\n" });
    git(ws, "submodule", "add", "-q", lib, "lib");
    commit(ws, {}, "add lib");
    branch(`${ws}/lib`, "wt/send", { "src/job.ts": `${JOB}// sent\n` });
    const head = git(`${ws}/lib`, "rev-parse", "wt/send").trim();
    for (const [verb, id] of [
      ["for-each-ref", "branch:wt/send"],
      ["worktree", `worktree:${ws}/lib`],
      ["rev-parse", `commit:${head}`],
    ] as const) {
      expect(await gone(io, ws, [id])).toEqual(new Set());
      await expect(gone(failing(`${ws}/lib`, verb), ws, [id])).rejects.toThrow(
        "no more processes"
      );
    }
  });
});

/** Git as it is, but for one of its commands in one folder, which fails. */
const failing = (dir: string, verb: string): Io => ({
  ...io,
  git: (args) =>
    args[1] === dir && args.includes(verb)
      ? Promise.reject(new Error("no more processes"))
      : io.git(args),
});

describe("unheld: a doubt no change here holds", () => {
  test("held by a branch's own commits or a worktree's uncommitted changes; on base lines or a deleted branch's, unheld", async () => {
    const dir = repo({ "src/job.ts": JOB });
    branch(dir, "wt/send", {
      "src/job.ts": JOB.replace("batch.length", "batch.length > 0"),
    });
    branch(dir, "wt/old", {
      "src/job.ts": JOB.replace("batch.length", "batch.length > 5"),
    });
    git(dir, "branch", "-qD", "wt/old");
    const wt = `${scratch()}/wt-draft`;
    git(dir, "worktree", "add", "-q", "-b", "wt/draft", wt);
    write(wt, { "src/job.ts": JOB.replace("batch.length", "batch.at(0)") });
    const doubts = [
      doubt("branch", "  return batch.length > 0"),
      doubt("worktree", "  return batch.at(0)"),
      doubt("base", "export function send(batch: string[]) {"),
      doubt("deleted", "  return batch.length > 5"),
    ];
    expect(await unheld(io, dir, doubts)).toEqual(new Set(["base", "deleted"]));
  });

  test("held by what only origin's copy of a branch adds, as its review reads that copy (ADR-121), in a submodule too", async () => {
    const lib = repo({ "src/job.ts": JOB });
    const ws = repo({ "a.md": "a\n" });
    git(ws, "submodule", "add", "-q", lib, "lib");
    commit(ws, {}, "add lib");
    const dir = `${ws}/lib`;
    branch(dir, "wt/theirs", {
      "src/job.ts": JOB.replace("batch.length", "batch.length > 0"),
    });
    // The lines read as a later commit of it leaves them
    git(dir, "checkout", "-q", "wt/theirs");
    commit(dir, { "src/job.ts": JOB.replace("batch.length", "batch.at(0)") });
    git(dir, "checkout", "-q", "main");
    git(dir, "update-ref", "refs/remotes/origin/wt/theirs", "wt/theirs");
    git(dir, "branch", "-qD", "wt/theirs");
    const doubts = [
      doubt("theirs", "  return batch.at(0)"),
      doubt("before", "  return batch.length > 0"),
      doubt("base", "  return batch.length"),
    ];
    expect(await unheld(io, ws, doubts)).toEqual(new Set(["before", "base"]));
  });

  test("git failing rejects, never calling a doubt unheld", async () => {
    const dir = repo({ "src/job.ts": JOB });
    branch(dir, "wt/send", {
      "src/job.ts": JOB.replace("batch.length", "batch.length > 0"),
    });
    const wt = `${scratch()}/wt-draft`;
    git(dir, "worktree", "add", "-q", "-b", "wt/draft", wt);
    write(wt, { "src/job.ts": JOB.replace("batch.length", "batch.at(0)") });
    for (const [at, verb, line] of [
      [dir, "-M", "  return batch.length > 0"],
      [wt, "status", "  return batch.at(0)"],
      [wt, "diff-index", "  return batch.at(0)"],
    ] as const) {
      expect(await unheld(io, dir, [doubt("a", line)])).toEqual(new Set());
      await expect(
        unheld(failing(at, verb), dir, [doubt("a", line)])
      ).rejects.toThrow("no more processes");
    }
  });

  test("one on a file of a submodule not checked out just now stays, as no change there is read", async () => {
    const lib = repo({ "src/job.ts": JOB });
    const ws = repo({ "README.md": "ws\n" });
    git(ws, "submodule", "add", "-q", lib, "lib");
    commit(ws, {}, "add lib");
    git(ws, "submodule", "deinit", "-q", "-f", "lib");
    const lost = { ...doubt("lost", "  nowhere"), file: "src/none.ts" };
    expect(
      await unheld(io, ws, [doubt("there", "  return batch.at(0)"), lost])
    ).toEqual(new Set(["lost"]));
  });

  test("no doubts asks git nothing", async () => {
    const asked: string[][] = [];
    expect(
      await unheld(
        { ...io, git: (args) => (asked.push(args), io.git(args)) },
        scratch(),
        []
      )
    ).toEqual(new Set());
    expect(asked).toEqual([]);
  });
});
