import { bank, glow, wash } from "./paint";
import type { Paint, Scene } from "./paint";

/** The dunes from the far ones to the near: where each one's top is, how far it falls to each side, and how light its two faces are. */
const DUNES = [
  { x: 0.2, y: 0.5, left: 0.42, right: 0.5, lit: 0.68, shade: 0.52 },
  { x: 0.78, y: 0.46, left: 0.5, right: 0.4, lit: 0.66, shade: 0.48 },
  { x: 0.47, y: 0.58, left: 0.52, right: 0.62, lit: 0.62, shade: 0.38 },
  { x: 0.96, y: 0.64, left: 0.66, right: 0.4, lit: 0.56, shade: 0.3 },
  { x: 0.1, y: 0.72, left: 0.5, right: 0.8, lit: 0.5, shade: 0.24 },
  { x: 0.66, y: 0.86, left: 0.8, right: 0.7, lit: 0.42, shade: 0.18 },
] as const;

/** One dune: the wind's long slope lit, the slip behind its edge in shade, the edge itself running down toward you in a slow S. */
function dune(p: Paint, d: (typeof DUNES)[number]) {
  const { c, w, h, color } = p;
  const at = (x: number, y: number) => [x * w, y * h] as const;
  const foot = 1.1;
  const side = (from: number, to: number) => {
    c.beginPath();
    c.moveTo(...at(from, foot));
    c.lineTo(...at(from, d.y + 0.26));
    c.bezierCurveTo(
      ...at(from + (d.x - from) * 0.45, d.y + 0.2),
      ...at(d.x - (d.x - from) * 0.2, d.y + 0.01),
      ...at(d.x, d.y)
    );
    c.bezierCurveTo(
      ...at(d.x + (to - d.x) * 0.2, d.y + 0.05),
      ...at(d.x + (to - d.x) * 0.5, d.y + 0.21),
      ...at(to, d.y + 0.27)
    );
    c.lineTo(...at(to, foot));
    c.closePath();
  };
  side(d.x - d.left, d.x + d.right);
  const lit = c.createLinearGradient(0, d.y * h, 0, (d.y + 0.42) * h);
  lit.addColorStop(0, color("agent", d.lit + 0.08, 0.85));
  lit.addColorStop(1, color("purple", d.lit - 0.14, 0.8));
  c.fillStyle = lit;
  c.fill();
  // Its shaded face, from the top down along the edge
  c.save();
  c.clip();
  c.beginPath();
  c.moveTo(...at(d.x, d.y - 0.01));
  c.bezierCurveTo(
    ...at(d.x + 0.035, d.y + 0.1),
    ...at(d.x - 0.09, d.y + 0.17),
    ...at(d.x - 0.02, d.y + 0.27)
  );
  c.bezierCurveTo(
    ...at(d.x + 0.05, d.y + 0.36),
    ...at(d.x - 0.03, d.y + 0.44),
    ...at(d.x - 0.06, foot)
  );
  c.lineTo(...at(d.x + d.right + 0.1, foot));
  c.lineTo(...at(d.x + d.right + 0.1, d.y - 0.01));
  c.closePath();
  const shade = c.createLinearGradient(d.x * w, 0, (d.x + d.right) * w, 0);
  shade.addColorStop(0, color("purple", d.shade, 0.95));
  shade.addColorStop(1, color("purple", d.shade + 0.14, 0.7));
  c.fillStyle = shade;
  c.fill();
  c.restore();
}

/** Dunes one behind the other under a low moon, each with a lit face and a shaded one, sand blown off their tops. */
export const dunes: Scene = {
  paint(p) {
    const { c, w, h, color } = p;
    wash(p, [
      [0, color("accent", 0.3, 0.6)],
      [0.3, color("purple", 0.46, 0.4)],
      [0.56, color("agent", 0.78, 0.75)],
      [1, color("agent", 0.6, 0.6)],
    ]);
    glow(p, 0.62, 0.3, 0.34, [
      color("agent", 0.9, 0.4, 0.8),
      color("purple", 0.7, 0.5, 0.35),
      color("purple", 0.6, 0.5, 0),
    ]);
    c.beginPath();
    c.arc(0.62 * w, 0.27 * h, 0.042 * w, 0, Math.PI * 2);
    c.fillStyle = color("agent", 0.98, 0.15);
    c.fill();
    for (const [n, d] of DUNES.entries()) {
      dune(p, d);
      // The air between one row and the next
      if (n === 1 || n === 3) {
        wash(
          p,
          [
            [0, color("agent", 0.84, 0.35, 0)],
            [0.6, color("agent", 0.84, 0.35, 0.34)],
            [1, color("agent", 0.8, 0.35, 0)],
          ],
          d.y + 0.02,
          d.y + 0.34
        );
      }
    }
  },
  moves: [
    // Shadows of clouds that go over them, and the sand the wind takes along
    {
      way: "drift",
      paint: (p) => bank(p, 0.76, 0.32, ["purple", 0.2, 0.8], 5, 0.62),
    },
    {
      way: "back",
      paint: (p) => bank(p, 0.56, 0.16, ["agent", 0.94, 0.5], 29, 0.9),
    },
  ],
};
