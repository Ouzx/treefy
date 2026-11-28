import { readFileSync } from "node:fs";

import { describe, expect, test } from "vitest";

import { diff, isTree, parse, tidy } from "../src";
import type { Node, Tree } from "../src";
import { shapes, t } from "./shape";

const sample = (name: string) =>
  readFileSync(`${import.meta.dirname}/samples/${name}`, "utf-8");
const words = (tree: Tree) =>
  JSON.parse(
    JSON.stringify(tree, (_, v) =>
      v?.kind === "leader" ? { kind: "leader" } : v
    )
  );

/** The tree after the change: removed lines dropped, marks cleared. */
const after = (tree: Tree): Tree => {
  const keep = (n: Node): Node => ({
    spans: n.spans,
    notes: n.notes
      .filter((x) => x.diff !== "-")
      .map((x) => ({ spans: x.spans })),
    children: n.children.filter((c) => c.diff !== "-").map(keep),
    ...(n.gap && n.gap.diff !== "-" ? { gap: {} } : {}),
  });
  return {
    legend: tree.legend,
    roots: tree.roots.filter((r) => r.diff !== "-").map(keep),
  };
};

/** One version's lines of a diff tree, marks stripped. */
const version = (text: string, drop: "+" | "-") =>
  text
    .trimEnd()
    .split("\n")
    .filter((l) => !l.startsWith("```") && !l.startsWith(drop))
    .map((l) => l.slice(1))
    .join("\n");

describe("in a diff fence, +, - or a space marks each line", () => {
  test("nodes, notes and gaps carry their marks", () => {
    const tree = parse(
      t(
        "```diff",
        " Root",
        " ├── a",
        "-│     old note",
        "+│     new note",
        "-├── b",
        "+│",
        "+└── c",
        "```"
      )
    );
    expect(shapes(tree)).toEqual([
      {
        text: "Root",
        children: [
          { text: "a", notes: ["-old note", "+new note"] },
          { text: "b", diff: "-" },
          { text: "c", diff: "+", gap: "+" },
        ],
      },
    ]);
  });

  test("outside a diff fence, + and - are just text", () => {
    expect(shapes(parse(t("```text", "-Root", "```")))).toEqual([
      { text: "-Root" },
    ]);
  });

  test("lines that stay hang on the tree after the change", () => {
    expect(
      shapes(
        parse(
          t(
            "```diff",
            " Root",
            "-├── P",
            "+├── Q",
            " │   └── c",
            " ├── A",
            "-└── B",
            "     └── d",
            "```"
          )
        )
      )
    ).toEqual([
      {
        text: "Root",
        children: [
          { text: "P", diff: "-" },
          { text: "Q", diff: "+", children: [{ text: "c" }] },
          { text: "A", children: [{ text: "d" }] },
          { text: "B", diff: "-" },
        ],
      },
    ]);
  });

  test("a gap that stays goes with the line that stays or is added", () => {
    expect(
      shapes(parse(t("```diff", " ├── a", " │", "-└── b", "+└── c", "```")))
    ).toEqual([
      {
        text: "",
        children: [
          { text: "a" },
          { text: "b", diff: "-" },
          { text: "c", diff: "+", gap: true },
        ],
      },
    ]);
  });
});

test("trees are found by their box characters, diff marks included", () => {
  expect(isTree(t("Root", "├── a"))).toBe(true);
  expect(isTree(t(" Root", "+│   └── a"))).toBe(true);
  expect(isTree(t("a ├── b", "plain text"))).toBe(false);
});

describe("Diff turns two versions of a tree into one diff tree", () => {
  test("the design doc's PR example", () => {
    const before = t(
      "Upload job outcome",
      "├── 1. success → mark files copied",
      "│   ├── real copy ...... VERIFIED",
      "│   └── spare / empty ...... no action",
      "└── 2. failed → alert"
    );
    const now = t(
      "Upload job outcome",
      "├── 1. success → mark files copied",
      "│   ├── real copy ...... VERIFIED",
      "│   └── spare / empty ...... log line only",
      "└── 2. failed → alert",
      "    └── nothing sent → slots handed back"
    );
    expect(diff(parse(before), parse(now))).toBe(
      t(
        "```diff",
        " Upload job outcome",
        " ├── 1. success → mark files copied",
        " │   ├── real copy ....... VERIFIED",
        "-│   └── spare / empty ... no action",
        "+│   └── spare / empty ... log line only",
        " └── 2. failed → alert",
        "+    └── nothing sent → slots handed back",
        "```",
        ""
      )
    );
  });

  test("gate: it marks exactly the lines that changed between two versions of the flow", () => {
    expect(
      diff(parse(sample("flow.before.txt")), parse(sample("flow.txt")))
    ).toBe(sample("flow.diff.md"));
  });

  test("the unmarked and + lines are the tidied tree after; parsing either version gives that version back", () => {
    const before = parse(sample("flow.before.txt"));
    const now = parse(sample("flow.txt"));
    const out = diff(before, now);
    expect(`${version(out, "-")}\n`).toBe(tidy(now));
    expect(words(parse(version(out, "+")))).toEqual(words(before));
    expect(words(after(parse(out)))).toEqual(words(now));
  });

  test("no change, no marks", () => {
    const tree = parse(sample("syntax.txt"));
    expect(diff(tree, tree)).toBe(
      `\`\`\`diff\n${tidy(tree).replaceAll(/^/gm, " ").replaceAll(/^ $/gm, "").trimEnd()}\n\`\`\`\n`
    );
  });
});

describe("review fixes", () => {
  test("a tree with no root line stays one tree when its first line changes", () => {
    expect(
      shapes(parse(diff(parse(t("├── x", "└── a")), parse("└── a"))))
    ).toEqual([
      { text: "", children: [{ text: "x", diff: "-" }, { text: "a" }] },
    ]);
    expect(
      shapes(parse(t("```diff", "+├── new", " ├── a", " └── b", "```")))
    ).toEqual([
      {
        text: "",
        children: [{ text: "new", diff: "+" }, { text: "a" }, { text: "b" }],
      },
    ]);
  });

  test("a root line added above a tree with none leaves exactly the tree after", () => {
    const tree = parse(t("```diff", "+Root", " ├── a", " └── b", "```"));
    expect(shapes(after(tree))).toEqual([
      { text: "Root", children: [{ text: "a" }, { text: "b" }] },
    ]);
  });
});

test("a fence holding other fences, or git diff output, is code, not a tree", () => {
  const example = ["# Flow", "", "```text", "Root", "└── a", "```"];
  expect(isTree(t("````markdown", ...example, "````", ""))).toBe(false);
  expect(isTree(t(...example))).toBe(false);
  const gitDiff = [
    "diff --git a/README.md b/README.md",
    "--- a/README.md",
    "+++ b/README.md",
    "@@ -1,2 +1,3 @@",
    " Root",
    "+└── a",
  ];
  expect(isTree(t("```diff", ...gitDiff, "```"))).toBe(false);
  expect(isTree(t("```diff", " Root", "+└── a", "```", ""))).toBe(true);
  expect(isTree(t("```text", "Root", "└── a", "```"))).toBe(true);
});

test("an untagged fence holding a tree is a tree", () => {
  expect(isTree(t("```", "├── a", "```"))).toBe(true);
});
