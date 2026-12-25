import type { ComponentChildren } from "preact";
import { useEffect, useRef, useState } from "preact/hooks";

/**
 * A long list drawn from the item at `at` outward, `first` of it at once and `step` more each way a frame, so the frame that shows it
 * costs what a short one's does: gives the range drawn now. It starts over as `of` changes, with all of it drawn where `of` is
 * undefined; an item at `at` is always in the range, wherever that goes meanwhile.
 */
export function useGrow(
  count: number,
  at: number,
  of: unknown,
  { first, step }: { first: number; step: number }
): [from: number, to: number] {
  const now = useRef<{ of: unknown; from: number; to: number }>(undefined);
  const [, redraw] = useState(0);
  if (!now.current || now.current.of !== of) {
    const from = Math.max(0, Math.min(at, count) - Math.floor(first / 2));
    now.current =
      of === undefined
        ? { of, from: 0, to: Infinity }
        : { of, from, to: from + first };
  }
  const range = now.current;
  if (at >= 0) {
    range.from = Math.min(range.from, at);
    range.to = Math.max(range.to, at + 1);
  }
  const more = range.from > 0 || range.to < count;
  useEffect(() => {
    if (!more) {
      return;
    }
    const f = requestAnimationFrame(() => {
      range.from = Math.max(0, range.from - step);
      range.to += step;
      redraw((n) => n + 1);
    });
    return () => cancelAnimationFrame(f);
  });
  return [range.from, Math.min(count, range.to)];
}

/** A stretch of a long list, drawn by itself: what's around it isn't drawn again as it grows. */
export function Grow({
  count,
  at,
  of,
  first,
  step,
  children,
}: {
  count: number;
  at: number;
  of: unknown;
  first: number;
  step: number;
  children: (from: number, to: number) => ComponentChildren;
}) {
  const range = useGrow(count, at, of, { first, step });
  return <>{children(...range)}</>;
}
