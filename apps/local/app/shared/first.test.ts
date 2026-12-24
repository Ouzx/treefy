import { changeMark } from "@treefy/core";
import type { Doubted, FileChange, Tour, TourStep } from "@treefy/core";
import { describe, expect, test } from "vitest";

import {
  bulk,
  byReading,
  callPlace,
  callPins,
  checkedAll,
  codeCalls,
  leftOut,
  nodeCalls,
  pinnedRows,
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

  test("among a hunk's rows, a call on lines pins to the first row of its lines, removed ones between them reached too; else to the first row", () => {
    const at = (a: number, b: number) =>
      step("?", { file: "src/pay.ts", lines: [a, b] }, `${a}`);
    // Each row's line after the change: a removed line has none
    const news = [38, 39, undefined, 40, 41, 42];
    const pins = callPins(news, [at(39, 40), at(40, 41), at(5, 6)]);
    expect(
      [...pins].map(([k, p]) => [k, p.calls.map((s) => s.title), p.to])
    ).toEqual([
      [0, ["5"], 0],
      [1, ["39"], 3],
      [3, ["40"], 4],
    ]);
  });

  test("calls whose lines start on one row share its pin, as far as the furthest reaches", () => {
    const at = (a: number, b: number) =>
      step("✗", { file: "src/pay.ts", lines: [a, b] }, `${a}-${b}`);
    const pins = callPins([10, 11, 12], [at(11, 11), at(11, 12)]);
    expect([...pins].map(([k, p]) => [k, p.calls.length, p.to])).toEqual([
      [1, 2, 2],
    ]);
  });

  test("a doubt on lines pins as a call does, sharing the pin of a call whose lines start on its row", () => {
    const doubt = (a: number, b: number): Doubted => ({
      doubt: {
        id: `d${a}`,
        file: "src/pay.ts",
        line: a,
        lines: [],
        why: "unsure",
        created: "",
      },
      file: "src/pay.ts",
      hunk: 0,
      lines: [a, b],
    });
    const call = step("?", { file: "src/pay.ts", lines: [11, 11] }, "11");
    const pins = callPins(
      [10, 11, 12, 13],
      [call],
      [doubt(11, 13), doubt(10, 10)]
    );
    expect(
      [...pins].map(([k, p]) => [
        k,
        p.calls.map((s) => s.title),
        p.doubts.map((d) => d.doubt.id),
        p.to,
      ])
    ).toEqual([
      [0, [], ["d10"], 0],
      [1, ["11"], ["d11"], 3],
    ]);
  });

  test("the rows your agent's calls and doubts cover, each from its pin to the furthest its lines reach, removed rows between them too: lit without a hover", () => {
    const at = (a: number, b: number) =>
      step("?", { file: "src/pay.ts", lines: [a, b] }, `${a}`);
    const pins = callPins(
      [38, 39, undefined, 40, 41, 42, 43],
      [at(39, 40), at(43, 43)]
    );
    expect([...pinnedRows(pins).keys()]).toEqual([1, 2, 3, 6]);
    expect(pinnedRows(new Map()).size).toBe(0);
  });

  test("each row covered names the block a hover on its numbers lights, its pin's first row to its last: where blocks overlap, the one pinned last", () => {
    const at = (a: number, b: number) =>
      step("?", { file: "src/pay.ts", lines: [a, b] }, `${a}`);
    const pins = callPins([10, 11, 12, 13, 14, 15], [at(10, 14), at(12, 13)]);
    expect([...pinnedRows(pins)]).toEqual([
      [0, "0:4"],
      [1, "0:4"],
      [2, "2:3"],
      [3, "2:3"],
      [4, "0:4"],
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

  test("a must-read file with no lines changed, moved as it is, is read first too, till it's checked", () => {
    const moved: FileChange = {
      path: "src/pay/card.ts",
      from: "src/card.ts",
      status: "renamed",
      hunks: [],
    };
    const mark = changeMark(moved, -1);
    const must = new Set([mark]);
    expect(readFirst(undefined, [], [moved], must, new Set())).toEqual([
      { kind: "must", file: "src/pay/card.ts", hunk: -1, mark },
    ]);
    expect(readFirst(undefined, [], [moved], must, must)).toEqual([]);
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

test("Check all offers Uncheck all once only must-read changes are left for their own check; never while it may still mark one, nor with nothing marked", () => {
  const must = new Set(["pay", "lock"]);
  const off = (...marked: string[]) =>
    checkedAll(["a", "b", "pay", "lock"], must, new Set(marked));
  expect(off()).toBe(false);
  expect(off("a")).toBe(false);
  expect(off("a", "b")).toBe(true);
  expect(off("a", "b", "pay", "lock")).toBe(true);
  expect(off("a", "pay", "lock")).toBe(false);
  // A list of must-read changes alone: nothing it may mark
  expect(checkedAll(["pay"], must, new Set())).toBe(false);
  expect(checkedAll([], must, new Set(["a"]))).toBe(false);
});
