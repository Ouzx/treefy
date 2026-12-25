import { describe, expect, test } from "vitest";

import { eyeAt, lastAt, TITLE } from "./eye";

/** A page of nodes this high each, in a pane 800 high: which is read as it's scrolled by these steps, from one picked at its top. */
function read(heights: number[], from: number, steps: number[], top?: number) {
  const tops = heights.reduce<number[]>(
    (out, h) => [...out, out.at(-1)! + h],
    [0]
  );
  const high = 800;
  const most = Math.max(0, tops.at(-1)! - high);
  let at = Math.min(most, top ?? tops[from]!);
  let on = from;
  let line: number | undefined;
  return steps.map((step) => {
    const to = Math.min(most, Math.max(0, at + step));
    const by = to - at;
    if (by) {
      line = eyeAt(line, by, [tops[on]! - at, tops[on + 1]! - at], {
        high,
        top: to,
        most,
      });
      at = to;
      on = lastAt(heights.length, (i) => tops[i]! - at, line);
    }
    return on;
  });
}
const same = (n: number, h: number) => Array.from({ length: n }, () => h);
/** Whether a walk only ever goes one way, from a node to the next. */
const even = (list: number[]) =>
  list.every((x, i) => !i || Math.abs(x - list[i - 1]!) <= 1);

describe("the line you read on, as you scroll", () => {
  test("a node picked stays the one read while a small scroll leaves its title about there", () => {
    expect(read(same(40, 300), 5, [10, 10, -20])).toEqual([5, 5, 5]);
    expect(read(same(40, 60), 5, [10])).toEqual([5]);
  });

  test("scrolled down it goes from a node to the next, to the last at the page's end, and back up to the first", () => {
    const heights = [60, 40, 900, 60, 60, 300, 40, 1500, 60, 60, 60, 60, 60];
    const down = read(heights, 0, same(400, 10));
    expect(even(down)).toBe(true);
    expect(down).toEqual([...down].sort((a, b) => a - b));
    expect(down.at(-1)).toBe(heights.length - 1);
    const up = read(heights, heights.length - 1, same(400, -10));
    expect(even(up)).toBe(true);
    expect(up).toEqual([...up].sort((a, b) => b - a));
    expect(up.at(-1)).toBe(0);
  });

  test("a node picked in the page's last screen, which can't come to the pane's top, is where it goes on from", () => {
    const heights = same(30, 80);
    expect(read(heights, 26, [-10])).toEqual([26]);
    expect(read(heights, 26, same(30, -10)).every((x) => x <= 26)).toBe(true);
    expect(even(read(heights, 24, same(40, -10)))).toBe(true);
  });

  test("a page with little to scroll still reads each node, first to last", () => {
    const down = read(same(12, 80), 0, same(16, 10));
    expect(even([0, ...down])).toBe(true);
    expect(down.at(-1)).toBe(11);
  });

  test("what was read out of sight, as after a jump of the app's, it reads where you look", () => {
    const view = { high: 800, top: 3000, most: 9000 };
    expect(eyeAt(TITLE, 40, [-900, -100], view)).toBe(176);
    expect(eyeAt(undefined, 40, undefined, view)).toBe(176);
  });
});

test("lastAt asks a list of thousands for a dozen places", () => {
  let asked = 0;
  const at = lastAt(2000, (i) => (asked++, i * 50), 40_020);
  expect(at).toBe(800);
  expect(asked).toBeLessThan(13);
  expect(lastAt(5, (i) => 100 + i, 0)).toBe(0);
});
