import type { Catalog, Review } from "@treefy/core";
import { expect, test } from "vitest";

import { lighting, sky } from "./stars";

const cat = {
  root: "docs/index.md",
  flows: [
    {
      attach: [{ doc: "docs/brew.md", node: "brewing" }],
      path: "docs/index.md",
      title: "tea",
      tree: "tea\n├── brewing → [[docs/brew]]\n└── telling → a chime",
    },
    {
      attach: [],
      path: "docs/brew.md",
      title: "Brewing",
      tree: "Brewing\n└── steep ← see [[docs/notify]], [[docs/notify]]",
    },
    {
      attach: [],
      path: "docs/notify.md",
      title: "Telling",
      tree: "Telling ← see [[docs/brew]]",
    },
  ],
} as unknown as Catalog;

test("each doc a star as big as its tree, a dot a node; a link beyond what it attaches drawn once for its two docs", () => {
  const { stars, cross, attach } = sky(cat, lighting());
  expect([...stars].map(([p, s]) => [p, s.dots.length])).toEqual([
    ["docs/index.md", 3],
    ["docs/brew.md", 2],
    ["docs/notify.md", 1],
  ]);
  expect(stars.get("docs/index.md")!.r).toBeGreaterThan(
    stars.get("docs/brew.md")!.r
  );
  expect(attach.get("docs/index.md")).toEqual(["docs/brew.md"]);
  expect(cross).toEqual([{ from: "docs/brew.md", to: "docs/notify.md" }]);
});

test("a change lights the docs it changed, and each node's dot by its part in it", () => {
  const lit = lighting({
    docs: [
      {
        path: "docs/brew.md",
        status: "modified",
        tree: "```diff\n Brewing\n-├── pour\n+└── steep\n```",
      },
      { path: "docs/index.md", status: "unchanged", tree: "tea" },
    ],
  } as unknown as Review);
  expect([...lit.changed]).toEqual(["docs/brew.md"]);
  expect(sky(cat, lit).stars.get("docs/brew.md")!.dots).toEqual([
    undefined,
    "del",
    "add",
  ]);
});
