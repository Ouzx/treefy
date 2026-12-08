import type { Catalog, Flow } from "@treefy/core";
import { expect, test } from "vitest";

import { factsOf } from "../lib/derive";

// The store the outline reads its settings from sets the page's theme on the document: a stand-in for the browser's
(globalThis as { document?: unknown }).document = {
  documentElement: {
    setAttribute() {},
    removeAttribute() {},
    style: { setProperty() {} },
    classList: { toggle() {} },
  },
};
(globalThis as { screen?: unknown }).screen = { width: 1440 };
const { outline } = await import("./outline");

const flow = (path: string, attach: string[] = [], loose = false): Flow => ({
  path,
  title: path,
  tree: "Doc\n└── a node",
  attach: attach.map((doc, i) => ({ node: `0.${i}`, doc })),
  variants: [],
  ...(loose && { loose: true as const }),
});

test("a workspace's repos each hang under their own root tree: only a doc its root can't reach is loose", () => {
  const cat: Catalog = {
    root: "docs/index.md",
    roots: ["docs/index.md", "lib/docs/index.md"],
    variants: [],
    flows: [
      flow("docs/index.md", ["docs/job.md"]),
      flow("docs/job.md"),
      flow("lib/docs/api.md"),
      flow("lib/docs/index.md", ["lib/docs/api.md"]),
      flow("lib/docs/stray.md", [], true),
    ],
  };
  expect(outline(cat).map((r) => [r.path, r.depth, r.loose])).toEqual([
    ["docs/index.md", 0, false],
    ["docs/job.md", 1, false],
    ["lib/docs/index.md", 0, false],
    ["lib/docs/api.md", 1, false],
    ["lib/docs/stray.md", 0, true],
  ]);
  const facts = factsOf(cat);
  expect([facts.reached, facts.loose.map((f) => f.path)]).toEqual([
    4,
    ["lib/docs/stray.md"],
  ]);
});

test("a catalog with no root doc has no loose doc, as the review flags none: the tree shown first still leads, the rest follow, and nothing counts reach", () => {
  const cat: Catalog = {
    root: "docs/uploads.md",
    variants: [],
    flows: [
      flow("docs/uploads.md", ["docs/retry.md"]),
      flow("docs/retry.md"),
      flow("docs/adr.md"),
    ],
  };
  expect(outline(cat).map((r) => [r.path, r.depth, r.loose])).toEqual([
    ["docs/uploads.md", 0, false],
    ["docs/retry.md", 1, false],
    ["docs/adr.md", 0, false],
  ]);
  const facts = factsOf(cat);
  expect([facts.rooted, facts.reached, facts.loose]).toEqual([false, 0, []]);
});

test("a doc a parent and one of its children both attach sits under the parent, so the last row it draws ends its rails", () => {
  const cat: Catalog = {
    root: "docs/index.md",
    roots: ["docs/index.md"],
    variants: [],
    flows: [
      flow("docs/index.md", ["docs/a.md", "docs/b.md"]),
      flow("docs/a.md", ["docs/b.md"]),
      flow("docs/b.md"),
    ],
  };
  expect(outline(cat).map((r) => [r.path, r.depth, r.rails])).toEqual([
    ["docs/index.md", 0, ""],
    ["docs/a.md", 1, "├── "],
    ["docs/b.md", 1, "└── "],
  ]);
});

test("a workspace's reach is counted only once a repo has a root doc", () => {
  const cat: Catalog = {
    root: "docs/index.md",
    roots: ["docs/index.md"],
    variants: [],
    flows: [flow("docs/index.md", ["docs/job.md"]), flow("docs/job.md")],
  };
  const facts = factsOf(cat);
  expect([facts.rooted, facts.reached]).toEqual([true, 2]);
});
