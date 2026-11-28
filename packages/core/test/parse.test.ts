import { describe, expect, test } from "vitest";

import { lines, parse, textOf, tidy } from "../src";
import { slow } from "./fixture";
import { shapes, t } from "./shape";

test("lines: each source line with its kind, mark, rails and spans, for text views", () => {
  const src = t(
    "```diff",
    " Legend: ① a",
    " Root",
    " │",
    "-├── 1. old ... x",
    "+├──  new",
    " │     note",
    "",
    "```"
  );
  expect(
    lines(src).map((l) => [l.kind, l.diff ?? "", l.rails, textOf(l.spans)])
  ).toEqual([
    ["fence", "", "", "```diff"],
    ["legend", "", "", "Legend: ① a"],
    ["root", "", "", "Root"],
    ["gap", "", "│", ""],
    ["node", "-", "├── ", "1. old ... x"],
    ["node", "+", "├──  ", "new"],
    ["note", "", "│     ", "note"],
    ["gap", "", "", ""],
    ["fence", "", "", "```"],
  ]);
  expect(lines(src)[4]!.spans.map((s) => s.kind)).toEqual([
    "step",
    "text",
    "label",
    "leader",
    "text",
  ]);
});

describe("a branch after only │ and spaces is a node", () => {
  test("its parent is the nearest open node whose branch sits further left", () => {
    const tree = parse(
      t("Root", "├── a", "│   ├── a1", "│   │   └── a11", "│   └── a2", "└── b")
    );
    expect(shapes(tree)).toEqual([
      {
        text: "Root",
        children: [
          {
            text: "a",
            children: [
              { text: "a1", children: [{ text: "a11" }] },
              { text: "a2" },
            ],
          },
          { text: "b" },
        ],
      },
    ]);
  });

  test("uneven indents still hang each branch on the nearest open node to its left", () => {
    const tree = parse(
      t("Root", "├── a", "│   ├── a1", "│   │     └── x", "│  └── a2")
    );
    expect(shapes(tree)).toEqual([
      {
        text: "Root",
        children: [
          {
            text: "a",
            children: [
              { text: "a1", children: [{ text: "x" }] },
              { text: "a2" },
            ],
          },
        ],
      },
    ]);
  });

  test("branches before any root line hang on a bare root with no text", () => {
    expect(shapes(parse(t("├── a", "└── b")))).toEqual([
      { text: "", children: [{ text: "a" }, { text: "b" }] },
    ]);
  });

  test("the text starts after the branch, with or without a space", () => {
    expect(shapes(parse(t("├──a", "└──   b")))).toEqual([
      { text: "", children: [{ text: "a" }, { text: "b" }] },
    ]);
  });
});

describe("a line with no branch, indented, is a note", () => {
  test("it joins the deepest open node whose text starts at or left of it", () => {
    const tree = parse(
      t(
        "Root",
        "├── a",
        "│     note of a",
        "│   └── a1",
        "│         note of a1",
        "│     late note of a",
        "└── b",
        "      note of b"
      )
    );
    expect(shapes(tree)).toEqual([
      {
        text: "Root",
        children: [
          {
            text: "a",
            notes: ["note of a", "late note of a"],
            children: [{ text: "a1", notes: ["note of a1"] }],
          },
          { text: "b", notes: ["note of b"] },
        ],
      },
    ]);
  });

  test("a note left of every node text joins the root", () => {
    expect(
      shapes(parse(t("Root", "│     about the root", "├── a", "   left of a")))
    ).toEqual([
      {
        text: "Root",
        notes: ["about the root", "left of a"],
        children: [{ text: "a" }],
      },
    ]);
  });
});

