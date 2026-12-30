import { n, TALL, WIDE } from "./sheets";
import type { Drawing, Ink } from "./sheets";

// Two sheets of fine lines, one slid over the other (ADR-171): where they nearly meet they make folds that are in neither, and that go
// many times as fast as the sheets do

/** One wave, half the picture's width: a sheet slid by it is as it was, so its way has no seam. */
const WAVE = WIDE / 2;
const PARTS = 24;

/** A line's height at a part of a wave. Each a little on from the one over it, so they gather and part. */
const height = (line: number, lines: number, t: number, turn: number) => {
  const down = line / lines;
  const a = t * Math.PI * 2;
  return (
    -120 +
    down * (TALL + 240) +
    72 * Math.sin(a + turn + down * 5.2) +
    26 * Math.sin(2 * a - turn * 1.7 + down * 8)
  );
};

/** A sheet's lines, from a wave before the picture to a wave past it. */
function lines({ small }: Ink, count: number, turn: number) {
  const all = small ? Math.round(count / 2.6) : count;
  const x = WAVE / PARTS;
  let d = "";
  for (let i = 0; i <= all; i++) {
    const y = (k: number) => height(i, all, k / PARTS, turn);
    d += `M${n(-WAVE - x / 2)} ${n((y(-1) + y(0)) / 2)}`;
    for (let k = -PARTS; k <= PARTS * 3; k++) {
      d += `Q${n(k * x)} ${n(y(k))} ${n((k + 0.5) * x)} ${n((y(k) + y(k + 1)) / 2)}`;
    }
  }
  return d;
}

export const silk: Drawing = {
  sharp: true,
  sheets(ink) {
    const { color, day, small } = ink;
    const sheet = (
      token: "accent" | "purple" | "teal",
      count: number,
      turn: number,
      by: number
    ) => ({
      draw: `<path fill="none" stroke="${color(token, day ? 0.3 : 0.85, 1.4)}" stroke-opacity="${day ? 1 : 0.7}" stroke-width="${small ? 6 : 1.8}" d="${lines(ink, count, turn)}"/>`,
      move: { by, seconds: 200, way: "slide" as const },
    });
    return [
      {
        draw: `<path fill="${color("accent", day ? 0.99 : 0.26, 0.4)}" d="M-400-400H2000V1300H-400Z"/>`,
      },
      sheet("accent", 74, 0, -50),
      sheet("purple", 71, 0.5, 50),
    ];
  },
};
