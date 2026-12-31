import { yourMove } from "./nav";
import { still } from "./still";
import { zoomOf } from "./util";

/**
 * A pane's camera, as a game's: it goes after what's picked on a spring and settles on it; what's picked next bends the way it's on
 * already, never starts it over, so a key held glides. Your own hand on the pane has it at once.
 *
 * A list the keys walk calls `follow(row)` with each row picked. `glide(pane, left)` is the move alone, to a place of the caller's.
 */

/** The spring's pull, a second: on what's picked within a quarter of one, never past it (critically damped). */
const PULL = 20;
/** The share of what's left the camera sets off with from rest, so a press shows in its first frame. */
const KICK = 0.6;
/** Further than this many panes, it cuts to half a pane away and glides in from there: you see which way you went, not all of it. */
const FAR = 1.25;

/**
 * The spring: with `left` px to go at `v` px a second, both after `ms` more. It's worked out whole, not a step at a time, so a late frame
 * lands where the frames it stood for would have.
 */
export function spring(left: number, v: number, ms: number) {
  const t = ms / 1000;
  const b = PULL * left - v;
  const fade = Math.exp(-PULL * t);
  return {
    left: (left + b * t) * fade,
    v: (v + PULL * b * t) * fade,
  };
}

/** How far down a list, 0 to 1, the pick goes on the way it's walked before the camera comes after it. */
const EDGE = 0.62;
/** Where it's brought to on that way: more of what's ahead in sight than of what's behind. */
const AHEAD = 0.4;

/**
 * Where a list's camera wants the pick, 0 at the pane's top to 1 at its foot, or nothing where it's fine: a calm middle where it moves
 * and the view doesn't. `at` is where it is, `way` how it was walked there, 1 down and -1 up; `going`, the way the camera is on.
 */
export function wanted(at: number, way: 1 | -1, going?: 1 | -1) {
  const share = (w: 1 | -1) => (w === 1 ? AHEAD : 1 - AHEAD);
  // The walk up is the walk down, upside down
  const along = way === 1 ? at : 1 - at;
  if (along > EDGE || along < 1 - EDGE - 0.2) {
    return { way, to: share(way) };
  }
  // Under way it stays with the pick, and turned back within the calm it settles as it meant to
  return going && { way: going, to: share(going) };
}

/**
 * How far a tree is scrolled sideways, `now` px, for a row's words from `from` to `to` px in, in a pane `wide` px: as it is while
 * they're in sight; else home where they fit there, or in by what shows them whole with room for what hangs deeper.
 */
export function across(from: number, to: number, wide: number, now: number) {
  if (from >= now && to <= now + wide) {
    return now;
  }
  return to <= wide ? 0 : Math.max(0, Math.min(from - 24, to - wide * 0.75));
}

/** The pane an element scrolls in: its nearest ancestor that scrolls up and down. */
export function scrollerOf(el: Element | null | undefined) {
  let box = el?.parentElement;
  while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) {
    box = box.parentElement;
  }
  return box ?? undefined;
}

/** What a move has left, in the pane's own pixels, measured as it's asked; nothing once what it goes to is gone. */
type Left = () => { x?: number; y: number } | undefined;
interface Move {
  left: Left;
  cut: boolean;
  /** Its speed down and across, in px a second. */
  v: number;
  vx: number;
  /** Where it last left the pane, and what it had left there. */
  top: number;
  rest: number;
  at: number;
  /** Frames in a row it has been there, and when it first was. */
  calm: number;
  there?: number;
  /** Whether you did something since it was last sent somewhere. */
  yours: () => boolean;
  end: () => void;
}
const moves = new WeakMap<Element, Move>();
/** Where the app itself last put a pane, so a scroll that tells of it is no hand's; and where each pane last told it stood. */
const put = new WeakMap<Element, number>();
const told = new WeakMap<Element, number>();
/** Whether a pane went up from `from` because what it shows got shorter: it stands at its new foot, where no one scrolling up is. */
const cutShort = (box: Element, from: number) =>
  box.scrollTop < from &&
  box.scrollTop >= box.scrollHeight - box.clientHeight - 1;

