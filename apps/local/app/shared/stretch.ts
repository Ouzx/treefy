/** Each row's top in a list, rows one after another, and the list's height last: row i spans tops[i] to tops[i + 1]. */
export function topsOf(count: number, height: (i: number) => number) {
  const tops = new Float64Array(count + 1);
  for (let i = 0; i < count; i++) {
    tops[i + 1] = tops[i]! + height(i);
  }
  return tops;
}

/** The first row whose bottom is past `y`, by the tops: the row `y` falls in, or the count past the list's end. */
function rowAt(tops: ArrayLike<number>, y: number) {
  let [lo, hi] = [0, tops.length - 1];
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (tops[mid + 1]! > y) {
      hi = mid;
    } else {
      lo = mid + 1;
    }
  }
  return lo;
}

/** The rows a stretch of a list meets, from `from` to `to` down from its top: the first and the one after the last; none past its ends. */
export function rowsIn(
  tops: ArrayLike<number>,
  from: number,
  to: number
): [number, number] {
  const count = tops.length - 1;
  const total = tops[count]!;
  if (to <= 0 || from >= total || to <= from) {
    const at = from >= total ? count : 0;
    return [at, at];
  }
  return [
    rowAt(tops, Math.max(0, from)),
    rowAt(tops, Math.min(to, total) - 1e-6) + 1,
  ];
}

/**
 * How far past its view a list draws rows, either way, in pixels: more than a fast frame scrolls, so a scroll finds its lines drawn
 * in the frame it moves, whichever way it goes, and a turn back too.
 */
export const PAST = 3200;
/** Less than this drawn past the view, either way, and the list draws a new stretch. */
const LEAST = 2100;

/**
 * The stretch of a list to draw for a view of it, both measured down from the list's top: none while the stretch drawn holds the
 * view and LEAST past it each way; else the view and PAST either way, held inside the list. Each new stretch so draws only the rows
 * a scroll brought near, never a burst. A view far from the list draws none of it, and undraws what it drew: an empty stretch at
 * the end the view is past.
 */
export function stretchFor(
  view: [number, number],
  drawn: [number, number] | undefined,
  total: number
): [number, number] | undefined {
  const clamp = (a: number, b: number): [number, number] => {
    const lo = Math.min(total, Math.max(0, a));
    return [lo, Math.max(lo, Math.min(total, b))];
  };
  const [a, b] = clamp(view[0] - LEAST, view[1] + LEAST);
  if (a >= b) {
    return drawn && drawn[0] >= drawn[1] ? undefined : [a, b];
  }
  if (drawn && a >= drawn[0] && b <= drawn[1]) {
    return undefined;
  }
  return clamp(view[0] - PAST, view[1] + PAST);
}
