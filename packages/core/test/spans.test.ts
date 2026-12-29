import { describe, expect, test } from "vitest";

import { parse, textOf } from "../src";
import { spans } from "../src/spans";
import { cost } from "./fixture";

const text = (s: string) => ({ kind: "text", text: s });
const arrow = (s: string) => ({ kind: "arrow", text: s });

describe("inline marks", () => {
  test("code: a word in backticks, and nothing marks inside it", () => {
    expect(spans("run `bun test` now")).toEqual([
      text("run "),
      { kind: "code", text: "bun test" },
      text(" now"),
    ]);
    expect(spans('`a → b ← c (d) "e" ① #12 1234 x │ y`')).toEqual([
      { kind: "code", text: 'a → b ← c (d) "e" ① #12 1234 x │ y' },
    ]);
  });

  test("outcome: each part after an arrow", () => {
    expect(spans("condition → outcome → next")).toEqual([
      text("condition"),
      arrow(" → "),
      { kind: "outcome", spans: [text("outcome")] },
      arrow(" → "),
      { kind: "outcome", spans: [text("next")] },
    ]);
    expect(spans("→ landed")).toEqual([
      arrow("→ "),
      { kind: "outcome", spans: [text("landed")] },
    ]);
  });

  test("cross-link: the rest of the line after ←", () => {
    expect(spans("a → b ← see the retry branch")).toEqual([
      text("a"),
      arrow(" → "),
      { kind: "outcome", spans: [text("b")] },
      { kind: "xref", spans: [arrow(" ← "), text("see the retry branch")] },
    ]);
  });

  test("leader: label, dots, description, on node lines only", () => {
    expect(spans("fast_path ...... real tracking → done", true)).toEqual([
      { kind: "label", spans: [text("fast_path")] },
      { kind: "leader", text: " ...... " },
      text("real tracking"),
      arrow(" → "),
      { kind: "outcome", spans: [text("done")] },
    ]);
    expect(spans("wait ... then retry")).toEqual([text("wait ... then retry")]);
  });

  test("step: a number and a dot at the start of a node", () => {
    expect(spans("1. Structure", true)).toEqual([
      { kind: "step", text: "1." },
      text(" Structure"),
    ]);
    expect(spans("2. label ... desc", true)).toEqual([
      { kind: "step", text: "2." },
      text(" "),
      { kind: "label", spans: [text("label")] },
      { kind: "leader", text: " ... " },
      text("desc"),
    ]);
    expect(spans("1. not in a note")).toEqual([text("1. not in a note")]);
    expect(spans("10.5 percent", true)).toEqual([text("10.5 percent")]);
  });

  test("option: one capital A to H and a dot at the start of a node, then a space, as a step's number", () => {
    expect(spans("A. Keep 3 quick tries → fewer alerts", true)).toEqual([
      { kind: "option", text: "A." },
      text(" Keep 3 quick tries"),
      arrow(" → "),
      { kind: "outcome", spans: [text("fewer alerts")] },
    ]);
    expect(spans("H. last one", true)[0]).toEqual({
      kind: "option",
      text: "H.",
    });
    for (const plain of [
      "A retry ends it",
      "I. M. Pei drew it",
      "J. later",
      "a. lower case",
      "AB. two letters",
      "A.B. initials",
      "A.",
    ]) {
      expect(spans(plain, true)).toEqual([text(plain)]);
    }
    expect(spans("B. not in a note")).toEqual([text("B. not in a note")]);
  });

  test("aside: parentheses not attached to a word; arrows inside do not split the line", () => {
    expect(spans("pool (in its window)")).toEqual([
      text("pool "),
      { kind: "aside", spans: [text("(in its window)")] },
    ]);
    expect(spans("confirm(input) and [x](y)")).toEqual([
      text("confirm(input) and [x](y)"),
    ]);
    expect(spans("x (a → b) → y")).toEqual([
      text("x "),
      { kind: "aside", spans: [text("(a"), arrow(" → "), text("b)")] },
      arrow(" → "),
      { kind: "outcome", spans: [text("y")] },
    ]);
    expect(spans("(a (b) f(c) #12)")).toEqual([
      {
        kind: "aside",
        spans: [
          text("(a "),
          { kind: "aside", spans: [text("(b)")] },
          text(" f(c) "),
          { kind: "ref", text: "#12" },
          text(")"),
        ],
      },
    ]);
    expect(spans("open (never closed")).toEqual([text("open (never closed")]);
  });

  test("quote: double-quoted text, taken as written", () => {
    expect(spans('reads "nothing sent → retry"')).toEqual([
      text("reads "),
      { kind: "quote", text: '"nothing sent → retry"' },
    ]);
  });

  test("alternatives: options split by │", () => {
    expect(spans("landed: read it │ not landed: send it")).toEqual([
      text("landed: read it"),
      { kind: "alt", text: " │ " },
      text("not landed: send it"),
    ]);
  });

  test("marker: ① to ⑳", () => {
    expect(spans("① first ⑳ last")).toEqual([
      { kind: "marker", text: "①" },
      text(" first "),
      { kind: "marker", text: "⑳" },
      text(" last"),
    ]);
  });

  test("reference: #number, or a number of 4 or more digits", () => {
    expect(spans("#42 failed 90210 times, not 123")).toEqual([
      { kind: "ref", text: "#42" },
      text(" failed "),
      { kind: "ref", text: "90210" },
      text(" times, not 123"),
    ]);
  });

  test("reference: a commit by its notation, commit# and 7 to 40 of its digits (ADR-171)", () => {
    expect(
      spans("since commit#1a2b3c4, not commit#1a2b or commit#main")
    ).toEqual([
      text("since "),
      { kind: "ref", text: "commit#1a2b3c4" },
      text(", not commit#1a2b or commit#main"),
    ]);
  });

  test("reference: a pull request, branch or repo by its notation, pr#, branch#, repo#", () => {
    expect(
      spans("pr#542, branch#wt/sync-upstream. on repo#Ouzx/treefy; apr#7 pr#x")
    ).toEqual([
      { kind: "ref", text: "pr#542" },
      text(", "),
      { kind: "ref", text: "branch#wt/sync-upstream" },
      text(". on "),
      { kind: "ref", text: "repo#Ouzx/treefy" },
      text("; apr"),
      { kind: "ref", text: "#7" },
      text(" pr#x"),
    ]);
    expect(spans("branch#fix/job.ts")).toEqual([
      { kind: "ref", text: "branch#fix/job.ts" },
    ]);
  });

  test("reference: a pull request with its source branch, pr#42@wt/upload, is one reference; a branch starts and ends in a word character (round 17)", () => {
    expect(
      spans("pr#42@wt/upload, pr#7@fix/job.ts. pr#8@ pr#9@-x pr#5@a")
    ).toEqual([
      { kind: "ref", text: "pr#42@wt/upload" },
      text(", "),
      { kind: "ref", text: "pr#7@fix/job.ts" },
      text(". "),
      { kind: "ref", text: "pr#8" },
      text("@ "),
      { kind: "ref", text: "pr#9" },
      text("@-x "),
      { kind: "ref", text: "pr#5@a" },
    ]);
  });

  test("code reference: a file at a line or symbol, bare or in backticks", () => {
    expect(spans("see src/job.ts:120, job.ts#retry.")).toEqual([
      text("see "),
      {
        kind: "coderef",
        text: "src/job.ts:120",
        path: "src/job.ts",
        line: 120,
      },
      text(", "),
      {
        kind: "coderef",
        text: "job.ts#retry",
        path: "job.ts",
        symbol: "retry",
      },
      text("."),
    ]);
    expect(spans("`src/a-b/c.test.ts:7-9` and `lib/x.ts#Job.run`")).toEqual([
      {
        kind: "code",
        text: "src/a-b/c.test.ts:7-9",
        path: "src/a-b/c.test.ts",
        line: 7,
      },
      text(" and "),
      {
        kind: "code",
        text: "lib/x.ts#Job.run",
        path: "lib/x.ts",
        symbol: "Job.run",
      },
    ]);
    expect(
      spans("at 02:00, ratio 3:4, v1.2:3, job.ts, https://x.io/a.js:1")
    ).toEqual([
      text("at 02:00, ratio 3:4, v1.2:3, job.ts, https://x.io/a.js:1"),
    ]);
  });

  test("code reference: a whole file, when its path holds a / and ends in an extension", () => {
    expect(spans("see src/job.ts, `lib/x.ts` and `./package.json`.")).toEqual([
      text("see "),
      { kind: "coderef", text: "src/job.ts", path: "src/job.ts" },
      text(", "),
      { kind: "code", text: "lib/x.ts", path: "lib/x.ts" },
      text(" and "),
      { kind: "code", text: "./package.json", path: "./package.json" },
      text("."),
    ]);
    expect(
      spans("job.ts, e.g. and/or, `ui.fault`, `wt/<topic>`, `src/`")
    ).toEqual([
      text("job.ts, e.g. and/or, "),
      { kind: "code", text: "ui.fault" },
      text(", "),
      { kind: "code", text: "wt/<topic>" },
      text(", "),
      { kind: "code", text: "src/" },
    ]);
  });
});