/** Whether a pane is on its way to what was picked in it. */
export const gliding = (box: Element) => moves.has(box);
/** Says the app itself has just scrolled a pane, no hand. */
export const placed = (box: Element) => void put.set(box, box.scrollTop);
/**
 * Whether a pane that tells of a scroll was scrolled by a hand: not by the app, on its way or where it put the pane, nor by what it shows
 * getting shorter. Asked at each scroll it tells of, once.
 */
export function byHand(box: Element) {
  const at = put.get(box);
  const was = told.get(box) ?? 0;
  told.set(box, box.scrollTop);
  if (
    gliding(box) ||
    (at !== undefined && Math.abs(at - box.scrollTop) < 1) ||
    cutShort(box, was)
  ) {
    return false;
  }
  put.delete(box);
  return true;
}
/** Ends a pane's move where it is: another takes over. */
export const letGo = (box: Element) => moves.get(box)?.end();

/** What your own scrolling starts with. */
export const YOURS = ["wheel", "pointerdown", "touchstart"] as const;

/**
 * Moves a pane till nothing is `left`: on the spring, or at once (`cut`, and where less motion is asked for). What's left is measured
 * again each frame, and a few frames after it's there, as cards and rows near the view are drawn on the way at other heights than
 * guessed. A wheel, a finger or a press on the pane ends it, as does any scroll that isn't its own.
 */
export function glide(box: Element, left: Left, cut = false) {
  const was = moves.get(box);
  if (was) {
    was.left = left;
    was.cut = cut;
    was.calm = 0;
    was.there = undefined;
    was.yours = yourMove();
    return set(box, was);
  }
  const stop = new AbortController();
  const m: Move = {
    left,
    cut,
    v: 0,
    vx: 0,
    top: box.scrollTop,
    rest: Number.NaN,
    at: 0,
    calm: 0,
    yours: yourMove(),
    end: () => {
      stop.abort();
      moves.delete(box);
      placed(box);
    },
  };
  moves.set(box, m);
  for (const t of YOURS) {
    box.addEventListener(t, m.end, { passive: true, signal: stop.signal });
  }
  set(box, m);
  requestAnimationFrame((now) => step(box, m, now));
}
/**
 * Sets a move off: a cut at once; a glide once all this press changes is on the page, still before it's painted, as the card it checks
 * folds after its page is drawn, and a camera sent by how tall that was goes a screen too far and comes back.
 */
function set(box: Element, m: Move) {
  if (m.cut || still()) {
    return start(box, m);
  }
  queueMicrotask(() => moves.get(box) === m && start(box, m));
}

/** What a pane can still scroll of what's left, down and across. */
const within = (box: Element, { x = 0, y }: { x?: number; y: number }) => {
  const cut = (by: number, at: number, most: number) =>
    Math.min(Math.max(by, -at), Math.max(0, most - at));
  return {
    x: x && cut(x, box.scrollLeft, box.scrollWidth - box.clientWidth),
    y: cut(y, box.scrollTop, box.scrollHeight - box.clientHeight),
  };
};

/** The first of a move, before anything is drawn: a cut whole, a far way but its last half pane, and a push from rest. */
function start(box: Element, m: Move) {
  const to = m.left();
  if (!to) {
    return m.end();
  }
  const { x, y } = within(box, to);
  const half = box.clientHeight / 2;
  if (m.cut || still()) {
    box.scrollBy({ top: y, left: x, behavior: "instant" });
    m.v = 0;
    m.vx = 0;
  } else if (Math.abs(y) > box.clientHeight * FAR) {
    box.scrollBy({ top: y - Math.sign(y) * half, behavior: "instant" });
    m.v = Math.sign(y) * half * PULL * KICK;
  } else {
    m.v ||= y * PULL * KICK;
    m.vx ||= x * PULL * KICK;
  }
  m.top = box.scrollTop;
  m.rest = Number.NaN;
}

