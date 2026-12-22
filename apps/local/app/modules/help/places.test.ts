import { expect, test } from "vitest";

import { PLACES, placeOf } from "./places";

test("the legend's places: everywhere's first, then each page's, in the views' order", () => {
  expect(PLACES.map((p) => p.label)).toEqual([
    "Everywhere",
    "Queue",
    "Review",
    "Wizard",
    "PRs",
    "Files",
    "Docs",
    "Overview",
  ]);
});

test("each page opens the legend at its own place; a page with none, a drawn tree's, at everywhere's", () => {
  for (const v of [
    "queue",
    "review",
    "wizard",
    "prs",
    "files",
    "docs",
    "overview",
  ]) {
    expect(placeOf(v)).toBe(v);
  }
  expect(placeOf("draw")).toBe("all");
  // Diff's cards are Review's, and so are their marks and colors
  expect(placeOf("diff")).toBe("review");
  // Review+ walks the Wizard's steps
  expect(placeOf("plus")).toBe("wizard");
  expect(placeOf("all")).toBe("all");
});
