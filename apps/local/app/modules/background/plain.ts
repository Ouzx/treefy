import { glow, wash } from "./paint";
import type { Paint, Scene } from "./paint";

// Grounds that are no place (ADR-171): dots or lines on the page's own color, sharp whatever the blur is, and soft colors that wander

/** From one dot or line to the next: 28 px of the screen, or in a thumbnail as few as show it. */
const step = ({ w }: Paint) => (w < 400 ? 14 : (28 * w) / screen.width);

/** The page's color, a shade richer toward one corner, so it's a ground and not a blank. */
function paper(p: Paint) {
  wash(p, [
    [0, p.color("accent", p.day ? 0.98 : 0.36, 0.12)],
    [1, p.color("accent", p.day ? 1 : 0.31, 0.1)],
  ]);
  glow(p, 0.82, 0.05, 0.7, [
    p.color("accent", p.day ? 0.9 : 0.5, 0.5, 0.5),
    p.color("accent", p.day ? 0.9 : 0.5, 0.5, 0),
  ]);
}
const ink = (p: Paint) => p.color("accent", p.day ? 0.15 : 1, 0.35, 1);

export const dots: Scene = {
  moves: [],
  paint(p) {
    const { c, w, h } = p;
    paper(p);
    const by = step(p);
    c.beginPath();
    for (let y = by / 2; y < h; y += by) {
      for (let x = by / 2; x < w; x += by) {
        c.moveTo(x + by / 17, y);
        c.arc(x, y, by / 17, 0, Math.PI * 2);
      }
    }
    c.fillStyle = ink(p);
    c.fill();
  },
  sharp: true,
};

export const grid: Scene = {
  moves: [],
  paint(p) {
    const { c, w, h } = p;
    paper(p);
    const by = step(p) * 1.5;
    const wide = Math.max(1, Math.round(by / 42));
    c.fillStyle = p.color("accent", p.day ? 0.2 : 1, 0.3, 0.42);
    // In whole pixels, so every line is as thin as the others
    for (let x = by; x < w; x += by) {
      c.fillRect(Math.round(x), 0, wide, h);
    }
    for (let y = by; y < h; y += by) {
      c.fillRect(0, Math.round(y), w, wide);
    }
  },
  sharp: true,
};

/** A blob: a color with no edge, by day a shade of it. */
const blob = (
  p: Paint,
  token: "accent" | "purple" | "teal" | "agent",
  x: number,
  y: number,
  r: number,
  seen: number
) => {
  const at = (part: number) =>
    p.color(token, p.day ? 0.45 : 0.92, 1, seen * part);
  glow(p, x, y, r, [at(1), at(0.7), at(0.25), at(0)]);
};

export const blobs: Scene = {
  // Each colour by itself, on a way of its own, so they meet and part and are never twice the same
  moves: [
    {
      paint: (p) => blob(p, "accent", 0.3, 0.35, 0.28, 0.8),
      way: "roam",
    },
    {
      paint: (p) => blob(p, "purple", 0.68, 0.6, 0.26, 0.75),
      way: "stray",
    },
    {
      paint: (p) => blob(p, "teal", 0.55, 0.3, 0.2, 0.6),
      way: "back",
    },
  ],
  paint(p) {
    wash(p, [
      [0, p.color("accent", p.day ? 0.97 : 0.26, 0.4)],
      [1, p.color("purple", p.day ? 0.97 : 0.22, 0.4)],
    ]);
    blob(p, "accent", 0.16, 0.2, 0.36, 0.55);
    blob(p, "purple", 0.86, 0.78, 0.38, 0.55);
    blob(p, "teal", 0.62, 0.12, 0.26, 0.4);
    blob(p, "agent", 0.3, 0.95, 0.28, 0.35);
  },
};
