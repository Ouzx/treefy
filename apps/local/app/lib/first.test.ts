import { changeMark } from "@treefy/core";
import type { Doubted, FileChange, Tour, TourStep } from "@treefy/core";
import { describe, expect, test } from "vitest";

import {
  bulk,
  byReading,
  callPlace,
  callRows,
  callSpans,
  codeCalls,
  leftOut,
  nodeCalls,
  placeCalls,
  readFirst,
  worst,
} from "./first";

const hunk = (at: number, ...lines: string[]) => ({
  old: at,
  oldLines: lines.filter((l) => l[0] !== "+").length,
  new: at,
  newLines: lines.filter((l) => l[0] !== "-").length,
  context: "",
  lines,
});
const pay: FileChange = {
  path: "src/pay.ts",
  status: "modified",
  hunks: [hunk(10, "+a", "+b"), hunk(40, "-c", "+d")],
};
const mail: FileChange = {
  path: "src/mail.ts",
  status: "modified",
  hunks: [hunk(5, "+e")],
};
const step = (call: TourStep["call"], at: TourStep["at"], title = "x") => ({
  title,
  at,
  text: `why ${title}`,
  call,
});
const pre = (...steps: TourStep[]): Tour => ({
  entry: "branch:wt/pay",
  title: "Pre-review",
  steps,
  written: "2026-11-30T00:00:00Z",
});

describe("bulk: a check of many marks leaves must-read changes to their own", () => {
  const must = new Set(["m1", "m2"]);

  test("marking many leaves out the must-read ones, and counts those still open", () => {
    expect(bulk(["a", "m1", "b", "m2"], true, must, new Set(["m2"]))).toEqual({
      keys: ["a", "b"],
      held: 1,
    });
  });

  test("one mark, its own check, marks it, must-read or not", () => {
    expect(bulk(["m1"], true, must, new Set())).toEqual({
      keys: ["m1"],
      held: 0,
    });
  });

  test("unmarking in bulk takes every one back", () => {
    expect(bulk(["a", "m1"], false, must, new Set(["a", "m1"]))).toEqual({
      keys: ["a", "m1"],
      held: 0,
    });
  });
});

describe("calls: a pre-review's ✓ ? ✗ on a node or on code", () => {
  const p = pre(
    step("✗", { doc: "docs/pay.md", node: "1. charge" }, "charge"),
    step("?", { file: "src/pay.ts", lines: [40, 41] }, "lines"),
    step("✓", { file: "pay.ts" }, "whole"),
    step("?", { file: "src/mail.ts", symbol: "send" }, "symbol")
  );

  test("a node's calls are the steps at it", () => {
    expect(
      nodeCalls(p, "docs/pay.md", "1. charge").map((s) => s.title)
    ).toEqual(["charge"]);
    expect(nodeCalls(p, "docs/pay.md", "2. refund")).toEqual([]);
    expect(nodeCalls(null, "docs/pay.md", "1. charge")).toEqual([]);
  });

  test("a change's calls: on its file, by its path or its end; with lines, only where they meet the change", () => {
    const titles = (path: string, hs?: FileChange["hunks"]) =>
      codeCalls(p, path, hs).map((s) => s.title);
    expect(titles(pay.path, [pay.hunks[0]!])).toEqual(["whole"]);
    expect(titles(pay.path, [pay.hunks[1]!])).toEqual(["lines", "whole"]);
    expect(titles(mail.path, mail.hunks)).toEqual(["symbol"]);
  });

  test("in a card, a call on lines reads under the first of its changes they meet, as a comment on them; the rest at its top", () => {
    const placed = placeCalls(codeCalls(p, pay.path, pay.hunks), pay.hunks);
    expect(placed.top.map((s) => s.title)).toEqual(["whole"]);
    expect(placed.at.map((xs) => xs.map((s) => s.title))).toEqual([
      [],
      ["lines"],
    ]);
  });

  test("among a hunk's rows, a call on lines reads under the last row of its lines, else under the last row", () => {
    const at = (a: number, b: number) =>
      step("?", { file: "src/pay.ts", lines: [a, b] }, `${a}`);
    // Each row's line after the change: a removed line has none
    const news = [38, 39, undefined, 40, 41, 42];
    const placed = callRows(news, [at(39, 40), at(41, 90), at(5, 6)]);
    expect([...placed].map(([k, xs]) => [k, xs.map((s) => s.title)])).toEqual([
      [3, ["39"]],
      [5, ["41", "5"]],
    ]);
  });

  test("a call on lines frames its rows, from the first of its lines to the last, a removed line between them too; the first heads it", () => {
    const at = (a: number, b: number) =>
      step("?", { file: "src/pay.ts", lines: [a, b] }, `${a}`);
    const news = [38, 39, undefined, 40, 41, 42];
    const framed = callSpans(news, [at(39, 40), at(40, 41), at(5, 6)]);
    expect([...framed].map(([k, x]) => [k, x.c.title, x.top])).toEqual([
      [1, "39", true],
      [2, "39", false],
      [3, "39", false],
      [4, "40", true],
    ]);
  });

  test("a file's card holds its changes, each call once: with lines, where they meet any of them", () => {
    expect(codeCalls(p, pay.path, pay.hunks).map((s) => s.title)).toEqual([
      "lines",
      "whole",
    ]);
  });

  test("the worst of them: ✗, then ?, then ✓", () => {
    expect(worst(["✓", "?", undefined])).toBe("?");
    expect(worst(["✓", "✗"])).toBe("✗");
    expect(worst([undefined])).toBeUndefined();
  });
});

