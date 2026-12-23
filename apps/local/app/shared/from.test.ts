import { describe, expect, test } from "vitest";

import type { Route } from "../store";
import type { Anchor } from "../types";
import { fromRoute, placeRoute, routeOf } from "./from";

// A made-up flow: the root, then Hold under it, then Pour
const TREE = [
  "Steep: the timer's run",
  "├── Hold → src/kettle/hold.ts",
  "└── Pour → src/pour.ts",
].join("\n");
const ENTRY = "branch:wt/steep-alarm";
const review = {
  docs: [{ path: "docs/brew.md", tree: TREE }],
  files: [
    {
      path: "src/kettle/hold.ts",
      hunks: [{}],
    },
    { path: "src/pour.ts", hunks: [] },
  ],
} as never;
const flows = [{ path: "docs/brew.md", tree: TREE }];

describe("a note's place in the app, from the route it was written on", () => {
  test("Review: the view, the change and mode, the node and the change picked, and the part in words", () => {
    const r: Route = {
      view: "review",
      entry: ENTRY,
      mode: "split",
      doc: "docs/brew.md",
      node: "0.0",
      file: "src/kettle/hold.ts",
      hunk: 0,
      commits: "a1..b2",
    };
    expect(
      fromRoute(
        r,
        { review },
        {
          file: "src/kettle/hold.ts",
          lines: [37, 48],
        }
      )
    ).toEqual({ ...r, label: "Review › Hold › hold.ts 37–48" });
    // The node itself as the place: said once
    expect(
      fromRoute(r, { review }, { doc: "docs/brew.md", node: "Hold" })?.label
    ).toBe("Review › Hold");
    // No place: the change picked
    expect(fromRoute(r, { review })?.label).toBe("Review › Hold › hold.ts");
    // A doc with no node picked, by its name; the flags by their mode
    expect(
      fromRoute({ view: "review", entry: ENTRY, doc: "docs/brew.md" }, {})
        ?.label
    ).toBe("Review › brew");
    expect(
      fromRoute({ view: "review", entry: ENTRY, mode: "flags" }, {})?.label
    ).toBe("Review › Flags");
    expect(
      fromRoute({ view: "review", entry: ENTRY, mode: "pr" }, {})?.label
    ).toBe("Review › PR");
    // A node the tree doesn't hold, as after an edit: kept as the route has it, left out of the words
    expect(
      fromRoute(
        { view: "review", entry: ENTRY, doc: "docs/brew.md", node: "0.9" },
        { review }
      )
    ).toEqual({
      view: "review",
      entry: ENTRY,
      doc: "docs/brew.md",
      node: "0.9",
      label: "Review › brew",
    });
  });

  test("a PR's description or a review message: which, and a node of a tree in it; one kept with no place of its own goes to the PR view", () => {
    const r: Route = { view: "diff", entry: ENTRY };
    const said = (at: Anchor) => fromRoute(r, {}, at)?.label;
    expect(said({ pr: "pr:7", text: "description" })).toBe(
      "Diff › #7 description"
    );
    expect(said({ pr: "pr:7", text: "description", node: "Hold: it" })).toBe(
      "Diff › #7 description › Hold"
    );
    expect(said({ pr: ENTRY, text: "message" })).toBe("Diff › review message");
    expect(placeRoute({ pr: "pr:7", text: "description" }, ENTRY)).toEqual({
      view: "review",
      mode: "pr",
      entry: ENTRY,
    });
  });

  test("the Wizard: its step, counted from 1", () => {
    expect(fromRoute({ view: "wizard", entry: ENTRY, step: 2 })).toEqual({
      view: "wizard",
      entry: ENTRY,
      step: 2,
      label: "Wizard › step 3",
    });
    expect(fromRoute({ view: "wizard", entry: ENTRY })?.label).toBe(
      "Wizard › step 1"
    );
    expect(
      fromRoute(
        { view: "wizard", entry: ENTRY, step: 2 },
        {},
        {
          file: "src/pour.ts",
          lines: [4, 4],
        }
      )?.label
    ).toBe("Wizard › step 3 › pour.ts 4");
  });

  test("Files: the file, its side and lines; its search left out", () => {
    const r: Route = {
      view: "files",
      entry: ENTRY,
      file: "src/pour.ts",
      side: "head",
      line: 4,
      to: 9,
    };
    expect(fromRoute({ ...r, find: "steep" })).toEqual({
      ...r,
      label: "Files › pour.ts 4–9",
    });
    expect(
      fromRoute(r, {}, { file: "src/pour.ts", lines: [12, 14] })?.label
    ).toBe("Files › pour.ts 12–14");
    expect(
      fromRoute({ view: "files", file: "src/pour.ts", symbol: "pour" })?.label
    ).toBe("Files › pour.ts #pour");
  });

  test("Docs, the PRs and the overview", () => {
    expect(
      fromRoute({ view: "docs", doc: "docs/brew.md", node: "0.1" }, { flows })
    ).toEqual({
      view: "docs",
      doc: "docs/brew.md",
      node: "0.1",
      label: "Docs › brew › Pour",
    });
    // A node's name as far as its colon, and a long one cut short
    expect(
      fromRoute({ view: "docs", doc: "docs/brew.md", node: "0" }, { flows })
        ?.label
    ).toBe("Docs › brew › Steep");
    expect(
      fromRoute(
        { view: "review", entry: ENTRY },
        {},
        {
          doc: "docs/brew.md",
          node: "Every cup brewed at the right heat for the leaves in the pot",
        }
      )?.label
    ).toBe("Review › Every cup brewed at the right heat for…");
    expect(fromRoute({ view: "prs", pr: "pr:12" })?.label).toBe("PRs › #12");
    expect(fromRoute({ view: "prs", pr: "branch:wt/x" })?.label).toBe(
      "PRs › branch wt/x"
    );
    expect(fromRoute({ view: "overview" })).toEqual({
      view: "overview",
      label: "Overview",
    });
    expect(fromRoute({ view: "overview" }, {}, { pr: "pr:7" })?.label).toBe(
      "Overview › #7"
    );
  });

  test("Diff: the change and the card picked, and its file in words", () => {
    expect(
      fromRoute({ view: "diff", entry: ENTRY, file: "src/pour.ts", hunk: 0 })
    ).toEqual({
      view: "diff",
      entry: ENTRY,
      file: "src/pour.ts",
      hunk: 0,
      label: "Diff › pour.ts",
    });
    expect(fromRoute({ view: "diff", entry: ENTRY })?.label).toBe("Diff");
  });

  test("a tour on screen: the tour and its step, whatever its route", () => {
    expect(
      fromRoute({ view: "overview" }, { tour: { name: "The app", step: 3 } })
    ).toEqual({
      view: "tour",
      tour: "The app",
      step: 3,
      label: "Tour › The app › step 4",
    });
  });

  test("a drawn tree's page has no place to go back to", () => {
    expect(fromRoute({ view: "draw", id: "page-1" })).toBeUndefined();
  });
});

