import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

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
