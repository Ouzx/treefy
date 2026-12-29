import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { Review } from "@treefy/core";
import { describe, expect, test } from "vitest";

import { docView } from "../../shared/derive";
import { units } from "../../shared/marks";

// The store, which the cards read the settings from, sets the page's theme on the document: a stand-in for the browser's
(globalThis as { document?: unknown }).document = {
  documentElement: {
    setAttribute() {},
    removeAttribute() {},
    style: { setProperty() {} },
    classList: { toggle() {} },
  },
};
(globalThis as { screen?: unknown }).screen = { width: 1440 };
const { cardsOf, changesFor } = await import("../review/cards");
const { diffItems, itemAt, keysOf } = await import("./items");

/** A hunk of one added line. */
const hunk = (at: number) => ({
  old: at,
  oldLines: 0,
  new: at,
  newLines: 1,
  lines: [`+line ${at}`],
});
/** A made-up change, its files as git lists them: by path. */
const change = {
  target: { kind: "branch", name: "wt/x" },
  repos: [],
  docs: [],
  links: [],
  flags: [],
  files: [
    { path: "README.md", status: "modified", hunks: [hunk(3)] },
    { path: "img.png", status: "added", binary: true, hunks: [] },
    { path: "src/a.ts", status: "modified", hunks: [hunk(2), hunk(40)] },
    { path: "src/meta/x.json", status: "added", hunks: [hunk(1)] },
    { path: "src/z.ts", status: "modified", hunks: [hunk(9)] },
  ],
} as unknown as Review;

describe("Diff's cards: the change file by file, as GitHub's Files changed", () => {
  test("every change, its files as a file tree lists them, folders first, each file's changes in order", () => {
    expect(diffItems(change).map((x) => [x.f.path, x.i])).toEqual([
      ["src/meta/x.json", 0],
      ["src/a.ts", 0],
      ["src/a.ts", 1],
      ["src/z.ts", 0],
      ["img.png", -1],
      ["README.md", 0],
    ]);
  });

  test("a place: the change it names, its file's first, or its node's, or the first under a node with no code", () => {
    const at = (p: Parameters<typeof itemAt>[0], v: unknown[] = []) => {
      const it = itemAt(p, change, v as Parameters<typeof itemAt>[2]);
      return it && [it.f.path, it.i];
    };
    expect(at({ file: "src/a.ts", hunk: 1 })).toEqual(["src/a.ts", 1]);
    expect(at({ file: "src/a.ts" })).toEqual(["src/a.ts", 0]);
    expect(at({ file: "gone.ts" })).toBeUndefined();
    const v = {
      doc: { path: "docs/a.md" },
      links: new Map([["0.1.2", [{ file: "src/a.ts", hunk: 1 }]]]),
    };
    expect(at({ doc: "docs/a.md", node: "0.1" }, [v])).toEqual(["src/a.ts", 1]);
    expect(at({ doc: "docs/a.md", node: "0.2" }, [v])).toBeUndefined();
  });

  test("one card a file, a file with no lines too", () => {
    expect(cardsOf(diffItems(change)).map(({ its }) => its.length)).toEqual([
      1, 2, 1, 1, 1,
    ]);
  });
});

describe("a card's check marks what Review's does, so reviewing in either counts in both", () => {
  // The sample the app's tour runs on: a real review, its tree doc's nodes explaining its code
  const sample = JSON.parse(
    readFileSync(join(import.meta.dirname, "../../sample.json"), "utf-8")
  ) as { projects: Record<string, { reviews: Record<string, Review> }> };
  const r = sample.projects["tea-timer"]!.reviews["branch:wt/steep-alarm"]!;
  const u = units(
    r,
    r.docs.map((d) => docView(r, d))
  );

  test("each file's marks: the ones Review's progress counts for it, and the ones its file's changes there mark", () => {
    const cards = cardsOf(diffItems(r));
    expect(cards).toHaveLength(r.files.length);
    for (const { its } of cards) {
      const path = its[0]!.f.path;
      expect(keysOf(its, u)).toEqual(u.files.get(path));
      expect(keysOf(its, u)).toEqual(keysOf(changesFor("file", r, path), u));
    }
  });

  test("the tree docs the change edits are its flows, Review's: no card holds them", () => {
    const paths = new Set(diffItems(r).map((x) => x.f.path));
    expect(r.docs.some((d) => d.status !== "unchanged")).toBe(true);
    for (const d of r.docs) {
      expect(paths.has(d.path)).toBe(false);
    }
  });
});
