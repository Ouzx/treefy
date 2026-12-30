import type { Link, Review } from "@treefy/core";
import { describe, expect, test } from "vitest";

import { whyOf } from "./why";

const tree = [
  "```diff",
  " Tea",
  " ├── boil → src/tea.ts",
  "+├── steep → src/tea.ts#steep",
  "-└── squeeze the bag → src/tea.ts#squeeze",
  "```",
  "",
].join("\n");
const link = (node: string, more: Partial<Link> = {}): Link => ({
  file: "src/tea.ts",
  hunk: 0,
  doc: "docs/tea.md",
  node,
  ref: "src/tea.ts",
  by: "path",
  ...more,
});
const steep = link("0.1", {
  by: "symbol",
  lines: { side: "+", first: 10, last: 20 },
});
const squeeze = link("0.2", {
  by: "symbol",
  lines: { side: "-", first: 30, last: 40 },
});
const review = (...links: Link[]) =>
  ({
    docs: [
      {
        path: "docs/tea.md",
        title: "Tea",
        status: "changed",
        tree,
        sections: [],
        attach: [],
        pairs: [],
        moved: [],
      },
    ],
    files: [],
    links,
  }) as unknown as Review;
const at = { file: "src/tea.ts", hunk: 0 };
const node = (r: Review, line?: number, gone?: boolean) =>
  whyOf(r, "branch:wt/tea", at, line, gone)?.node;

describe("the node that explains a line", () => {
  const all = review(link("0.0"), steep, squeeze);

  test("the one whose symbol holds the line, before the whole file's", () => {
    expect(node(all, 12)).toBe("steep");
    expect(node(all, 25)).toBe("boil");
    expect(node(all)).toBe("boil");
  });

  test("a line the change took away goes by where it stood, its node read as it was", () => {
    expect(node(all, 12, true)).toBe("boil");
    expect(whyOf(all, "branch:wt/tea", at, 33, true)).toEqual({
      doc: "docs/tea.md",
      node: "squeeze the bag",
      at: { entry: "branch:wt/tea", side: "base" },
    });
  });

  test("of two that hold it, the one that names less", () => {
    const wide = link("0.0", {
      by: "symbol",
      lines: { side: "+", first: 1, last: 90 },
    });
    expect(node(review(wide, steep), 12)).toBe("steep");
  });

  test("none where no node explains the change, or another change of the file", () => {
    expect(whyOf(review(), "x", at, 12)).toBeUndefined();
    expect(whyOf(all, "x", { ...at, hunk: 1 }, 12)).toBeUndefined();
  });

  test("a name that comes twice in the doc is told by the node over it, as the peek finds it", () => {
    const twice = review(link("0.1.0"));
    twice.docs[0]!.tree = [
      "```diff",
      " Pay",
      " ├── by card",
      " │   └── a failure",
      " └── by cash",
      "     └── a failure → src/tea.ts",
      "```",
      "",
    ].join("\n");
    expect(node(twice)).toBe("by cash › a failure");
  });
});
