import { expect, test } from "vitest";

import { wave, waves } from "./wave";

/** Where the line stands at each day, from the path's own numbers: 0 the top, 100 the foot. */
const heights = (path: string) => [
  Number(/^M0 ([\d.]+)/.exec(path)![1]),
  ...[...path.matchAll(/C[^C]* ([\d.]+)(?=C|$)/g)].map((m) => Number(m[1])),
];

test("the wave: a point a day, a quiet one at the foot, the busiest the highest, one very busy leaving the others in sight", () => {
  const at = heights(wave([0, 1, 4, 100, 0]));
  expect(at).toHaveLength(5);
  expect(at[0]).toBe(at[4]);
  expect(at[3]).toBeLessThan(10);
  // A hundredth of the busiest is a tenth of its height
  expect(at[0]! - at[1]!).toBeGreaterThan(8);
  expect(at[1]).toBeGreaterThan(at[2]!);
});

test("days of a commit or two are low, not a wall at the top", () => {
  const [day] = heights(wave([1, 1, 1]));
  expect(day).toBeGreaterThan(45);
});

test("a workspace's wave: as tall as one repo's with all their commits, its repos parted in it, the busiest at the foot, none over another", () => {
  const repos = [
    [1, 0, 0, 1, 2],
    [0, 0, 0, 0, 0],
    [50, 0, 3, 49, 7],
    [0, 0, 1, 1, 0],
  ];
  const bands = waves(repos);
  // One with no commit in these days has no part
  expect(bands.map((b) => b.at)).toEqual([2, 0, 3]);
  expect(bands.at(-1)!.ys).toEqual(heights(wave([51, 0, 4, 51, 9])));
  for (const d of [0, 1, 2, 3, 4]) {
    const ys = bands.map((b) => b.ys[d]!);
    expect(ys).toEqual([...ys].sort((a, b) => b - a));
  }
  // One commit beside fifty is still seen, by more than its fiftieth
  expect(bands[0]!.ys[0]! - bands[1]!.ys[0]!).toBeGreaterThan(8);
});

test("a repo's line is drawn by the days it saw a commit alone, so a quiet day's is no one's", () => {
  const [, b] = waves([
    [3, 3, 3, 3, 3, 3],
    [0, 1, 0, 0, 0, 2],
  ]);
  const starts = [...b!.line.matchAll(/M(\d+) /g)].map((m) => m[1]);
  expect(starts).toEqual(["0", "4"]);
  expect(b!.line.match(/C/g)).toHaveLength(3);
});
