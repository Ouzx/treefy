// What treefy's own pictures are painted with (scenes.ts): each a place drawn in code from the theme's colors, its light held after
// (tone.ts), so it fits every palette, light and dark

/**
 * One of the theme's tokens at a lightness of the picture's own, 0 to 1; how rich, 1 as it is; how much of it is seen. `blue` is its teal
 * turned to blue, for water and a night sky: the accent may be a warm one, as Kiln's copper is.
 */
export type Color = (
  token: "accent" | "purple" | "teal" | "agent" | "blue",
  light: number,
  rich?: number,
  seen?: number
) => string;

/** A picture under way: its canvas, its size, its colors. Places are parts of its width and height. */
export interface Paint {
  c: CanvasRenderingContext2D;
  w: number;
  h: number;
  color: Color;
  /** On a light theme, where all of it is near white: what moves over it is then a shade, as a light would be lost. */
  day: boolean;
}

/** How a layer goes once the pictures move (background.css): along and back, the other way, swung from its top, brighter and dimmer, up, or round about. */
export type Way =
  | "drift"
  | "back"
  | "sway"
  | "breathe"
  | "glimmer"
  | "rise"
  | "roam"
  | "stray";

/** One of treefy's own pictures: what stands still, and the large soft shapes that move over it where that's asked for, each a layer. */
export interface Scene {
  paint(p: Paint): void;
  /** Made of thin lines, which a blur would leave nothing of: it has none, and as many pixels as the screen. */
  sharp?: true;
  moves: readonly { way: Way; paint(p: Paint): void }[];
}

/** Fills all of it from top to bottom, or, a part, from one height to another. */
export function wash(
  { c, w, h }: Paint,
  stops: readonly [at: number, color: string][],
  from = 0,
  to = 1
) {
  const g = c.createLinearGradient(0, from * h, 0, to * h);
  for (const [y, s] of stops) {
    g.addColorStop(y, s);
  }
  c.fillStyle = g;
  c.fillRect(0, from * h, w, (to - from) * h);
}

/** A light with no edge, `r` of the width across each way, `flat` of that up and down; its stops from its middle out. */
export function glow(
  { c, w, h }: Paint,
  x: number,
  y: number,
  r: number,
  stops: readonly string[],
  flat = 1
) {
  c.save();
  c.translate(x * w, y * h);
  c.scale(1, flat);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, r * w);
  for (const [i, s] of stops.entries()) {
    g.addColorStop(i / (stops.length - 1), s);
  }
  c.fillStyle = g;
  c.fillRect(-r * w, -r * w, 2 * r * w, 2 * r * w);
  c.restore();
}

/** Starts the ground under a line that goes from edge to edge, down past the foot; it's filled by who asked. */
export function ground(
  { c, w, h }: Paint,
  line: (x: number) => number,
  parts = 80,
  foot = 1.2
) {
  c.beginPath();
  c.moveTo(0, h * foot);
  for (let i = 0; i <= parts; i++) {
    c.lineTo((i / parts) * w, line(i / parts) * h);
  }
  c.lineTo(w, h * foot);
  c.closePath();
}

/** A number of 0 to 1 for a place on a line, the same each time. */
export const at = (n: number) => {
  const x = Math.sin(n * 127.1 + 11.7) * 43_758.5453;
  return x - Math.floor(x);
};

/** A line that wanders between 0 and 1, the same each time: four waves, each half as high and twice as quick. */
export function fbm(x: number) {
  let sum = 0;
  for (let i = 0, of = 0.5, y = x; i < 4; i++, of /= 2, y = y * 2 + 17.3) {
    const n = Math.floor(y);
    const t = y - n;
    sum += of * (at(n) + (at(n + 1) - at(n)) * t * t * (3 - 2 * t));
  }
  return sum / 0.9375;
}

/** Columns side by side over the width, in whole pixels: laid over each other, or half on one, their edges would show as stripes. */
export function columns(
  { c, w, h }: Paint,
  column: (x: number) => {
    top: number;
    foot: number;
    stops: readonly [at: number, color: string][];
  }
) {
  const wide = Math.max(2, Math.round(w / 240));
  for (let px = 0; px < w; px += wide) {
    const { top, foot, stops } = column(px / w);
    const g = c.createLinearGradient(0, top * h, 0, foot * h);
    for (const [y, s] of stops) {
      g.addColorStop(y, s);
    }
    c.fillStyle = g;
    c.fillRect(px, top * h, wide, (foot - top) * h);
  }
}

/** A bank of mist, or of a cloud's shadow, as it is by day, that lies at a height: its top wanders, and it's thick here and open there. */
export function bank(
  p: Paint,
  y: number,
  tall: number,
  [token, light, rich]: readonly [Parameters<Color>[0], number, number],
  seed: number,
  seen: number
) {
  columns(p, (x) => {
    const thick = Math.min(1, Math.max(0, fbm(x * 4 + seed) * 4 - 1.45));
    // Low where it's thin, so it ends in a point and never in a wall
    const own = tall * Math.sqrt(thick);
    const color = (part: number) =>
      p.color(
        token,
        p.day ? Math.min(light, 0.12) : light,
        rich,
        (p.day ? 1 : seen) * Math.sqrt(thick) * part
      );
    return {
      foot: y + own * 0.6,
      stops: [
        [0, color(0)],
        [0.3, color(0.6)],
        [0.6, color(1)],
        [1, color(0)],
      ],
      top: y - own * (0.35 + fbm(x * 7 + seed + 9) * 0.9),
    };
  });
}