/** Part of a pixel scrolls nothing: a move goes at least one, till it's there. */
const px = (left: number, by: number) =>
  Math.abs(left) <= 1 ? left : Math.sign(by) * Math.max(1, Math.abs(by));

function step(box: Element, m: Move, now: number) {
  if (moves.get(box) !== m) {
    return;
  }
  const to = m.left();
  if (!to) {
    return m.end();
  }
  const { x, y } = within(box, to);
  // Moved since, and what it goes to moved with it: a scroll of another hand's. The browser holding what's in view as something over it is
  // drawn moves the pane alone, and now and then as far as what it goes to moved: no hand's either while you did nothing. What the app
  // itself scrolls lets go of the move first (letGo)
  const by = box.scrollTop - m.top;
  if (
    m.yours() &&
    Math.abs(by) > 1 &&
    !cutShort(box, m.top) &&
    Math.abs(to.y - (m.rest - by)) < Math.abs(to.y - m.rest)
  ) {
    return m.end();
  }
  // A frame is a sixtieth where the clock says nothing passed, as the first's does
  const ms = Math.min(50, (m.at && now - m.at) || 16);
  m.at = now;
  if (Math.abs(y) < 1 && Math.abs(x) < 1) {
    m.calm += 1;
    m.there ??= now;
    m.v = 0;
    m.vx = 0;
  } else {
    m.calm = 0;
    const [down, side] = [spring(y, m.v, ms), spring(x, m.vx, ms)];
    const all = m.cut || still() || m.there !== undefined;
    [m.v, m.vx] = all ? [0, 0] : [down.v, side.v];
    box.scrollBy({
      top: all ? y : px(y, y - down.left),
      left: all ? x : px(x, x - side.left),
      behavior: "instant",
    });
  }
  m.rest = to.y - (box.scrollTop - m.top - by);
  m.top = box.scrollTop;
  if (m.calm > 3 || (m.there !== undefined && now - m.there > 1000)) {
    return m.end();
  }
  requestAnimationFrame((next) => step(box, m, next));
}

/** Where a list's pick last was, down its rows, and the way its camera goes. */
const walked = new WeakMap<Element, { down: number; way: 1 | -1 }>();

/**
 * Brings a list's row picked where you see what comes next (wanted), its pane gliding after it, or there at once as the list opens; one
 * the pointer is on stays under it. Sideways too its words, where a tree is so deep that they're out of sight (across): a row's
 * `[data-words]`, whose end is under what sticks at the row's end.
 */
export function follow(row: Element | null | undefined) {
  const box = scrollerOf(row);
  if (!row || !box) {
    return;
  }
  const words = row.querySelector<HTMLElement>("[data-words]");
  const z = zoomOf();
  /** How far down the pane the row's middle is. */
  const middle = () => {
    const r = row.getBoundingClientRect();
    return ((r.top + r.bottom) / 2 - box.getBoundingClientRect().top) / z;
  };
  const mid = middle();
  const high = box.clientHeight;
  const edge = box.getBoundingClientRect().left / z - box.scrollLeft;
  const w = words?.getBoundingClientRect();
  const end = words?.nextElementSibling?.getBoundingClientRect().width ?? 0;
  const side = w
    ? across(
        w.left / z - edge,
        w.right / z - edge,
        box.clientWidth - end / z,
        box.scrollLeft
      )
    : box.scrollLeft;
  const down = box.scrollTop + mid;
  const was = walked.get(box);
  const way = !was || down >= was.down ? 1 : -1;
  // Under the pointer, or in sight as the list opens, it's fine where it is
  const to =
    row.matches(":hover") || (!was && mid > 0 && mid < high * 0.9)
      ? undefined
      : wanted(mid / high, way, gliding(box) ? was?.way : undefined);
  walked.set(box, { down, way: to?.way ?? way });
  if (to || side !== box.scrollLeft) {
    glide(
      box,
      () =>
        row.isConnected
          ? { x: side - box.scrollLeft, y: to ? middle() - to.to * high : 0 }
          : undefined,
      !was
    );
  }
}
