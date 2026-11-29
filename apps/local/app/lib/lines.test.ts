import type { Hunk } from "@treefy/core";
import { describe, expect, test } from "vitest";

import {
  around,
  numbered,
  pin,
  positions,
  rewritten,
  runsOf,
  sideRows,
} from "./lines";

const hunk = (
  old: number,
  oldLines: number,
  n: number,
  newLines: number
): Hunk => ({ old, oldLines, new: n, newLines, context: "", lines: [] });
const file = (count: number) =>
  Array.from({ length: count }, (_, i) => `line ${i + 1}`);

describe("around: the unchanged lines to show around a hunk", () => {
  test("up to `up` lines above it and `down` below, each with its line after the change and before it, and how many more there are", () => {
    const got = around([hunk(8, 4, 10, 5)], 0, file(40), 3, 20);
    expect(got.above).toEqual(
      [7, 8, 9].map((n) => ({ old: n - 2, new: n, text: `line ${n}` }))
    );
    expect(got.below.map((x) => [x.new, x.old])).toEqual(
      Array.from({ length: 20 }, (_, k) => [15 + k, 15 + k - 3])
    );
    expect([got.up, got.down]).toEqual([6, 6]);
  });

  test("never into the hunks before and after it, nor past either end of the file", () => {
    const hs = [hunk(1, 4, 1, 5), hunk(10, 5, 11, 5), hunk(30, 3, 31, 3)];
    const got = around(hs, 1, file(40), 20, 20);
    expect(got.above.map((x) => x.new)).toEqual([6, 7, 8, 9, 10]);
    expect(got.below.map((x) => x.new)).toEqual(
      Array.from({ length: 15 }, (_, k) => 16 + k)
    );
    expect([got.up, got.down]).toEqual([0, 0]);
    expect(around(hs, 2, file(40), 0, 20).below.map((x) => x.new)).toEqual(
      Array.from({ length: 7 }, (_, k) => 34 + k)
    );
  });

  test("none asked, none shown", () => {
    expect(around([hunk(5, 1, 5, 1)], 0, file(9), 0, 0)).toEqual({
      above: [],
      below: [],
      up: 4,
      down: 4,
    });
  });
});

describe("numbered: each line of a hunk with its numbers and its place in each side", () => {
  test("a line before the change has an old number, one after it a new one; each side counts its own lines", () => {
    expect(numbered([" a", "-b", "+B", "+C", " d"], 10, 20)).toEqual([
      { old: 10, new: 20, before: 0, after: 0 },
      { old: 11, before: 1 },
      { new: 21, after: 1 },
      { new: 22, after: 2 },
      { old: 12, new: 23, before: 2, after: 3 },
    ]);
  });
});

describe("positions: where each line of a hunk sits after the change", () => {
  test("a line on both sides or added is its own line; a removed one is the line it was removed before", () => {
    expect(positions([" a", "-b", "+B", " c", "-d"], 5)).toEqual([
      5, 6, 6, 7, 8,
    ]);
  });

  test("a hunk that only removes sits after the line before it, and never before line 1", () => {
    expect(positions(["-a", "-b"], 4)).toEqual([4, 4]);
    expect(positions(["-a"], 0)).toEqual([1]);
  });
});

describe("pin: the places the next note points at, after lines of a file are picked", () => {
  test("a drag or a click is a place of its own, first to last whichever way it went", () => {
    expect(pin([], "src/a.ts", 9, 4, false)).toEqual([
      { file: "src/a.ts", lines: [4, 9] },
    ]);
    expect(pin([{ doc: "docs/a.md" }], "src/a.ts", 3, 3, false)).toEqual([
      { doc: "docs/a.md" },
      { file: "src/a.ts", lines: [3, 3] },
    ]);
  });

  test("the same lines picked twice are one place", () => {
    expect(
      pin([{ file: "src/a.ts", lines: [4, 9] }], "src/a.ts", 9, 4, false)
    ).toEqual([{ file: "src/a.ts", lines: [4, 9] }]);
  });

  test("shift takes the lines from the place picked last in that file to these, the way GitHub's shift-click does", () => {
    expect(
      pin([{ file: "src/a.ts", lines: [4, 4] }], "src/a.ts", 12, 12, true)
    ).toEqual([{ file: "src/a.ts", lines: [4, 12] }]);
    expect(
      pin([{ file: "src/a.ts", lines: [4, 6] }], "src/a.ts", 2, 2, true)
    ).toEqual([{ file: "src/a.ts", lines: [2, 4] }]);
  });

  test("shift with no lines of that file picked last starts a place, as does a place that quotes words", () => {
    expect(
      pin([{ file: "src/b.ts", lines: [4, 4] }], "src/a.ts", 7, 7, true)
    ).toEqual([
      { file: "src/b.ts", lines: [4, 4] },
      { file: "src/a.ts", lines: [7, 7] },
    ]);
    expect(
      pin(
        [{ file: "src/a.ts", lines: [4, 4], quote: "x" }],
        "src/a.ts",
        7,
        7,
        true
      )
    ).toEqual([
      { file: "src/a.ts", lines: [4, 4], quote: "x" },
      { file: "src/a.ts", lines: [7, 7] },
    ]);
  });
});

describe("side by side: a hunk old beside new", () => {
  test("sideRows: a line both sides hold sits on both; a run of removed lines beside the added run after it, line by line, the rest alone", () => {
    expect(sideRows([" a", "-b", "-c", "+B", " d", "+e", "-f"])).toEqual([
      [0, 0],
      [1, 3],
      [2, undefined],
      [4, 4],
      [undefined, 5],
      [6, undefined],
    ]);
  });

  test("rewritten: three lines or more gone and three or more come, half the hunk or more", () => {
    expect(rewritten([" a", "-b", "-c", "-d", "+B", "+C", "+D", " e"])).toBe(
      true
    );
    expect(
      rewritten([
        " a",
        " b",
        " c",
        "-d",
        "-e",
        "-f",
        "+D",
        "+E",
        "+F",
        " g",
        " h",
        " i",
        " j",
        " k",
      ])
    ).toBe(false);
    expect(rewritten(["-a", "-b", "+A", "+B"])).toBe(false);
    expect(rewritten(["+a", "+b", "+c", "+d"])).toBe(false);
    expect(
      rewritten(["-a()", "-b()", "-c()", "+  a()", "+  b()", "+  c()"])
    ).toBe(false);
  });
});

describe("runsOf: the lines a peek shows around each place, so a reader sees where it stands", () => {
  test("each starts a few lines above its line and ends a couple below, in order; runs that touch merge", () => {
    expect(runsOf([40, 10, 13], 100)).toEqual([
      [7, 15],
      [37, 42],
    ]);
  });

  test("held inside the file; with its length unknown, each line alone", () => {
    expect(runsOf([2, 99], 100)).toEqual([
      [1, 4],
      [96, 100],
    ]);
    expect(runsOf([12, 5], undefined)).toEqual([
      [5, 5],
      [12, 12],
    ]);
  });
});