describe("a blank line, or one with only │, is a gap before the next sibling", () => {
  test("gaps at every depth; a trailing gap is dropped", () => {
    const tree = parse(
      t(
        "Root",
        "│",
        "├── a",
        "│   ├── a1",
        "│   │",
        "│   └── a2",
        "",
        "└── b",
        ""
      )
    );
    expect(shapes(tree)).toEqual([
      {
        text: "Root",
        children: [
          {
            text: "a",
            gap: true,
            children: [{ text: "a1" }, { text: "a2", gap: true }],
          },
          { text: "b", gap: true },
        ],
      },
    ]);
  });

  test("a gap only counts when a node comes next", () => {
    expect(shapes(parse(t("├── a", "│", "│     note", "└── b")))).toEqual([
      { text: "", children: [{ text: "a", notes: ["note"] }, { text: "b" }] },
    ]);
  });
});

test("a line at the left edge starts a new tree", () => {
  const tree = parse(t("First", "└── a", "", "Second", "└── b", "Third"));
  expect(shapes(tree)).toEqual([
    { text: "First", children: [{ text: "a" }] },
    { text: "Second", children: [{ text: "b" }] },
    { text: "Third" },
  ]);
});

describe("Legend: at the left edge names the markers", () => {
  test("entries split at each marker, separators dropped", () => {
    const tree = parse(
      t("Legend: ① first fix · ② second fix; ③ third,", "Root", "└── ① a")
    );
    expect(tree.legend).toEqual({
      "①": "first fix",
      "②": "second fix",
      "③": "third",
    });
    expect(shapes(tree)).toEqual([
      { text: "Root", children: [{ text: "① a" }] },
    ]);
  });

  test("a Legend: line with no marker after it is an ordinary root", () => {
    const tree = parse("Legend: how to read this");
    expect(tree.legend).toEqual({});
    expect(shapes(tree)).toEqual([{ text: "Legend: how to read this" }]);
  });
});

test("tabs read as 4 spaces; fence lines, CRLF, no-break spaces and trailing spaces are ignored", () => {
  const tree = parse(
    "```text\r\nRoot  \r\n├── a\r\n\t└── a1\r\n│     └── a11\r\n```\r\n"
  );
  expect(shapes(tree)).toEqual([
    {
      text: "Root",
      children: [
        { text: "a", children: [{ text: "a1", children: [{ text: "a11" }] }] },
      ],
    },
  ]);
});

describe("review fixes", () => {
  test("a note left of a node's text, even with extra spaces after the branch, joins the parent", () => {
    expect(shapes(parse(t("Root", "├──    b", "│    note")))).toEqual([
      { text: "Root", notes: ["note"], children: [{ text: "b" }] },
    ]);
  });

  test("legend names keep every word: markers inside a name, arrows, and a marker named twice", () => {
    expect(parse("Legend: ① shipped (see ②) · ② in review").legend).toEqual({
      "①": "shipped (see ②)",
      "②": "in review",
    });
    expect(parse("Legend: ① fast → slow · ② x").legend).toEqual({
      "①": "fast → slow",
      "②": "x",
    });
    expect(parse("Legend: ① shipped · ① in review").legend).toEqual({
      "①": "shipped · in review",
    });
  });

  test("a fence is ``` after at most 3 spaces, as in CommonMark", () => {
    expect(
      shapes(parse(t("Root", "└── run it", "      ```sh``` is inline code")))
    ).toEqual([
      {
        text: "Root",
        children: [{ text: "run it", notes: ["```sh``` is inline code"] }],
      },
    ]);
  });

  test("huge or deeply nested input neither throws nor hangs", () => {
    const started = performance.now();
    expect(() =>
      tidy(parse(`└── ${"(".repeat(30_000)}${")".repeat(30_000)}`))
    ).not.toThrow();
    expect(() => parse(`└── ${"(".repeat(100_000)}`)).not.toThrow();
    expect(() => parse(`└── a${" ".repeat(30_000)}b ...`)).not.toThrow();
    expect(() => tidy(parse("├── x\n".repeat(130_000)))).not.toThrow();
    expect(performance.now() - started).toBeLessThan(3000 * slow);
  });
});
