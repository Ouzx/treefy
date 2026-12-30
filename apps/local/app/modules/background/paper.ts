import { n, TALL, WIDE } from "./sheets";
import type { Drawing, Ink } from "./sheets";

// Sheets of paper, two holes cut in each, one over another down to a light at the bottom (ADR-171)

/** From the sheet nearest you to the deepest, but the bottom one. */
const SHEETS = 6;

/** The two holes, in the picture's own parts: at its sides, as a page lies over its middle; far enough apart that they never meet. */
const HOLES = [
  { down: 0.36, long: 350, seed: 2.1, tall: 330, x: 0.09 },
  { down: 0.6, long: 510, seed: 0, tall: 420, x: 0.83 },
];

/** A hole's edge: round about a middle, out and in by a few slow waves that change a little from sheet to sheet, so each follows the one over it. */
function edgeOf(
  { down, long, seed, tall, x: over }: (typeof HOLES)[number],
  depth: number
) {
  const size = 1 - depth * 0.135;
  const x = WIDE * (over + depth * 0.008);
  const y = TALL * (down - depth * 0.012);
  const at = (i: number) => {
    const a = (i / 72) * Math.PI * 2;
    const r =
      size *
      (1 +
        0.17 * Math.sin(2 * a + seed + 0.6 + depth * 0.28) +
        0.13 * Math.sin(3 * a - seed - 1.1 + depth * 0.4) +
        0.05 * Math.sin(5 * a + 2 - depth * 0.7));
    return [x + Math.cos(a) * r * long, y + Math.sin(a) * r * tall] as const;
  };
  // Through the middles between its points, each point the bend's own: no corner anywhere
  const mid = (i: number) => {
    const [a, b] = [at(i), at(i + 1)];
    return `${n((a[0] + b[0]) / 2)} ${n((a[1] + b[1]) / 2)}`;
  };
  let d = `M${mid(0)}`;
  for (let i = 1; i <= 72; i++) {
    const [px, py] = at(i);
    d += `Q${n(px)} ${n(py)} ${mid(i)}`;
  }
  return `${d}Z`;
}

/** A sheet's color: at night darker the nearer it is, as its light is under it; by day the other way, white on top. */
function paper({ color, day }: Ink, depth: number) {
  const part = depth / SHEETS;
  const token = part < 0.4 ? "accent" : part < 0.8 ? "purple" : "teal";
  return day
    ? color(token, 1 - part * 0.5, 0.4 + part * 1.2)
    : color(token, 0.2 + part * 0.5, 0.4 + part * 0.6);
}

/** The shadow a sheet lets fall on the one under it: its edge, a little lower, in wide strokes over each other, the widest seen least. By day not the darkest there may be, as strokes laid over each other round down. */
const shadow = (edge: string, ink: Ink) =>
  `<g transform="translate(-7 13)" fill="none" stroke="${ink.day ? ink.color("accent", 0.2, 0.6) : "#000"}" stroke-opacity="${ink.day ? 0.13 : 0.085}">${Array.from(
    { length: 9 },
    (_, i) => `<path d="${edge}" stroke-width="${6 + i * 9}"/>`
  ).join("")}</g>`;

export const paperCut: Drawing = {
  sheets: (ink) => [
    {
      draw: `<path fill="${paper(ink, SHEETS)}" d="M-400-400H2000V1300H-400Z"/>`,
    },
    ...Array.from({ length: SHEETS }, (_, i) => {
      const depth = SHEETS - 1 - i;
      const edge = HOLES.map((h) => edgeOf(h, depth)).join("");
      return {
        draw: `${shadow(edge, ink)}<path fill="${paper(ink, depth)}" fill-rule="evenodd" d="M-400-400H2000V1300H-400Z${edge}"/><path fill="none" stroke="${ink.color("accent", ink.day ? 1 : 0.8, 1)}" stroke-opacity=".4" stroke-width="1.2" d="${edge}"/>`,
        // The nearer, the farther it goes: they go as one, as things do when you lean
        move: {
          by: 0.4 + (SHEETS - depth) * 0.34,
          seconds: 64,
          way: "lean" as const,
        },
        soft: (depth / SHEETS) * 0.5,
      };
    }),
  ],
};
