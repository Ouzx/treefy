import { at, bank, fbm, glow, ground, wash } from "./paint";
import type { Scene } from "./paint";

/** Where a ridge of the wood stands, from the far one to the near: its foot, how tall its trees are, how close, how dark. */
const RIDGES = [
  { foot: 0.5, tall: 0.06, wide: 0.006, dark: 0.3, rise: 0.1 },
  { foot: 0.6, tall: 0.1, wide: 0.011, dark: 0.48, rise: 0.12 },
  { foot: 0.72, tall: 0.17, wide: 0.02, dark: 0.68, rise: 0.12 },
  { foot: 0.88, tall: 0.28, wide: 0.036, dark: 0.86, rise: 0.1 },
  { foot: 1.06, tall: 0.44, wide: 0.066, dark: 1, rise: 0.08 },
] as const;

/** A fir from its foot up, its boughs in steps, each a little off, narrower as they go. */
function fir(
  c: CanvasRenderingContext2D,
  x: number,
  foot: number,
  tall: number,
  wide: number,
  seed: number
) {
  const steps = 7;
  c.moveTo(x, foot - tall);
  for (const side of [1, -1]) {
    for (let i = side > 0 ? 1 : steps; i >= 1 && i <= steps; i += side) {
      const y = foot - tall + (tall * i) / steps;
      const out = wide * (i / steps) ** 0.8 * (0.8 + at(seed + i * side) * 0.4);
      const inner = out * 0.45;
      if (side > 0) {
        c.lineTo(x + out, y);
        c.lineTo(x + inner, y - tall * 0.015);
      } else {
        c.lineTo(x - inner, y - tall * 0.015);
        c.lineTo(x - out, y);
      }
    }
  }
  c.closePath();
}

/**
 * A wood in the mist, ridge behind ridge, a low light behind it: treefy's first picture, as it is about trees. The mist drifts between
 * the ridges.
 */
export const wood: Scene = {
  paint(p) {
    const { c, w, h, color } = p;
    // The sky, darkest at the top, where the bars are; the light low, off the middle, a second one far to the left
    wash(p, [
      [0, color("accent", 0.34, 0.5)],
      [0.3, color("accent", 0.5, 0.6)],
      [0.62, color("accent", 0.7, 0.55)],
      [1, color("teal", 0.5, 0.5)],
    ]);
    glow(p, 0.12, 0.3, 0.5, [
      color("purple", 0.56, 0.6, 0.55),
      color("purple", 0.52, 0.5, 0),
    ]);
    glow(p, 0.95, 0.08, 0.36, [
      color("agent", 0.5, 0.5, 0.4),
      color("agent", 0.5, 0.5, 0),
    ]);
    glow(p, 0.72, 0.4, 0.42, [
      color("accent", 0.88, 0.5),
      color("accent", 0.8, 0.6, 0.7),
      color("accent", 0.7, 0.6, 0),
    ]);
    for (const [n, r] of RIDGES.entries()) {
      const line = (x: number) =>
        r.foot + (fbm(x * (2.2 - n * 0.22) + n * 9.7) - 0.5) * r.rise;
      ground(p, line);
      for (let i = 0, x = -r.wide; x < 1 + r.wide; i++) {
        const seed = n * 1000 + i;
        const tall = r.tall * (0.45 + at(seed) * 0.75) * h;
        // A clearing now and then, wider the nearer
        if (fbm(x * 5 + n * 31) > 0.36) {
          fir(
            c,
            x * w,
            line(x) * h + tall * 0.12,
            tall,
            r.wide * (0.75 + at(seed + 0.5) * 0.5) * w,
            seed
          );
        }
        x += r.wide * (0.7 + at(seed + 0.25) * 1.3);
      }
      c.fillStyle = color(
        n < 2 ? "accent" : "teal",
        0.64 - r.dark * 0.36,
        0.62 - r.dark * 0.2
      );
      c.fill();
      // The mist in front of it, thinner as it's nearer
      if (n < RIDGES.length - 1) {
        const y = r.foot + r.rise * 0.2;
        wash(
          p,
          [
            [0, color("accent", 0.78, 0.4, 0)],
            [0.75, color("accent", 0.8 - n * 0.07, 0.4, 0.62 - n * 0.08)],
            [1, color("accent", 0.7, 0.4, 0)],
          ],
          y - r.tall,
          y + 0.22
        );
      }
    }
  },
  moves: [
    {
      way: "drift",
      paint: (p) => bank(p, 0.6, 0.2, ["accent", 0.94, 0.4], 3, 0.95),
    },
    {
      way: "back",
      paint: (p) => bank(p, 0.82, 0.24, ["teal", 0.86, 0.4], 11, 0.85),
    },
  ],
};
