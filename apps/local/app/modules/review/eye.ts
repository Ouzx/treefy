/** A pane as it's scrolled, in its own pixels: how high it is, how far down it stands, and how far it goes. */
export interface View {
  high: number;
  top: number;
  most: number;
}

/** How far under the pane's top the title of a node brought there is read, and over its foot the page's last words. */
export const TITLE = 40;
/** How far down the pane you read as you scroll. */
const EYE = 0.22;

const between = (x: number, least: number, most: number) =>
  Math.min(most, Math.max(least, x));

/**
 * The line you read on, down a pane scrolled by hand: a fifth down it, at the title of the first node with the page at its top, and at the
 * page's foot at its end, so each node of its last screen has its turn. Beside it, how much of a scroll it moves by to get there.
 */
function lineOf({ high, top, most }: View): [line: number, pull: number] {
  if (top <= 0) {
    return [TITLE, Infinity];
  }
  if (top >= most - 1) {
    return [high - TITLE, Infinity];
  }
  const span = high - 2 * TITLE;
  // A page with less to scroll than that takes: from its first node to its last, evenly
  if (most < 2 * span) {
    return [TITLE + (span * top) / most, (1.5 * span) / most];
  }
  const near = Math.min(high * EYE, TITLE + top / 4);
  const last = high - TITLE - (most - top) / 2;
  return last > near ? [last, 1 / 2] : [near, 1 / 4];
}

/**
 * Where the line you read on is after a scroll of `by` px, from where it was, `line`, in what was read, `was`, as it stood before the
 * scroll: none yet, at its title. It sets off from there and goes to its place by a share of the scroll, so what's read goes from a node
 * to the next one, the way you scroll, and never jumps: not after a node was picked near the page's end, where it can't come up.
 */
export function eyeAt(
  line: number | undefined,
  by: number,
  was: readonly [top: number, bottom: number] | undefined,
  view: View
) {
  const [to, pull] = lineOf(view);
  if (!was || was[1] <= 0 || was[0] >= view.high) {
    return to;
  }
  const from = between(
    between(line ?? was[0] + TITLE, was[0] + 1, was[1] - 1),
    0,
    view.high
  );
  const far = pull === Infinity ? Infinity : Math.abs(by) * pull;
  return from + between(to - from, -far, far);
}

/** The last of a list whose top is at or over `y`, its tops in order and asked for one at a time, as each is measured; none, the first. */
export function lastAt(n: number, topOf: (i: number) => number, y: number) {
  let [lo, hi] = [0, n - 1];
  while (lo < hi) {
    const mid = Math.ceil((lo + hi) / 2);
    if (topOf(mid) <= y) {
      lo = mid;
    } else {
      hi = mid - 1;
    }
  }
  return lo;
}
