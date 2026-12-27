import { at, bank, fbm, glow, ground, wash } from "./paint";
import type { Paint, Scene } from "./paint";

/** Where the far shore is, and the sun over it. */
const SHORE = 0.56;
const SUN = 0.34;

/** The mountains round it, from the far ones to the near: how high they stand over the shore, how jagged, how light. */
const PEAKS = [
  { high: 0.34, close: 2.1, light: 0.66, seed: 3 },
  { high: 0.25, close: 3.2, light: 0.52, seed: 21 },
  { high: 0.13, close: 5.4, light: 0.36, seed: 47 },
] as const;

/** How far a range stands over the shore at a place: folded, so its tops are sharp and its valleys round. */
const peak = (x: number, r: (typeof PEAKS)[number]) => {
  const fold = 1 - Math.abs(fbm(x * r.close + r.seed) * 2 - 1);
  // Lower where the sun stands, so the light has a gate to come through
  const gate = 1 - 0.55 * Math.exp(-(((x - SUN) / 0.13) ** 2));
  return r.high * (0.25 + 0.75 * fold ** 1.6) * gate;
};

/** A light on the water: thin, level, its ends drawn out. */
function glint({ c, w, h }: Paint, x: number, y: number, wide: number) {
  c.moveTo((x - wide) * w, y * h);
  c.quadraticCurveTo(x * w, (y - 0.0045) * h, (x + wide) * w, y * h);
  c.quadraticCurveTo(x * w, (y + 0.0045) * h, (x - wide) * w, y * h);
}
/** The sun's road over the water toward you, in glints wider the nearer, some of them, by `seed`. */
function road(p: Paint, seed: number, many: number, light: number) {
  p.c.beginPath();
  for (let i = 0; i < many; i++) {
    const near = (i + at(seed + i)) / many;
    const spread = 0.02 + near * 0.16;
    glint(
      p,
      SUN + (at(seed + i + 0.4) - 0.5) * spread * 1.6,
      SHORE + 0.012 + near ** 1.5 * 0.42,
      0.012 + near * 0.07 * (0.4 + at(seed + i + 0.7))
    );
  }
  p.c.fillStyle = p.color("accent", light, 0.35, 0.8);
  p.c.fill();
}

/** Still water between mountains as the light comes: the ranges stand on their heads in it, and the sun lays a road over it to you. */
export const lake: Scene = {
  paint(p) {
    const { c, w, h, color } = p;
    wash(
      p,
      [
        [0, color("accent", 0.4, 0.7)],
        [0.5, color("purple", 0.6, 0.32)],
        [1, color("agent", 0.84, 0.34)],
      ],
      0,
      SHORE
    );
    glow(p, SUN, SHORE - 0.06, 0.4, [
      color("agent", 0.97, 0.25),
      color("agent", 0.86, 0.36, 0.62),
      color("agent", 0.74, 0.34, 0.2),
      color("agent", 0.7, 0.34, 0),
    ]);
    for (const r of PEAKS) {
      ground(p, (x) => SHORE - peak(x, r), 160, SHORE);
      c.fillStyle = color("accent", r.light, 0.62);
      c.fill();
    }
    // The water: the sky's colors again, darker toward you, and each range in it, shorter than it stands
    wash(
      p,
      [
        [0, color("agent", 0.78, 0.35)],
        [0.24, color("purple", 0.56, 0.5)],
        [1, color("accent", 0.26, 0.6)],
      ],
      SHORE,
      1
    );
    for (const r of PEAKS) {
      ground(p, (x) => SHORE + peak(x, r) * 0.82, 160, SHORE);
      c.fillStyle = color("accent", r.light * 0.86, 0.6, 0.72);
      c.fill();
    }
    glow(
      p,
      SUN,
      SHORE + 0.02,
      0.24,
      [color("agent", 0.94, 0.3, 0.75), color("agent", 0.8, 0.4, 0)],
      0.9
    );
    road(p, 5, 34, 0.95);
    // The shore's own line, and the bank you stand on
    wash(
      p,
      [
        [0, color("accent", 0.9, 0.2, 0)],
        [0.5, color("accent", 0.92, 0.25, 0.7)],
        [1, color("accent", 0.9, 0.2, 0)],
      ],
      SHORE - 0.02,
      SHORE + 0.02
    );
    ground(
      p,
      (x) =>
        1.02 - Math.max(0, x - 0.52) ** 1.7 * 0.62 + (fbm(x * 9) - 0.5) * 0.02
    );
    c.fillStyle = color("teal", 0.2, 0.5);
    c.fill();
    c.strokeStyle = color("teal", 0.2, 0.5);
    c.lineCap = "round";
    for (let i = 0; i < 46; i++) {
      const x = 0.62 + at(i + 0.1) * 0.4;
      const foot = 1.04 - Math.max(0, x - 0.52) ** 1.7 * 0.62;
      const tall = 0.1 + at(i + 0.5) * 0.2;
      const lean = (at(i + 0.8) - 0.35) * 0.05;
      c.lineWidth = (0.0016 + at(i + 0.9) * 0.0022) * w;
      c.beginPath();
      c.moveTo(x * w, foot * h);
      c.quadraticCurveTo(
        x * w,
        (foot - tall * 0.6) * h,
        (x + lean) * w,
        (foot - tall) * h
      );
      c.stroke();
    }
  },
  moves: [
    {
      way: "glimmer",
      paint: (p) => {
        road(p, 91, 26, 1);
        glow(
          p,
          SUN,
          SHORE + 0.16,
          0.24,
          [
            p.color("agent", p.day ? 0.16 : 0.98, 0.3, 0.9),
            p.color("agent", p.day ? 0.16 : 0.98, 0.3, 0.4),
            p.color("agent", p.day ? 0.16 : 0.9, 0.3, 0),
          ],
          0.7
        );
      },
    },
    {
      way: "drift",
      paint: (p) => bank(p, SHORE, 0.2, ["accent", 0.94, 0.4], 17, 0.95),
    },
  ],
};
