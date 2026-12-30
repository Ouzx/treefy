import type { Review } from "@treefy/core";
import { describe, expect, test } from "vitest";

import type { Route } from "../../store";
import type { Pages } from "./pages";

// The store sets the page's theme on the document: a stand-in for the browser's
(globalThis as { document?: unknown }).document = {
  documentElement: {
    setAttribute() {},
    removeAttribute() {},
    style: { setProperty() {} },
    classList: { toggle() {} },
  },
};
(globalThis as { screen?: unknown }).screen = { width: 1440 };
const { holds, inFiles, keptAt, left, nowAt, opens, picked, placeIn, reads } =
  await import("./pages");

const hunk = (at: number) => ({
  old: at,
  oldLines: 0,
  new: at,
  newLines: 1,
  lines: [`+line ${at}`],
});
/** A made-up change: a kettle whose alarm two nodes explain, one of them with no code. */
const change = {
  target: { kind: "branch", name: "kettle" },
  repos: [],
  docs: [],
  links: [],
  flags: [],
  files: [
    { path: "src/kettle.ts", status: "modified", hunks: [hunk(2), hunk(40)] },
    { path: "tea.png", status: "added", binary: true, hunks: [] },
  ],
} as unknown as Review;
const entry = "branch:kettle";
const none: Pages = { n: 0, was: {} };
const scroll = { ".wmain": { top: 640, left: 0 } };
/** A page picked on, then left. */
const pick = (c: Pages, r: Route, place = {}) =>
  left({ ...c, n: c.n + 1, by: r.view }, r, scroll, place);

