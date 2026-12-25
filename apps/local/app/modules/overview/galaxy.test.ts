import { describe, expect, test } from "vitest";

import { galaxy } from "./galaxy";

/** An outline: a root, `groups` docs under it, `each` under each of those, then `alone` right under the root. */
const rows = (groups: number, each: number, alone: number) => [
  { depth: 0, r: 30 },
  ...Array.from({ length: groups }, () => [
    { depth: 1, r: 26 },
    ...Array.from({ length: each }, (_, i) => ({ depth: 2, r: 15 + (i % 13) })),
  ]).flat(),
  ...Array.from({ length: alone }, () => ({ depth: 1, r: 20 })),
];

describe("galaxy: the docs' sky around their root", () => {
  test("no two docs lie over each other, few or many", () => {
    for (const [groups, each, alone] of [
      [0, 0, 1],
      [0, 0, 3],
      [2, 3, 1],
      [3, 8, 20],
      [6, 12, 40],
      [10, 25, 60],
    ] as const) {
      const all = rows(groups, each, alone);
      const at = galaxy(all);
      const over = at.flatMap((a, i) =>
        at.slice(i + 1).flatMap((b, j) => {
          const [r, s] = [all[i]!.r, all[i + 1 + j]!.r];
          return Math.hypot(a.x - b.x, a.y - b.y) < r + s
            ? [[i, i + 1 + j]]
            : [];
        })
      );
      expect(over, `${groups} × ${each} + ${alone}`).toEqual([]);
    }
  });

  test("the root in the middle; a branch's docs side by side, the doc that holds them toward them, nearer the middle", () => {
    const at = galaxy(rows(3, 6, 0));
    expect(at[0]).toEqual({ x: 0, y: 0 });
    const turn = (p: { x: number; y: number }) => Math.atan2(p.y, p.x);
    const [parent, ...kids] = at.slice(1, 8);
    const mean = kids.reduce((s, p) => s + turn(p), 0) / kids.length;
    expect(turn(parent!)).toBeCloseTo(mean, 0);
    for (const p of kids) {
      expect(Math.hypot(p.x, p.y)).toBeGreaterThan(
        Math.hypot(parent!.x, parent!.y)
      );
    }
  });

  test("one doc alone, or some with no root among them, still each have a place", () => {
    expect(galaxy([{ depth: 0, r: 20 }])).toHaveLength(1);
    const at = galaxy([1, 2, 3].map(() => ({ depth: 0, r: 20 })));
    expect(new Set(at.map((p) => `${p.x} ${p.y}`)).size).toBe(3);
  });
});
