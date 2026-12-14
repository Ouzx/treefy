import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import * as fx from "@treefy/core/test/fixture";
import { expect, test } from "vitest";

import type { Snapshot } from "./app/types";
import { sample } from "./sample";

const file = join(import.meta.dirname, "app", "sample.json");

test("the tour's sample: a small made-up repo in a snapshot's shape, a branch to review with its tour, and nothing of this machine", () => {
  const text = readFileSync(file, "utf-8");
  expect(text.length).toBeLessThan(150_000);
  expect(text).not.toMatch(/\/home\/|\/Users\/|\/tmp\//);
  const data = JSON.parse(text) as Snapshot;
  expect(Object.keys(data.projects)).toEqual(["tea-timer"]);
  const p = data.projects["tea-timer"]!;
  expect(p.project.catalog.root).toBe("docs/index.md");
  expect(p.project.catalog.flows.map((f) => f.path).sort()).toEqual([
    "docs/brew.md",
    "docs/index.md",
    "docs/notify.md",
  ]);
  expect(p.project.entries.map((e) => e.id)).toContain("branch:wt/steep-alarm");
  expect(p.reviews["branch:wt/steep-alarm"]!.files.length).toBeGreaterThan(2);
  expect(p.tours?.["branch:wt/steep-alarm"]?.steps.length).toBeGreaterThan(1);
});

test("app/sample.json is what bun apps/local/sample.ts writes", async () => {
  expect(await sample()).toBe(readFileSync(file, "utf-8"));
});

test("given a folder, the sample's repo is made there and kept, the preview's tea-timer clone", async () => {
  const keep = mkdtempSync(join(tmpdir(), "treefy-keep-"));
  try {
    expect(await sample(keep)).toBe(readFileSync(file, "utf-8"));
    expect(existsSync(join(keep, "tea-timer", ".git"))).toBe(true);
  } finally {
    rmSync(keep, { recursive: true, force: true });
  }
});

test("run from a git hook in a linked worktree, whose environment names that worktree's git folder and index, it never touches that worktree", async () => {
  const dir = fx.repo({ "a.txt": "a\n" });
  const wt = join(fx.scratch(), "wt");
  fx.git(dir, "worktree", "add", "-qb", "wt/x", wt);
  const head = fx.git(wt, "rev-parse", "HEAD");
  const gitDir = fx.git(wt, "rev-parse", "--absolute-git-dir").trim();
  const was = { ...process.env };
  Object.assign(process.env, {
    GIT_DIR: gitDir,
    GIT_INDEX_FILE: join(gitDir, "index"),
  });
  try {
    expect(await sample()).toBe(readFileSync(file, "utf-8"));
  } finally {
    process.env = was;
  }
  expect(fx.git(wt, "rev-parse", "HEAD")).toBe(head);
  expect(fx.git(wt, "status", "--porcelain")).toBe("");
});
