import { at, fbm, glow, ground, wash } from "./paint";
import type { Paint, Scene } from "./paint";

/** Light that falls through the water from one place over it, in shafts that widen as they go down, some of them, by `seed`. */
function shafts(
  { c, w, h, color }: Paint,
  seed: number,
  many: number,
  seen: number,
  light = 0.97
) {
  for (let i = 0; i < many; i++) {
    const x = 0.06 + ((i + at(seed + i) * 0.8) / many) * 0.9;
    const wide = 0.016 + at(seed + i + 0.3) * 0.045;
    const deep = 0.6 + at(seed + i + 0.6) * 0.45;
    // From a sun over the water at 0.62
    const lean = (x - 0.62) * 0.7;
    const g = c.createLinearGradient(0, -0.05 * h, 0, deep * h);
    const own = seen * (0.45 + at(seed + i + 0.9) * 0.55);
    g.addColorStop(0, color("teal", light, 0.4, own));
    g.addColorStop(0.45, color("teal", light - 0.09, 0.6, own * 0.55));
    g.addColorStop(1, color("teal", light - 0.17, 0.7, 0));
    c.fillStyle = g;
    c.beginPath();
    c.moveTo((x - wide * 0.5) * w, -0.05 * h);
    c.lineTo((x + wide * 0.5) * w, -0.05 * h);
    c.lineTo((x + lean + wide * 2.1) * w, deep * h);
    c.lineTo((x + lean - wide * 2.1) * w, deep * h);
    c.closePath();
    c.fill();
  }
}

/** Kelp from the floor up, its blades to either side in turn, all leaning with the same slow water. */
function kelp({ c, w, h }: Paint, x: number, tall: number, seed: number) {
  const parts = 9;
  const lean = (t: number) =>
    Math.sin(t * 3.4 + seed) * 0.02 * t + 0.03 * t * t;
  for (let i = 0; i < parts; i++) {
    const t = i / parts;
    const [px, py] = [(x + lean(t)) * w, (1.04 - tall * t) * h];
    const side = i % 2 ? 1 : -1;
    const long = 0.074 * (1.1 - t * 0.7) * w;
    c.moveTo(px, py + 0.02 * h);
    c.quadraticCurveTo(
      px + side * long * 0.4,
      py - 0.09 * h,
      px + side * long,
      py - 0.12 * h
    );
    c.quadraticCurveTo(
      px + side * long * 0.7,
      py - 0.012 * h,
      px,
      py - 0.03 * h
    );
    const n = (i + 1) / parts;
    const [nx, ny] = [(x + lean(n)) * w, (1.04 - tall * n) * h];
    c.moveTo(px - 0.0018 * w, py);
    c.lineTo(nx - 0.0012 * w, ny);
    c.lineTo(nx + 0.0012 * w, ny);
    c.lineTo(px + 0.0018 * w, py);
  }
}

/** A whale far off, going by: you may look twice. */
function whale({ c, w, h }: Paint, x: number, y: number, long: number) {
  c.save();
  c.translate(x * w, y * h);
  c.rotate(-0.1);
  c.scale(long * w, long * w);
  c.beginPath();
  c.moveTo(-0.5, 0.02);
  c.bezierCurveTo(-0.5, -0.09, -0.3, -0.15, -0.1, -0.14);
  c.bezierCurveTo(0.12, -0.13, 0.28, -0.05, 0.42, -0.03);
  c.bezierCurveTo(0.47, -0.06, 0.52, -0.11, 0.58, -0.12);
  c.bezierCurveTo(0.56, -0.05, 0.53, 0, 0.5, 0.01);
  c.bezierCurveTo(0.53, 0.05, 0.55, 0.09, 0.55, 0.13);
  c.bezierCurveTo(0.49, 0.11, 0.45, 0.06, 0.41, 0.03);
  c.bezierCurveTo(0.26, 0.07, 0.1, 0.12, -0.08, 0.13);
  c.lineTo(-0.02, 0.25);
  c.bezierCurveTo(-0.12, 0.23, -0.2, 0.18, -0.24, 0.12);
  c.bezierCurveTo(-0.4, 0.11, -0.5, 0.09, -0.5, 0.02);
  c.closePath();
  c.restore();
}

/** Under water, looking up a little: the light comes down in shafts, kelp stands at the sides, and it's dark where it's deep. */
export const deep: Scene = {
  paint(p) {
    const { c, color } = p;
    wash(p, [
      [0, color("teal", 0.86, 0.6)],
      [0.2, color("teal", 0.66, 0.75)],
      [0.55, color("blue", 0.42, 0.7)],
      [1, color("blue", 0.16, 0.6)],
    ]);
    glow(
      p,
      0.62,
      -0.04,
      0.46,
      [
        color("teal", 0.99, 0.2),
        color("teal", 0.9, 0.5, 0.7),
        color("teal", 0.7, 0.7, 0),
      ],
      0.8
    );
    whale(p, 0.4, 0.42, 0.36);
    c.fillStyle = color("blue", 0.3, 0.7, 0.75);
    c.fill();
    shafts(p, 3, 8, 0.6);
    // The floor in two rises, then what grows at the sides
    ground(p, (x) => 0.9 + (fbm(x * 3 + 5) - 0.5) * 0.16);
    c.fillStyle = color("blue", 0.27, 0.6);
    c.fill();
    for (const [near, many] of [
      [0, 8],
      [1, 7],
    ] as const) {
      c.beginPath();
      for (let i = 0; i < many; i++) {
        const side = i % 2;
        const off = at(i + near * 20) ** 1.4 * (0.3 - near * 0.1);
        kelp(
          p,
          side ? 1.01 - off : off - 0.01,
          (0.42 + near * 0.22) * (0.6 + at(i + near * 20 + 0.5) * 0.6),
          i + near * 5
        );
      }
      c.fillStyle = color("teal", near ? 0.14 : 0.3, 0.6);
      c.fill();
    }
    ground(p, (x) => 0.99 + (fbm(x * 4 + 40) - 0.5) * 0.12);
    c.fillStyle = color("teal", 0.12, 0.5);
    c.fill();
  },
  moves: [
    { way: "sway", paint: (p) => shafts(p, 71, 6, 1, p.day ? 0.24 : 0.97) },
    {
      way: "rise",
      paint: (p) => {
        // Motes on their way up, large and soft
        for (let i = 0; i < 16; i++) {
          glow(
            p,
            0.08 + at(i + 60) * 0.84,
            0.2 + at(i + 61.5) * 0.75,
            0.012 + at(i + 62.2) * 0.02,
            [
              p.color("teal", p.day ? 0.3 : 0.96, 0.4, 0.7),
              p.color("teal", p.day ? 0.3 : 0.9, 0.5, 0),
            ]
          );
        }
      },
    },
  ],
};
