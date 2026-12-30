import { readFileSync } from "node:fs";
import { join } from "node:path";

import { expect, test } from "vitest";

import { orbits } from "./orbits";
import { paperCut } from "./paper";
import { HUB, WIDE } from "./sheets";
import type { Drawing, Ink } from "./sheets";
import { silk } from "./silk";

const ink = (more: Partial<Ink> = {}): Ink => ({
  color: () => "rgb(1,2,3)",
  day: false,
  small: false,
  ...more,
});
const DRAWINGS = Object.entries({ orbits, paperCut, silk }) as [
  string,
  Drawing,
][];
const css = readFileSync(join(import.meta.dirname, "background.css"), "utf-8");
/** Every place a path's points are at, in order. */
const points = (d: string) =>
  [...d.matchAll(/(-?[\d.]+) (-?[\d.]+)/g)].map(
    ([, x, y]) => [Number(x), Number(y)] as const
  );
const paths = (draw: string) =>
  [...draw.matchAll(/ d="([^"]+)"/g)].map((m) => m[1]!);

test.each(DRAWINGS)(
  "%s: the same each time it's drawn, by day, by night and small, each number a number, on a ground that stands still",
  (_, of) => {
    for (const how of [{}, { day: true }, { small: true }]) {
      const all = of.sheets(ink(how));
      expect(of.sheets(ink(how))).toEqual(all);
      expect(JSON.stringify(all)).not.toMatch(/NaN|undefined|null|Infinity/);
      expect(all[0]!.move).toBeUndefined();
      expect(all.slice(1).every((s) => s.move)).toBe(true);
    }
  }
);

test("no way has a seam: a ring turns all the way round, silk slides by one wave of its own, paper ends where it began", () => {
  for (const { move } of orbits.sheets(ink()).slice(1)) {
    expect(move).toMatchObject({ way: "turn" });
    expect(Math.abs(move!.by)).toBe(360);
  }
  for (const { draw, move } of silk.sheets(ink()).slice(1)) {
    const by = Math.abs((move!.by / 100) * WIDE);
    // A line: the same height a wave further on, and it's there from a wave before the picture to a wave past it
    const [line] = paths(draw)[0]!.split(/(?!^)M/);
    const heights = new Map(points(line!));
    for (let x = -by; x + by < WIDE + by; x += by / 24) {
      const near = (at: number) =>
        [...heights].find(([k]) => Math.abs(k - at) < 0.2)![1];
      expect(near(x + by)).toBeCloseTo(near(x), 0);
    }
    expect(Math.min(...heights.keys())).toBeLessThanOrEqual(-by);
    expect(Math.max(...heights.keys())).toBeGreaterThanOrEqual(WIDE + by);
  }
  expect(css).toMatch(
    /@keyframes way-lean \{\s*0%,\s*100% \{\s*transform: translate\(0%, 0%\)/
  );
});

test("a ring turns about its own middle", () => {
  expect(css).toContain(
    `transform-origin: ${HUB[0] * 100}% ${HUB[1] * 100}%;\n  animation: way-turn`
  );
});

test("a sheet of paper's two holes never meet, which would fill where they do", () => {
  for (const { draw } of paperCut.sheets(ink()).slice(1)) {
    // The rim's own path is the last one, the two holes alone
    const [left, right] = paths(draw)
      .at(-1)!
      .split("Z")
      .map((d) => points(d).map(([x]) => x));
    expect(Math.max(...left!)).toBeLessThan(Math.min(...right!));
  }
});
