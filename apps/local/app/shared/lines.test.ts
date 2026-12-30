import type { Hunk } from "@treefy/core";
import { describe, expect, test } from "vitest";

import type { Anchor } from "../types";
import {
  afterOf,
  ALL,
  askFor,
  baseOf,
  columns,
  endsSaid,
  gapsOf,
  startAsk,
  indentOf,
  between,
  numbered,
  opened,
  pin,
  positions,
  rewritten,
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

test("afterOf: a line as it was, found where the change has it: a removed one by the line it stood before, the rest by their number now", () => {
  const hs = [
    { ...hunk(2, 2, 2, 1), lines: ["-two", "-three", "+2 and 3"] },
    { ...hunk(9, 1, 8, 3), lines: [" nine", "+new", "+newer"] },
  ];
  expect(afterOf(hs, 1)).toEqual({ line: 1, gone: false });
  expect(afterOf(hs, 3)).toEqual({ line: 2, gone: true });
  expect(afterOf(hs, 5)).toEqual({ line: 4, gone: false });
  expect(afterOf(hs, 9)).toEqual({ line: 8, gone: false });
  expect(afterOf(hs, 12)).toEqual({ line: 13, gone: false });
  expect(afterOf([], 12)).toEqual({ line: 12, gone: false });
});

describe("gapsOf: what a file's card leaves out around its hunks", () => {
  const hs = [hunk(1, 4, 1, 5), hunk(10, 5, 11, 5), hunk(30, 3, 31, 3)];

  test("between its hunks, opening from either edge, and below its last to the file's end; none where a hunk starts the file", () => {
    expect(gapsOf(hs, [0, 1, 2])).toEqual([
      { at: 1, from: 6, to: 10, down: true, up: true, shift: 1 },
      { at: 2, from: 16, to: 30, down: true, up: true, shift: 1 },
      { at: 3, from: 34, down: true, up: false, shift: 1 },
    ]);
  });

  test("a hunk the card leaves out, as another step shows it, bounds the gaps beside it, each opening only from the card's side", () => {
    expect(gapsOf(hs, [0, 2])).toEqual([
      { at: 1, from: 6, to: 10, down: true, up: false, shift: 1 },
      { at: 1, from: 16, to: 30, down: false, up: true, shift: 1 },
      { at: 2, from: 34, down: true, up: false, shift: 1 },
    ]);
    expect(gapsOf(hs, [1])).toEqual([
      { at: 0, from: 6, to: 10, down: false, up: true, shift: 1 },
      { at: 1, from: 16, to: 30, down: true, up: false, shift: 1 },
    ]);
  });

  test("a file with no hunk, renamed or made executable, has none", () => {
    expect(gapsOf([], [-1])).toEqual([]);
  });

  test("a file the change emptied (+0,0) leaves nothing out: no gap to open, so no line numbered 0", () => {
    expect(gapsOf([hunk(1, 5, 0, 0)], [0])).toEqual([]);
  });
});

describe("between: the file's changes a card skips between two of its own", () => {
  test("each one between a hunk and the card's hunk before it; none between neighbours or before its first", () => {
    expect(between([0, 1, 4], 2)).toEqual([2, 3]);
    expect(between([0, 1, 4], 1)).toEqual([]);
    expect(between([3, 4], 0)).toEqual([]);
  });
});

describe("opened: a gap's lines shown, from its edges", () => {
  const gap = { at: 1, from: 6, to: 30, down: true, up: true, shift: 1 };

  test("the whole file by default: every gap open from the start, its row gone; around the changes, none till asked (round 10)", () => {
    expect(opened(gap, file(40), ...startAsk(true))).toMatchObject({
      hidden: 0,
    });
    expect(opened(gap, file(40), ...startAsk(true)).head).toHaveLength(25);
    expect(opened(gap, file(40), ...startAsk(false)).hidden).toBe(25);
    const last = { at: 2, from: 34, down: true, up: false, shift: 1 };
    expect(
      opened(last, file(40), ...startAsk(true)).head.map((x) => x.new)
    ).toEqual([34, 35, 36, 37, 38, 39, 40]);
  });

  test("one press opens a whole gap, from either edge, never twenty lines at a time", () => {
    expect(opened(gap, file(40), ALL, 0)).toMatchObject({ hidden: 0 });
    expect(opened(gap, file(40), 0, ALL).tail).toHaveLength(25);
    expect(opened(gap, file(40), ALL, ALL).head).toHaveLength(25);
  });

  test("`top` lines from its top edge and `bottom` from its bottom, each with its line before the change, and how many stay hidden", () => {
    const o = opened(gap, file(40), 3, 2);
    expect(o.head).toEqual(
      [6, 7, 8].map((n) => ({ old: n - 1, new: n, text: `line ${n}` }))
    );
    expect(o.tail.map((x) => x.new)).toEqual([29, 30]);
    expect(o.hidden).toBe(20);
  });

  test("once the edges meet, every line once", () => {
    const o = opened(gap, file(40), 20, 20);
    expect([...o.head, ...o.tail].map((x) => x.new)).toEqual(
      Array.from({ length: 25 }, (_, k) => 6 + k)
    );
    expect(o.hidden).toBe(0);
  });

  test("before the file is read, nothing yet, and the hidden count only where the gap's end is known", () => {
    expect(opened(gap, undefined, 20, 0)).toEqual({
      head: [],
      tail: [],
      hidden: 25,
    });
    const last = { at: 2, from: 34, down: true, up: false, shift: 1 };
    expect(opened(last, undefined, 0, 0).hidden).toBeUndefined();
    expect(opened(last, file(40), 20, 0).head.map((x) => x.new)).toEqual([
      34, 35, 36, 37, 38, 39, 40,
    ]);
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
    // Lines taken out are what they say, as the number is the next line's; never stretched from lines that are there
    const gone = { file: "src/a.ts", lines: [4, 4], gone: true, quote: "x()" };
    const on = { file: "src/a.ts", lines: [4, 4] as [number, number] };
    const none = () => undefined;
    const both = pin([on], "src/a.ts", 4, 4, true, none, "x()");
    expect(both).toEqual([on, gone]);
    expect(pin(both, "src/a.ts", 4, 4, false, none, "x()")).toEqual(both);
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

  test("each keeps where in the app it was picked, as any place added does; stretched, where its lines now are", () => {
    const from = ({ lines }: Anchor) => ({
      view: "files" as const,
      label: `Files › a.ts ${lines!.join("–")}`,
    });
    const one = pin([], "src/a.ts", 4, 4, false, from);
    expect(one).toEqual([
      {
        file: "src/a.ts",
        lines: [4, 4],
        from: { view: "files", label: "Files › a.ts 4–4" },
      },
    ]);
    expect(pin(one, "src/a.ts", 4, 4, false, from)).toEqual(one);
    expect(pin(one, "src/a.ts", 9, 9, true, from)[0]!.from!.label).toBe(
      "Files › a.ts 4–9"
    );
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

describe("indentOf: the leading whitespace every shown line shares, left out so deep code reads at the left", () => {
  test("the longest run of whitespace that starts every line with words on it, blank lines aside", () => {
    expect(indentOf(["\t\tif (a) {", "\t\t\tb();", "", "  ", "\t\t}"])).toBe(
      "\t\t"
    );
    expect(indentOf(["    a", "      b", "    c"])).toBe("    ");
  });

  test("none when a line starts at the left, or tabs and spaces differ, or nothing has words", () => {
    expect(indentOf(["\ta", "b"])).toBe("");
    expect(indentOf(["\ta", "    b"])).toBe("");
    expect(indentOf(["", "  "])).toBe("");
  });
});

describe("columns: how wide text is, a tab going on to the next stop", () => {
  test("a tab is as wide as a stop, less what stands before it since the last one", () => {
    expect(columns("\t\t", 4)).toBe(8);
    expect(columns("  \t", 4)).toBe(4);
    expect(columns("ab\tc", 8)).toBe(9);
    expect(columns("abc", 2)).toBe(3);
  });
});

describe("baseOf: a file before its change, from the file after it and the change's hunks (ADR-123)", () => {
  const BASE = [
    "one",
    "two",
    "three",
    "four",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
    "eleven",
    "twelve",
    "thirteen",
    "fourteen",
  ];
  const HEAD = [
    "one",
    "two",
    "three",
    "FOUR",
    "five",
    "six",
    "seven",
    "eight",
    "nine",
    "ten",
    "ten and a half",
    "eleven",
    "twelve",
    "fourteen",
  ];
  // A line changed, one added, one removed at the end of a file with no newline at its end
  const HUNKS: Hunk[] = [
    { ...hunk(3, 3, 3, 3), lines: [" three", "-four", "+FOUR", " five"] },
    { ...hunk(10, 2, 10, 3), lines: [" ten", "+ten and a half", " eleven"] },
    {
      ...hunk(12, 3, 13, 2),
      lines: [
        " twelve",
        "-thirteen",
        " fourteen",
        "\\ No newline at end of file",
      ],
    },
  ];

  test("each hunk's removed lines put back where its added lines are, the lines between as they are", () => {
    expect(baseOf(HEAD, HUNKS)).toEqual(BASE);
    expect(baseOf(HEAD, [])).toEqual(HEAD);
  });

  test("none when the file doesn't hold a hunk's lines where it says, as once it changed since the review read it", () => {
    expect(baseOf(HEAD.with(3, "four"), HUNKS)).toBeUndefined();
    expect(baseOf(HEAD.slice(0, 12), HUNKS)).toBeUndefined();
    expect(
      baseOf(HEAD, [{ ...HUNKS[0]!, old: 4 }, ...HUNKS.slice(1)])
    ).toBeUndefined();
  });
});

describe("askFor: a function read whole, opened as far as each gap holds it", () => {
  const gap = (from: number, to?: number) => ({
    at: 0,
    from,
    to,
    down: true,
    up: true,
    shift: 0,
  });

  test("all of a gap in it, from the edge it comes to; nothing of one past it", () => {
    // The function is lines 18 to 73 of 90, its changes at 25 to 28 and 44 to 47
    const at = [18, 73] as const;
    expect(askFor(gap(1, 24), at, 90)).toEqual([0, 7]);
    expect(askFor(gap(29, 43), at, 90)).toEqual([15, 0]);
    expect(askFor(gap(48), at, 90)).toEqual([26, 0]);
    expect(askFor(gap(80), at, 90)).toEqual([0, 0]);
  });

  test("a far stretch no change is in folds but at its ends", () => {
    expect(askFor(gap(101, 400), [1, 900], 900)).toEqual([20, 20]);
  });
});

test("endsSaid: what a change did to its lines' ends, where two lines drawn alike differ by that alone", () => {
  const said = (...lines: string[]) => endsSaid([{ lines }]);
  const no = "\\ No newline at end of file";
  expect(said("-a", "-b", "+a\r", "+b\r")).toBe("CRLF line ends now");
  expect(said(" x", "-a\r", "+a")).toBe("LF line ends now");
  expect(said("-a", no, "+a")).toBe("a newline at its end now");
  expect(said("-a", "+a", no)).toBe("no newline at its end now");
  // Lines that differ say so themselves, and one that keeps its end is as it was
  expect(said("-a", "+b", no)).toBe("");
  expect(said("-a", no, "+a", "+b", no)).toBe("");
  expect(said("-a", "+a ")).toBe("");
});
