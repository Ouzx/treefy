import { expect, test } from "vitest";

import { wave } from "./wave";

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
