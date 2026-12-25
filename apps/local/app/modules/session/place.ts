/** A box's edges, on screen. */
export type Edges = Pick<DOMRect, "left" | "right" | "top" | "bottom">;

/** From what the note is on, and from the window's edges. */
const GAP = 6;
const EDGE = 8;

/**
 * Where a note's box goes, `w` by `h`, beside what it's `on`, inside the part of the window in sight (over a phone's keyboard): under
 * it, else over it where there's no room, the words it's on never covered while there's room on either side; `up`, the side it's on,
 * kept as it grows.
 */
export function beside(
  on: Edges,
  w: number,
  h: number,
  win: Edges,
  up = on.bottom + GAP + h > win.bottom - EDGE &&
    on.top - GAP - h >= win.top + EDGE
) {
  const within = (at: number, from: number, to: number) =>
    Math.max(from + EDGE, Math.min(at, to - EDGE));
  return {
    x: within(on.left, win.left, win.right - w),
    y: within(up ? on.top - GAP - h : on.bottom + GAP, win.top, win.bottom - h),
    up,
  };
}

/** A note's words that start with "! " are a must-fix, the mark off its words; one already stays one. */
export const mustIn = <T extends { text: string; must?: boolean }>(d: T): T =>
  d.text.startsWith("! ") ? { ...d, must: true, text: d.text.slice(2) } : d;