describe("the route a note's place goes back to", () => {
  test("the route it was written on, exactly: every view, nothing added", () => {
    const routes: Route[] = [
      {
        view: "review",
        entry: ENTRY,
        mode: "split",
        doc: "docs/brew.md",
        node: "0.0",
        file: "src/kettle/hold.ts",
        hunk: 0,
        commits: "a1..b2",
      },
      { view: "review", entry: ENTRY, mode: "flags" },
      { view: "wizard", entry: ENTRY, step: 2 },
      {
        view: "files",
        entry: ENTRY,
        file: "src/pour.ts",
        side: "head",
        line: 4,
        to: 9,
      },
      { view: "files", file: "src/pour.ts", symbol: "pour" },
      { view: "docs", doc: "docs/brew.md", node: "0.1" },
      { view: "prs", pr: "pr:12" },
      { view: "overview" },
      { view: "diff", entry: ENTRY, file: "src/pour.ts", hunk: 0 },
    ];
    for (const r of routes) {
      expect(routeOf(fromRoute(r, { review, flows })!)).toEqual(r);
    }
  });

  test("a tour's step: the tour by its name, and the step", () => {
    expect(
      routeOf({
        view: "tour",
        tour: "The keys",
        step: 2,
        label: "Tour › The keys › step 3",
      })
    ).toEqual({ tour: "The keys", step: 2 });
  });
});

describe("a note from before it kept its place: where it points, on its change", () => {
  test("lines open in Files on the change's head side, never the working tree, which may not have the file", () => {
    expect(
      placeRoute({ file: "src/kettle/hold.ts", lines: [37, 48] }, ENTRY)
    ).toEqual({
      view: "files",
      entry: ENTRY,
      side: "head",
      file: "src/kettle/hold.ts",
      line: 37,
      to: 48,
    });
    expect(placeRoute({ file: "src/pour.ts", symbol: "pour" }, ENTRY)).toEqual({
      view: "files",
      entry: ENTRY,
      side: "head",
      file: "src/pour.ts",
      symbol: "pour",
    });
    // Written on no change: on disk
    expect(
      placeRoute({ file: "src/pour.ts", lines: [4, 9] }, undefined)
    ).toEqual({ view: "files", file: "src/pour.ts", line: 4, to: 9 });
  });

  test("a node in its review, a file's changes there, a PR in the PRs", () => {
    expect(
      placeRoute({ doc: "docs/brew.md", node: "Pour" }, ENTRY, { review })
    ).toEqual({
      view: "review",
      mode: "split",
      entry: ENTRY,
      doc: "docs/brew.md",
      node: "0.1",
    });
    expect(
      placeRoute({ file: "src/kettle/hold.ts" }, ENTRY, {
        review,
      })
    ).toEqual({
      view: "review",
      mode: "split",
      entry: ENTRY,
      file: "src/kettle/hold.ts",
      hunk: 0,
    });
    expect(placeRoute({ file: "README.md" }, ENTRY, { review })).toEqual({
      view: "files",
      entry: ENTRY,
      side: "head",
      file: "README.md",
    });
    expect(placeRoute({ pr: "pr:7" }, ENTRY)).toEqual({
      view: "prs",
      pr: "pr:7",
    });
  });
});