describe("a change's pages keep their places", () => {
  const step: Route = { view: "wizard", entry, step: 4, pick: "@head" };
  const node = { doc: "docs/kettle.md", node: "0.1" };

  test("the Wizard, Review and back: the same step, what's picked in it and its scroll", () => {
    const c = pick(none, step, node);
    const there = opens(c, { view: "review", entry }, change);
    expect(there.route).toEqual({ view: "review", entry, ...node });
    // Read there, scrolled, nothing picked by hand
    const back = opens(
      left(c, there.route, {}, {}),
      { view: "wizard", entry },
      change
    );
    expect(back).toEqual({ route: step, spots: scroll });
  });

  test("a node picked on Review since: the Wizard opens at it, from the step it was left at", () => {
    const c = pick(pick(none, step, node), { view: "review", entry }, node);
    expect(opens(c, { view: "wizard", entry }, change).route).toEqual({
      ...step,
      ...node,
    });
  });

  test("a page that has no such place is as it was left", () => {
    const at: Route = {
      view: "diff",
      entry,
      file: "src/kettle.ts",
      hunk: 1,
    };
    const c = pick(left(none, at, scroll, {}), { view: "review", entry }, node);
    expect(opens(c, { view: "diff", entry }, change)).toEqual({
      route: at,
      spots: scroll,
    });
  });

  test("a change picked opens Diff at it, and Files at its first line", () => {
    const place = { file: "src/kettle.ts", hunk: 1 };
    const c = pick(none, step, place);
    expect(opens(c, { view: "diff", entry }, change).route).toEqual({
      view: "diff",
      entry,
      ...place,
    });
    expect(opens(c, { view: "files", entry }, change).route).toEqual({
      view: "files",
      entry,
      file: "src/kettle.ts",
      line: 40,
      side: "head",
    });
  });

  test("Files opens a place on the side its line is on, a file renamed since by its name then, and what the change leaves alone too", () => {
    const pot = {
      path: "src/pot.ts",
      from: "src/can.ts",
      status: "renamed",
      hunks: [hunk(3)],
    };
    const review = { ...change, files: [...change.files, pot] } as Review;
    const at = { file: "src/pot.ts", hunk: 0 };
    expect(inFiles(at, review, 3)).toEqual({
      file: "src/pot.ts",
      line: 3,
      side: "head",
    });
    expect(inFiles(at, review, 3, 5)).toEqual({
      file: "src/can.ts",
      line: 5,
      side: "base",
    });
    const alone = reads("files", { file: "src/cup.ts" }, review);
    expect(alone).toEqual({ file: "src/cup.ts" });
    expect(inFiles({ file: "src/cup.ts" }, review, 9)).toEqual({
      file: "src/cup.ts",
      line: 9,
    });
    // From Files the other pages have what the change does, by either name
    expect(holds(review, "src/can.ts")).toBe(true);
    expect(holds(review, "src/cup.ts")).toBe(false);
    expect(reads("diff", { file: "src/can.ts" }, review)).toEqual(at);
    const two = {
      ...review,
      files: [{ ...pot, hunks: [hunk(3), hunk(60)] }],
    } as unknown as Review;
    const old = { view: "files", entry, file: "src/can.ts" } as const;
    expect(placeIn({ ...old, line: 60, side: "base" }, two)).toEqual({
      file: "src/pot.ts",
      hunk: 1,
    });
  });

  test("a page never opened opens as before", () => {
    const first: Route = { view: "review", entry };
    expect(opens(undefined, first, change)).toEqual({ route: first });
    expect(opens(none, first, change)).toEqual({ route: first });
  });

  test("a file read in Files is a place where the change has it: the change its line is in, else its first", () => {
    const at = { view: "files", entry, file: "src/kettle.ts" } as const;
    expect(placeIn({ ...at, line: 40 }, change)).toEqual({
      file: "src/kettle.ts",
      hunk: 1,
    });
    expect(placeIn(at, change)).toEqual({ file: "src/kettle.ts", hunk: 0 });
    expect(placeIn({ ...at, file: "tea.png" }, change).hunk).toBe(-1);
    expect(placeIn({ ...at, file: "src/cup.ts" }, change)).toEqual({});
  });

  test("a place of the change as it was is found again by its line, whatever number its change has now; and so is a page's own", () => {
    const then = {
      ...change,
      repos: [{ base: "b", head: "aaa" }],
    } as unknown as Review;
    const file = "src/kettle.ts";
    // The agent put a change before the two
    const [f, ...rest] = then.files;
    const now = {
      ...then,
      repos: [{ base: "b", head: "bbb" }],
      files: [{ ...f!, hunks: [hunk(1), hunk(4), hunk(42)] }, ...rest],
    } as unknown as Review;
    const at = keptAt({ file, hunk: 1 }, then);
    expect(at).toEqual({ file, hunk: 1, line: 40, rev: "aaa@b" });
    expect(nowAt(at, then)).toEqual({ file, hunk: 1 });
    expect(nowAt(at, now)).toEqual({ file, hunk: 2 });
    // Its file gone from the change, there's nothing of it to go to
    expect(nowAt(at, { ...now, files: [] })).toEqual({});
    const c = left(
      { n: 1, by: "review", was: {} },
      { view: "wizard", entry, step: 4 },
      scroll,
      at
    );
    expect(opens(c, { view: "wizard", entry }, now)).toEqual({
      route: { view: "wizard", entry, step: 4, file, hunk: 2 },
    });
    expect(opens(c, { view: "wizard", entry }, then).spots).toEqual(scroll);
  });

  test("of two nodes of one name, a place kept is the one under the same nodes, wherever that is now", () => {
    const at = (tree: string, head: string) =>
      ({
        ...change,
        docs: [{ path: "d.md", pairs: [], sections: [], tree }],
        repos: [{ path: "", base: "b", head }],
      }) as unknown as Review;
    const kept = keptAt(
      { doc: "d.md", node: "0.0.0" },
      at(
        "Pay\n├── by card\n│   └── a failure\n└── by cash\n    └── a failure",
        "a"
      )
    );
    const now = at(
      "Pay\n├── by goat\n│   └── a failure\n├── by card\n│   └── a failure\n└── by cash\n    └── a failure",
      "b"
    );
    expect(nowAt(kept, now)).toEqual({ doc: "d.md", node: "0.1.0" });
  });

  test("a step, a node or a card is a pick; another side isn't", () => {
    expect(picked(step, { ...step, step: 5 })).toBe(true);
    expect(picked(step, { ...step, side: "base" })).toBe(false);
  });

  test("a right-click's place on another page: the change its line is in or nearest to, or why there is none", () => {
    const file = "src/kettle.ts";
    expect(reads("review", { file, lines: [40, 40] }, change)).toEqual({
      file,
      hunk: 1,
    });
    // Between two changes, the nearer
    expect(reads("diff", { file, lines: [9, 9] }, change)).toEqual({
      file,
      hunk: 0,
    });
    expect(reads("wizard", { file: "src/cup.ts" }, change)).toMatch(
      /leaves the file alone/
    );
    const at = { doc: "docs/kettle.md", node: "Boil" };
    expect(reads("review", at, change)).toEqual(at);
    expect(reads("diff", at, change)).toMatch(/names no code/);
    expect(reads("wizard", at, change)).toMatch(/leaves the node alone/);
    expect(reads("diff", { pr: "pr:12" }, change)).toMatch(/no place/);
  });
});
