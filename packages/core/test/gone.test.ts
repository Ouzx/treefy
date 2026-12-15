import { rmSync } from "node:fs";

import { describe, expect, test } from "vitest";

import { gone, unheld } from "../src";
import type { Doubt } from "../src";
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
