import { describe, expect, test } from "vitest";

import { PAST, rowsIn, stretchFor, topsOf } from "./stretch";

describe("topsOf: each row's top in a list, the list's height last", () => {
  test("rows one after another, each as tall as it is", () => {
    expect([...topsOf(4, (i) => [20, 40, 20, 60][i]!)]).toEqual([
      0, 20, 60, 80, 140,
    ]);
    expect([...topsOf(0, () => 20)]).toEqual([0]);
  });
});

describe("rowsIn: the rows a stretch of the list meets, first and end", () => {
  const tops = topsOf(10, () => 20);

  test("a row partly in the stretch is in it; a stretch inside one row holds that row", () => {
    expect(rowsIn(tops, 30, 70)).toEqual([1, 4]);
    expect(rowsIn(tops, 25, 26)).toEqual([1, 2]);
    expect(rowsIn(tops, 40, 60)).toEqual([2, 3]);
  });

  test("clamped to the list: past its ends, none; over all of it, every row", () => {
    expect(rowsIn(tops, -500, -10)).toEqual([0, 0]);
    expect(rowsIn(tops, 200, 900)).toEqual([10, 10]);
    expect(rowsIn(tops, -50, 900)).toEqual([0, 10]);
  });

  test("rows of different heights", () => {
    const t = topsOf(4, (i) => [20, 400, 20, 20][i]!);
    expect(rowsIn(t, 100, 110)).toEqual([1, 2]);
    expect(rowsIn(t, 410, 445)).toEqual([1, 4]);
  });
});

describe("stretchFor: which stretch of a list to draw for a view of it", () => {
  const total = 100_000;

  test("it draws past the view both ways, so the first scroll either way finds lines", () => {
    const s = stretchFor([0, 800], undefined, total)!;
    expect(s[0]).toBe(0);
    expect(s[1]).toBeGreaterThan(800 + 2000);
  });

  test("it draws as far past the view either way, more than a fast frame scrolls, so a scroll that turns back finds lines too", () => {
    const s = stretchFor([50_000, 50_800], undefined, total)!;
    expect(50_000 - s[0]).toBe(PAST);
    expect(s[1] - 50_800).toBe(PAST);
    expect(PAST).toBeGreaterThan(2000);
  });

  test("the stretch drawn holds while it covers the view and enough past it: no new rows for a small scroll", () => {
    const drawn = stretchFor([50_000, 50_800], undefined, total)!;
    expect(stretchFor([50_100, 50_900], drawn, total)).toBeUndefined();
    // Past where enough is left ahead, a new stretch, only as far again
    const next = stretchFor([51_500, 52_300], drawn, total)!;
    expect(next).toEqual([51_500 - PAST, 52_300 + PAST]);
  });

  test("clamped to the list; a view far from the list draws none of it", () => {
    expect(stretchFor([-900, -100], undefined, 1000)).toEqual([0, 1000]);
    const far = stretchFor([90_000, 90_800], undefined, 1000)!;
    expect(far[0]).toBe(far[1]);
    expect(stretchFor([90_100, 90_900], far, 1000)).toBeUndefined();
  });

  test("a view gone far from a list undraws it, a short one drawn whole too: none of it, at the end the view is past", () => {
    const drawn = stretchFor([50_000, 50_800], undefined, total)!;
    expect(stretchFor([200_000, 200_800], drawn, total)).toEqual([
      total,
      total,
    ]);
    expect(stretchFor([-9000, -8200], drawn, total)).toEqual([0, 0]);
    expect(stretchFor([-5000, -4000], [0, 1000], 1000)).toEqual([0, 0]);
    expect(stretchFor([9000, 9800], [0, 1000], 1000)).toEqual([1000, 1000]);
    // A view far from it from the first draws none, and once none is drawn a far view asks nothing more
    expect(stretchFor([-3000, -2200], undefined, 1000)).toEqual([0, 0]);
    expect(stretchFor([-6000, -5000], [0, 0], 1000)).toBeUndefined();
  });

  test("a list undrawn draws again as the view comes back near it, past the view as ever, so the scroll back finds its rows", () => {
    expect(stretchFor([-2800, -2000], [0, 0], 1000)).toEqual([0, 1000]);
    const back = stretchFor([98_000, 98_800], [total, total], total)!;
    expect(back).toEqual([98_000 - PAST, total]);
  });
});
