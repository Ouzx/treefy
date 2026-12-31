import type { Hunk } from "@treefy/core";
import { expect, test } from "vitest";

import { cutTo } from "./part";

const hunk = (old: number, start: number, lines: string[]): Hunk => ({
  context: "",
  lines,
  new: start,
  newLines: lines.filter((l) => l[0] !== "-").length,
  old,
  oldLines: lines.filter((l) => l[0] !== "+").length,
});
const added = (n: number) =>
  hunk(
    0,
    1,
    Array.from({ length: n }, (_, i) => `+line ${i + 1}`)
  );
const SHUT = [false, false] as const;

test("a new file is cut to the lines a step names, what's over and under them counted, each opened by itself", () => {
  const h = added(100);
  const cut = cutTo([h], [40, 49], SHUT)!;
  expect([cut.above, cut.below, cut.through]).toEqual([39, 51, [true, true]]);
  expect(cut.kept).toHaveLength(1);
  expect(cut.kept[0]!.h).toMatchObject({
    new: 40,
    newLines: 10,
    old: 0,
    oldLines: 0,
  });
  expect(cut.kept[0]!.h.lines[0]).toBe("+line 40");
  const up = cutTo([h], [40, 49], [true, false])!;
  expect([up.above, up.below, up.kept[0]!.h.new]).toEqual([0, 51, 1]);
  // The part's own lines are a piece still, with what was opened before them another
  expect(up.kept[0]!.pieces.map((x) => [x.new, x.newLines])).toEqual([
    [1, 39],
    [40, 10],
  ]);
  // Opened both ways, it's the hunk itself
  expect(cutTo([h], [40, 49], [true, true])!.kept[0]!.h).toBe(h);
});

test("a changed file keeps the hunks that reach there, a removed line with the ones around it, numbered on both sides", () => {
  const far = hunk(
    1,
    1,
    Array.from({ length: 12 }, () => "+x")
  );
  const near = hunk(50, 62, [" a", "-b", "+c", " d", "+e"]);
  const cut = cutTo([far, near], [63, 64], SHUT)!;
  expect(cut.kept.map((x) => x.k)).toEqual([1]);
  expect(cut.kept[0]!.h).toEqual({
    context: "",
    lines: ["-b", "+c", " d"],
    new: 63,
    newLines: 2,
    old: 51,
    oldLines: 2,
  });
  expect([cut.above, cut.below, cut.through]).toEqual([13, 1, [true, true]]);
});

test("whole where nothing changed in the part, or next to nothing would be left out", () => {
  expect(cutTo([added(12)], [3, 10], SHUT)).toBeUndefined();
  expect(cutTo([added(100)], [200, 210], SHUT)).toBeUndefined();
  const h = hunk(1, 1, [...Array.from({ length: 20 }, () => " same"), "+x"]);
  expect(cutTo([h], [2, 6], SHUT)).toBeUndefined();
});