describe("byReading: the walk with no tour", () => {
  const s = (
    name: string,
    o: { call?: "✓" | "?" | "✗"; doubt?: boolean; must?: boolean },
    kind: "core" | "doc" | "wiring" | "tests" = "core",
    weight = 1
  ) => ({ name, kind, weight, ...o });

  test("✗, then ?, then doubts and must-read, then the rest by weight, ✓ last", () => {
    const steps = [
      s("skim", { call: "✓" }, "core", 50),
      s("tests", {}, "tests", 0),
      s("big", {}, "core", 30),
      s("must", { must: true }, "wiring", 0),
      s("look", { call: "?" }),
      s("doubt", { doubt: true }),
      s("wrong", { call: "✗" }, "tests", 0),
    ];
    expect(steps.sort(byReading).map((x) => x.name)).toEqual([
      "wrong",
      "look",
      "doubt",
      "must",
      "big",
      "tests",
      "skim",
    ]);
  });

  test("a must-read step or a doubt the pre-review calls ✓ still comes before the rest", () => {
    expect(
      [s("rest", {}), s("must", { call: "✓", must: true })]
        .sort(byReading)
        .map((x) => x.name)
    ).toEqual(["must", "rest"]);
  });
});

describe("readFirst: what the person reads before the rest", () => {
  const files = [pay, mail];
  const doubted = (file: string, h: number, line: number): Doubted => ({
    doubt: {
      id: `d${line}`,
      file,
      line,
      lines: ["x"],
      why: "unsure",
      created: "2026-11-30T00:00:00Z",
    },
    file,
    hunk: h,
    lines: [line, line],
  });

  test("the ✗ calls, the ? calls, the doubts by file and line, then the must-read changes, the doubts and must-reads on changes not yet checked", () => {
    const p = pre(
      step("?", { file: "src/mail.ts" }, "q"),
      step("✓", { file: "src/pay.ts" }, "ok"),
      step("✗", { doc: "docs/pay.md", node: "1. charge" }, "bad")
    );
    const must = new Set([
      changeMark(pay, 0),
      changeMark(pay, 1),
      changeMark(mail, 0),
    ]);
    const got = readFirst(
      p,
      [
        doubted("src/mail.ts", 0, 5),
        doubted("src/pay.ts", 0, 12),
        doubted("src/pay.ts", 1, 40),
      ],
      files,
      must,
      new Set([changeMark(pay, 1)])
    );
    expect(
      got.map((x) =>
        x.kind === "must"
          ? `must ${x.file}#${x.hunk}`
          : x.kind === "doubt"
            ? `doubt ${x.d.file}:${x.d.lines[0]}`
            : `${x.kind} ${x.step.title}`
      )
    ).toEqual([
      "✗ bad",
      "? q",
      "doubt src/pay.ts:12",
      "doubt src/mail.ts:5",
      "must src/pay.ts#0",
      "must src/mail.ts#0",
    ]);
  });

  test("nothing to read first: no pre-review, no doubt, every must-read checked", () => {
    expect(
      readFirst(
        undefined,
        [],
        files,
        new Set([changeMark(pay, 0)]),
        new Set([changeMark(pay, 0)])
      )
    ).toEqual([]);
  });
});

test("a call is mentioned as its own place with its words quoted, so the review session says which call it means", () => {
  expect(
    callPlace(step("?", { file: "src/pay.ts", lines: [10, 11] }, "Pays twice"))
  ).toEqual({
    file: "src/pay.ts",
    lines: [10, 11],
    quote: "? Pays twice\nwhy Pays twice",
  });
  expect(
    callPlace({
      ...step("✗", { doc: "docs/pay.md", node: "Charge" }, "No retry"),
      text: "",
    })
  ).toEqual({
    doc: "docs/pay.md",
    node: "Charge",
    quote: "✗ No retry",
  });
});

describe("leftOut", () => {
  const step = (keys: string[], items: string[] = keys) => ({
    keys,
    items: items.map((key) => ({ key })),
  });

  test("a written tour is followed by what none of its steps marks, each step cut to what's left", () => {
    const tour = [step(["a", "b"]), step(["n:root"], [])];
    const rest = [
      step(["a"]),
      step(["b", "c"]),
      step(["n:root"], []),
      step(["d"]),
    ];
    expect(leftOut(tour, rest, (x) => x.key)).toEqual([
      step(["c"]),
      step(["d"]),
    ]);
  });

  test("a mark two steps of the walk share is left to the first", () => {
    expect(leftOut([], [step(["a", "b"]), step(["b"])], (x) => x.key)).toEqual([
      step(["a", "b"]),
    ]);
  });

  test("a step's own mark, with no changes, stays as it is", () => {
    expect(leftOut([], [step(["n:x"], [])], (x) => x.key)).toEqual([
      step(["n:x"], []),
    ]);
  });
});
