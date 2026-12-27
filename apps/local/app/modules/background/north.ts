import { at, columns, fbm, glow, ground, wash } from "./paint";
import type { Color, Paint, Scene } from "./paint";

/**
 * A curtain of light: strips side by side, each from its hem up, the hem bright, wandering along the sky as `seed` has it; `high` it
 * reaches at most.
 */
function curtain(
  p: Paint,
  hem: number,
  high: number,
  seed: number,
  [low, top]: readonly [Parameters<Color>[0], Parameters<Color>[0]],
  seen: number,
  light = 0.92
) {
  columns(p, (x) => {
    const y =
      hem +
      (fbm(x * 2.1 + seed) - 0.5) * 0.3 +
      (fbm(x * 9 + seed) - 0.5) * 0.03;
    // Folds: some of it lies thick, some you see through
    const fold = fbm(x * 6.5 + seed * 3);
    const tall = high * (0.45 + fbm(x * 13 + seed) * 0.8);
    return {
      foot: y + 0.035,
      stops: [
        [0, p.color(top, 0.6, 0.9, 0)],
        [0.5, p.color(top, 0.7, 0.9, seen * fold * 0.6)],
        [0.88, p.color(low, light, 0.95, Math.min(1, seen * (0.3 + fold)))],
        [1, p.color(low, light, 0.9, 0)],
      ],
      top: y - tall,
    };
  });
}

/** The northern lights over snow: a night with stars, two curtains of light across it, low hills that take their color. */
export const north: Scene = {
  paint(p) {
    const { c, w, h, color } = p;
    wash(p, [
      [0, color("purple", 0.16, 0.6)],
      [0.5, color("blue", 0.24, 0.6)],
      [0.8, color("teal", 0.42, 0.6)],
      [1, color("teal", 0.42, 0.5)],
    ]);
    c.fillStyle = color("blue", 0.96, 0.2, 0.9);
    for (let i = 0; i < 130; i++) {
      const r = (0.0006 + at(i + 0.2) ** 6 * 0.0016) * w;
      c.beginPath();
      c.arc(at(i) * w, at(i + 0.5) ** 1.3 * 0.7 * h, r, 0, Math.PI * 2);
      c.fill();
    }
    curtain(p, 0.42, 0.42, 4, ["teal", "purple"], 0.75);
    curtain(p, 0.6, 0.34, 31, ["teal", "blue"], 0.5);
    glow(
      p,
      0.3,
      0.72,
      0.5,
      [color("teal", 0.8, 0.8, 0.4), color("teal", 0.7, 0.8, 0)],
      0.4
    );
    // The hills, each lit from over it, darker toward you
    for (const [n, [foot, rise, light]] of (
      [
        [0.76, 0.12, 0.56],
        [0.85, 0.12, 0.42],
        [0.96, 0.14, 0.24],
      ] as const
    ).entries()) {
      const line = (x: number) =>
        foot + (fbm(x * (2.6 - n * 0.5) + n * 13 + 2) - 0.5) * rise * 1.6;
      ground(p, line);
      const g = c.createLinearGradient(
        0,
        (foot - rise * 0.6) * h,
        0,
        (foot + 0.18) * h
      );
      g.addColorStop(0, color("teal", light + 0.2, 0.55));
      g.addColorStop(1, color("blue", light - 0.06, 0.6));
      c.fillStyle = g;
      c.fill();
    }
  },
  moves: [
    {
      way: "drift",
      paint: (p) =>
        curtain(p, 0.5, 0.44, 57, ["teal", "teal"], 1.3, p.day ? 0.4 : 0.92),
    },
    {
      way: "back",
      paint: (p) =>
        curtain(
          p,
          0.36,
          0.44,
          83,
          ["purple", "agent"],
          1.3,
          p.day ? 0.4 : 0.92
        ),
    },
  ],
};