test("spans keep every character: textOf gives the line back", () => {
  const lines = [
    "1. `confirm(input)` → ② sent (in its window) ← see #42",
    'short ...... "quoted" │ other → src/x.ts:3 → done',
    "(unclosed → a) b) ← c ← d",
  ];
  for (const line of lines) {
    for (const node of [false, true]) {
      expect(textOf(spans(line, node))).toBe(line);
    }
  }
});

test("private-use glyphs pass through, and code holding U+E100 ends", () => {
  expect(spans("``  → x")).toEqual([
    { kind: "code", text: "" },
    text(" "),
    arrow(" → "),
    { kind: "outcome", spans: [text("x")] },
  ]);
});

test("roots and nodes get steps and leaders; notes do not", () => {
  const root = parse("1. a ... b\n└── 2. c ... d\n      3. e ... f").roots[0]!;
  expect(root.spans[0]).toEqual({ kind: "step", text: "1." });
  expect(root.children[0]!.spans.map((s) => s.kind)).toEqual([
    "step",
    "text",
    "label",
    "leader",
    "text",
  ]);
  expect(root.children[0]!.notes[0]!.spans).toEqual([text("3. e ... f")]);
});

test("a code reference never links to a different file than the one written", () => {
  const kinds = (s: string) =>
    spans(s).flatMap(function all(x): string[] {
      return "spans" in x ? x.spans.flatMap(all) : [x.kind];
    });
  expect(kinds("app/[slug]/page.tsx:12")).not.toContain("coderef");
  expect(kinds("app/(auth)/login/page.tsx:5")).not.toContain("coderef");
  expect(kinds("pkg@2/x.ts:1 and a+b/c.ts:2")).not.toContain("coderef");
  expect(spans("`app/[slug]/page.tsx:12`")).toEqual([
    {
      kind: "code",
      text: "app/[slug]/page.tsx:12",
      path: "app/[slug]/page.tsx",
      line: 12,
    },
  ]);
  expect(spans("(src/job.ts:12)")).toEqual([
    {
      kind: "aside",
      spans: [
        text("("),
        {
          kind: "coderef",
          text: "src/job.ts:12",
          path: "src/job.ts",
          line: 12,
        },
        text(")"),
      ],
    },
  ]);
});

test("a long run of ~ in a tree line parses fast", async () => {
  expect(await cost(() => parse(`└── a ${"~".repeat(50_000)} b`))).toBeLessThan(
    500
  );
});
