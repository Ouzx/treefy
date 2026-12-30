import { at } from "./paint";
import { HUB, n, TALL, WIDE } from "./sheets";
import type { Drawing, Ink, Sheet } from "./sheets";

// Rings about one hub, each at its own pace, as in a clock or an old star map (ADR-171)

const X = WIDE * HUB[0];
const Y = TALL * HUB[1];
const TOKENS = ["accent", "purple", "teal", "agent"] as const;

/** A place on a ring, `turn` 0 to 1 round it. */
const place = (r: number, turn: number) => {
  const a = turn * Math.PI * 2;
  return `${n(X + Math.cos(a) * r)} ${n(Y + Math.sin(a) * r)}`;
};
/** A part of a ring, less than all of it. */
const arc = (r: number, from: number, long: number) =>
  `M${place(r, from)}A${n(r)} ${n(r)} 0 ${long > 0.5 ? 1 : 0} 1 ${place(r, from + long)}`;

/** A ring with what it carries: a hair line, two broad arcs, a scale of ticks on every other one, and a bead with its light. */
function ring(ink: Ink, i: number) {
  const { color, day, small } = ink;
  const r = 62 * 1.36 ** i;
  const wide = r * 0.13;
  const light = day ? 0.42 : 0.8;
  const token = TOKENS[i % 4]!;
  const from = at(i);
  const hair = small ? 3.2 : 1.3;
  const bead = place(r, from + 0.93);
  const size = (3.4 + i * 0.75) * (small ? 1.7 : 1);
  const paint = color(token, light, 1.3);
  const circle = (at: number, more: string) =>
    `<circle cx="${n(X)}" cy="${n(Y)}" r="${n(at)}" stroke-opacity=".7" ${more}/>`;
  // A dot is a stroke with round ends and next to no length
  const dot = (across: number, seen: number) =>
    `<path stroke-linecap="round" stroke-width="${n(across)}" stroke-opacity="${seen}" d="M${bead}h.01"/>`;
  const ticks = circle(
    r * 1.085,
    `stroke-width="${n(r * 0.032)}" pathLength="${small ? 60 : 180}" stroke-dasharray="${small ? ".3 .7" : ".14 .86"}"`
  );
  return `<g fill="none" stroke="${paint}">${[
    circle(r, `stroke-width="${hair}"`),
    i % 2 ? ticks : "",
    `<path stroke-width="${n(wide)}" stroke-opacity=".3" d="${arc(r * 0.925, from, 0.3 + at(i + 20) * 0.2)}"/>`,
    `<path stroke-width="${n(wide * 0.4)}" stroke-opacity=".5" d="${arc(r * 0.955, from + 0.6, 0.16)}"/>`,
    ...[8.4, 5.8, 3.8].map((k) => dot(size * k, 0.12)),
    dot(size * 2, 1),
  ].join("")}</g>`;
}

export const orbits: Drawing = {
  sheets(ink) {
    const { color, day } = ink;
    const rings = Array.from({ length: 10 }, (_, i) => ring(ink, i));
    // Two rings a sheet, so five turn: the inner ones soonest, every other one the other way
    const turning = Array.from({ length: 5 }, (_, i): Sheet => ({
      draw: rings[i * 2]! + rings[i * 2 + 1]!,
      move: { by: i % 2 ? -360 : 360, seconds: 180 + i * 120, way: "turn" },
      soft: i * 0.07,
    }));
    const ground = (light: number, r: number) =>
      `<circle cx="${n(X)}" cy="${n(Y)}" r="${r}" fill="${color("accent", light, 0.5)}"/>`;
    return [
      {
        draw: [2400, 1010, 550, 295]
          .map((r, i) => ground(day ? 1 - i * 0.03 : 0.2 + i * 0.06, r))
          .join(""),
      },
      ...turning,
    ];
  },
};
