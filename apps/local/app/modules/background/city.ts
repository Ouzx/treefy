import { at, bank, glow, wash } from "./paint";
import type { Paint, Scene } from "./paint";

/** The rows of the city, from the far one to the near: its foot, how high and how wide its houses are, how light, how many windows lit. */
const ROWS = [
  { foot: 0.74, tall: 0.42, wide: 0.034, light: 0.6, lit: 0, seed: 7 },
  { foot: 0.86, tall: 0.46, wide: 0.05, light: 0.42, lit: 0.26, seed: 41 },
  { foot: 1.04, tall: 0.46, wide: 0.086, light: 0.22, lit: 0.34, seed: 113 },
] as const;

interface House {
  x: number;
  wide: number;
  top: number;
  seed: number;
}
/** A row's houses side by side, lower toward the middle, where the sky is lightest. */
function houses({ tall, wide, foot, seed }: (typeof ROWS)[number]): House[] {
  const out: House[] = [];
  for (let i = 0, x = -wide; x < 1 + wide; i++) {
    const own = wide * (0.6 + at(seed + i) * 0.8);
    const mid = 1 - 0.5 * Math.exp(-(((x + own / 2 - 0.56) / 0.17) ** 2));
    out.push({
      seed: seed + i * 3.7,
      top: foot - tall * (0.35 + at(seed + i + 0.5) * 0.65) * mid,
      wide: own,
      x,
    });
    x += own * (1 + (at(seed + i + 0.25) > 0.8 ? 0.35 : 0.02));
  }
  return out;
}

/** The windows of a row that are lit, those that `which` takes of them. */
function windows(
  p: Paint,
  row: (typeof ROWS)[number],
  which: (n: number) => boolean
) {
  const { c, w, h, color } = p;
  const step = row.wide * 0.17;
  const high = step * 1.5 * (w / h);
  for (const { x, wide, top, seed } of houses(row)) {
    const across = Math.floor((wide - step) / step);
    for (let k = 0; k < across * 40; k++) {
      const [i, j] = [k % across, Math.floor(k / across)];
      const y = top + high * (0.9 + j);
      if (y > row.foot + 0.02) {
        break;
      }
      const n = at(seed + k * 1.31);
      if (n < row.lit && which(k)) {
        c.fillStyle = color(n < row.lit * 0.75 ? "agent" : "accent", 0.93, 0.5);
        c.fillRect(
          (x + step * (0.7 + i)) * w,
          y * h,
          step * 0.56 * w,
          high * 0.58 * h
        );
      }
    }
  }
}

/** A city at dusk from a roof across the river: three rows of houses, the haze between them, a light on in one window and another. */
export const city: Scene = {
  paint(p) {
    const { c, w, h, color } = p;
    wash(p, [
      [0, color("accent", 0.28, 0.7)],
      [0.36, color("purple", 0.48, 0.42)],
      [0.72, color("agent", 0.82, 0.75)],
      [1, color("agent", 0.7, 0.6)],
    ]);
    glow(
      p,
      0.56,
      0.66,
      0.46,
      [
        color("agent", 0.95, 0.3, 0.9),
        color("agent", 0.84, 0.45, 0.5),
        color("purple", 0.6, 0.5, 0),
      ],
      0.8
    );
    // A few long clouds, lit from under
    for (let i = 0; i < 5; i++) {
      glow(
        p,
        at(i + 5),
        0.14 + at(i + 9) * 0.26,
        0.26,
        [color("agent", 0.8, 0.4, 0.42), color("agent", 0.7, 0.4, 0)],
        0.09
      );
    }
    for (const [n, row] of ROWS.entries()) {
      c.fillStyle = color("purple", row.light, n < 2 ? 0.85 : 0.7);
      for (const { x, wide, top, seed } of houses(row)) {
        c.fillRect(x * w, top * h, wide * w, h);
        // A smaller house on some, a mast on a few
        if (at(seed + 0.7) > 0.55) {
          c.fillRect(
            (x + wide * 0.22) * w,
            (top - 0.03) * h,
            wide * 0.5 * w,
            0.04 * h
          );
        }
        if (at(seed + 0.9) > 0.8) {
          c.fillRect(
            (x + wide * 0.46) * w,
            (top - 0.09) * h,
            0.0022 * w,
            0.1 * h
          );
        }
      }
      windows(p, row, (k) => k % 3 === 0);
      if (n < 2) {
        wash(
          p,
          [
            [0, color("agent", 0.8, 0.4, 0)],
            [0.8, color("agent", 0.84, 0.4, 0.5 - n * 0.14)],
            [1, color("agent", 0.8, 0.4, 0)],
          ],
          row.foot - 0.3,
          row.foot + 0.12
        );
      }
    }
  },
  moves: [
    {
      way: "breathe",
      paint: (p) => ROWS.forEach((r) => windows(p, r, (k) => k % 3 === 1)),
    },
    {
      way: "glimmer",
      paint: (p) => ROWS.forEach((r) => windows(p, r, (k) => k % 3 === 2)),
    },
    {
      way: "drift",
      paint: (p) => bank(p, 0.82, 0.24, ["agent", 0.94, 0.5], 13, 0.85),
    },
  ],
};
