import type { RefObject } from "preact";
import { useEffect, useRef } from "preact/hooks";

import { zoomOf } from "../../shared/util";
import type { Item } from "./cards";

/**
 * How long the wheel rests between two gestures, in milliseconds: a mouse's notches turned by hand come further apart, a trackpad's
 * stream of small steps and its glide closer.
 */
export const REST = 120;

/** Whether a wheel's step at `at` (ms) jumps, the last one at `last`: the first of a gesture, so a notch is a change and a stream one. */
export const jumps = (last: number | undefined, at: number) =>
  last === undefined || at - last >= REST;

/** A card's header held over the pane's top, in pixels: a change under it is out of sight. */
const HEAD = 44;
/** How far under the pane's held header a change still heads the view: where a landing leaves it, under its card's header. */
const READ = 120;

/**
 * The stop Alt and the wheel goes to, down or up, from a pane's stops (each change of an open card, a folded card whole), each its
 * top and foot under the pane's held header, in the page's pixels: from the one `picked` while it's in sight, the one after or
 * before it; else from the view: past the change heading it, or back to its start when read into its middle; in the lines between
 * two changes, the next below or the one above. None past the ends.
 */
export function wheelTo(
  stops: readonly { top: number; bottom: number }[],
  picked: number,
  down: boolean
) {
  const at = stops.findIndex((s) => s.bottom > HEAD);
  let j: number;
  if (picked >= 0) {
    j = picked + (down ? 1 : -1);
  } else if (at === -1) {
    // Every change above the view
    j = down ? stops.length : stops.length - 1;
  } else if (stops[at]!.top > READ) {
    // Between two changes, or above the first
    j = down ? at : at - 1;
  } else if (down) {
    j = at + 1;
  } else {
    j = stops[at]!.top < HEAD ? at : at - 1;
  }
  return j >= 0 && j < stops.length ? j : undefined;
}

/**
 * Alt and the wheel, or Alt and W or S, in a pane of cards, Review's, Diff's or a step's (round 15): the change after or before the one picked or in view, in
 * `cards` (the list's, each its changes) as the keys walk them, its first change for a folded card; none past the ends. Picked, it
 * lands as a change the keys pick does. A card not drawn yet is a stop too, where `topOf` its place in `cards` says it will be.
 */
export function wheelStop(
  box: Element,
  cards: readonly (readonly Item[])[],
  picked: string | undefined,
  down: boolean,
  topOf?: (card: number) => number
) {
  const z = zoomOf();
  const b = box.getBoundingClientRect();
  // Under the pane's own header held at its top, as the keys' card in view is found; not the Wizard's bar, held at its foot
  const line = Math.max(
    b.top,
    ...[...box.children].flatMap((c) => {
      const r = c.getBoundingClientRect();
      return getComputedStyle(c).position === "sticky" &&
        r.top < (b.top + b.bottom) / 2
        ? [r.bottom]
        : [];
    })
  );
  // Each change's lines in its card, else its folded card; of one drawn twice, where it's read and picked, as an algorithm's card further
  // on shows it too (one.ts#Piece)
  const els = new Map<string | undefined, HTMLElement>();
  for (const e of box.querySelectorAll<HTMLElement>(
    ".chg[data-hunk], .hpart"
  )) {
    if (els.get(e.dataset.hunk)?.contains(e) !== false) {
      els.set(e.dataset.hunk, e);
    }
  }
  // Each change of an open card a stop, a folded card's changes one
  const stops = cards.flatMap((its, k) => {
    const open = its.flatMap((it) => {
      const el = els.get(it.key);
      return el?.classList.contains("hpart")
        ? [{ its: [it], r: el.getBoundingClientRect() }]
        : [];
    });
    const card = els.get(its[0]!.key)?.closest(".chg");
    if (open.length || card) {
      return open.length ? open : [{ its, r: card!.getBoundingClientRect() }];
    }
    // Come up to, one not drawn yet is read from its last
    return topOf
      ? [
          {
            its: down ? its : its.toReversed(),
            r: new DOMRect(0, topOf(k), 0, HEAD * z),
          },
        ]
      : [];
  });
  const at = stops.map(({ r }) => ({
    top: (r.top - line) / z,
    bottom: (r.bottom - line) / z,
  }));
  const sight = (b.bottom - line) / z;
  const i = stops.findIndex((s) => s.its.some((x) => x.key === picked));
  const j = wheelTo(
    at,
    i !== -1 && at[i]!.bottom > HEAD && at[i]!.top < sight ? i : -1,
    down
  );
  return j === undefined ? undefined : stops[j]!.its[0];
}

/**
 * Alt and the wheel over a pane: `step` down or up, once a gesture (jumps), the wheel's own scroll held back. Its listener waits on
 * the page only while Alt is held, so every other wheel scrolls at once; it takes the wheel before the pane's own listeners, so a
 * landing under way isn't ended by the rest of the gesture.
 */
export function useAltWheel(
  pane: RefObject<HTMLElement | null>,
  step: (down: boolean) => void
) {
  const latest = useRef(step);
  latest.current = step;
  useEffect(() => {
    let last: number | undefined;
    const wheel = (e: WheelEvent) => {
      if (!e.altKey || !e.deltaY || !pane.current?.contains(e.target as Node)) {
        return;
      }
      e.preventDefault();
      e.stopPropagation();
      const go = jumps(last, e.timeStamp);
      last = e.timeStamp;
      if (go) {
        latest.current(e.deltaY > 0);
      }
    };
    const opts = { capture: true, passive: false };
    let held = false;
    const hold = (on: boolean) => {
      if (on !== held) {
        held = on;
        if (on) {
          document.addEventListener("wheel", wheel, opts);
        } else {
          document.removeEventListener("wheel", wheel, opts);
        }
      }
    };
    const key = (e: KeyboardEvent) => hold(e.altKey);
    const off = () => hold(false);
    document.addEventListener("keydown", key, true);
    document.addEventListener("keyup", key, true);
    window.addEventListener("blur", off);
    return () => {
      off();
      document.removeEventListener("keydown", key, true);
      document.removeEventListener("keyup", key, true);
      window.removeEventListener("blur", off);
    };
  }, []);
}
