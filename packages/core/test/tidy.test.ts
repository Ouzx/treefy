import { readdirSync, readFileSync } from "node:fs";

import { describe, expect, test } from "vitest";

import { parse, tidy } from "../src";
import type { Tree } from "../src";
import { t } from "./shape";

const samples = `${import.meta.dirname}/samples`;

/** The tree with each leader's dots left out: re-padding them is all Tidy may change in a line. */
const words = (tree: Tree) =>
  JSON.parse(
    JSON.stringify(tree, (_, v) =>
      v?.kind === "leader" ? { kind: "leader" } : v
    )
  );

test("Tidy writes the canonical form", () => {
  const messy = t(
    "```text",
    "Legend: ① first, ② later",
    "Root",
    "   about the root",
    "│",
    "├──  1. fast ... DONE",
    "│        a note of fast",
    "│   └── child",
    "└── 2. a_longer_label ...... log line only",
    "\t└── grandchild",
    "          its note",
    "```",
    "",
    "",
    "Second",
    "└──"
  );
  expect(tidy(parse(messy))).toBe(
    t(
      "Legend: ① first · ② later",
      "Root",
      "│     about the root",
      "│",
      "├── 1. fast ............. DONE",
      "│     a note of fast",
      "│   └── child",
      "└── 2. a_longer_label ... log line only",
      "    └── grandchild",
      "          its note",
      "",
      "Second",
      "└──",
      ""
    )
  );
});

test("two legend lines read as one, a marker both name keeping both names", () => {
  const two = t(
    "Legend: ① shipped · ② in review",
    "Legend: ① paused · ③ late",
    "Root",
    "└── ① a",
    ""
  );
  const one = t(
    "Legend: ① shipped · paused · ② in review · ③ late",
    "Root",
    "└── ① a",
    ""
  );
  expect(tidy(parse(two))).toBe(one);
  expect(tidy(parse(one))).toBe(one);
  // Named with no words, it has none to add
  expect(tidy(parse(t("Legend: ① ① a", "Legend: ①", "Root")))).toBe(
    t("Legend: ① a", "Root", "")
  );
  // In a diff tree, a name removed gives way to the one that took its place
  expect(
    parse(
      t("```diff", "-Legend: ① shipped", "+Legend: ① paused", " Root", "```")
    ).legend
  ).toEqual({ "①": "paused" });
});

test("a bare root writes no line of its own", () => {
  expect(tidy(parse(t("   a note", "├── a", "└── b")))).toBe(
    t("│     a note", "├── a", "└── b", "")
  );
});

describe("gate: parse → Tidy → parse is stable on every sample tree", () => {
  for (const file of readdirSync(samples).filter((f) => f.endsWith(".txt"))) {
    test(file, () => {
      const first = parse(readFileSync(`${samples}/${file}`, "utf-8"));
      const tidied = tidy(first);
      expect(words(parse(tidied))).toEqual(words(first));
      expect(tidy(parse(tidied))).toBe(tidied);
    });
  }
});
