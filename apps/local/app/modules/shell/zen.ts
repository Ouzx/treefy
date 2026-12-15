import { signal } from "@preact/signals";

import { takesText } from "../../shared/keys";

/** How far a run down a page's main area goes before auto zen folds the bars away, and a run up before it brings them back, in pixels. */
export const DOWN = 48;
export const UP = 12;

/** Where a main area last stood, and how far it moved since the way last turned: down positive, up negative. */
export interface Run {
  top: number;
  run: number;
}

/**
 * Auto zen's rule (ADR-120): a page's main area scrolled to `top`, from where it last stood (`last`), gives whether the bars are
 * folded away. At the top they show, however it got there. Otherwise only a scroll an input made (`user`) turns them, and never
 * while a field takes what you type: a run of DOWN down folds them, a run of UP up brings them back.
 */
export function zenStep(
  zen: boolean,
  last: Run,
  top: number,
  { user, typing }: { user: boolean; typing: boolean }
): { zen: boolean; at: Run } {
  const dy = top - last.top;
  const run =
    dy === 0
      ? last.run
      : Math.sign(dy) === Math.sign(last.run)
        ? last.run + dy
        : dy;
  const at = { top, run };
  if (top <= 0) {
    return { zen: false, at };
  }
  if (!user || typing) {
    return { zen, at };
  }
  return { zen: run >= DOWN ? true : run <= -UP ? false : zen, at };
}

/** The top bar and the tabs folded away: by its key, the box, or auto zen; never kept past a reload. */
export const zen = signal(false);

/** A page's main scrolling area, what you read: Review's and Diff's cards, the Wizard's, a file in Files, a doc in Docs. */
const MAIN = ".chgpane, .vbody, .wmain, .docpanel";

/** How long after a wheel, a key, a touch or a drag a scroll still counts as yours, a smooth scroll's length. */
const LATE = 800;

/** How long the bars take to slide, with a margin: the token's 250 ms. */
const SLIDE = 400;

/**
 * Auto zen on the page, while `on()` (its setting): each scroll of a main area through zenStep. Either way, the pointer at the
 * window's top edge, or the focus moving into the bars, brings them back. Gives the way to stop it.
 */
export function watchZen(on: () => boolean) {
  const runs = new WeakMap<Element, Run>();
  let input = Number.NEGATIVE_INFINITY;
  const user = () => void (input = performance.now());
  // While the bars slide, the page's height changes under the scroll, and a scroll near the foot comes back clamped: no turn then
  let still = 0;
  const unsee = zen.subscribe(() => void (still = performance.now() + SLIDE));
  // Each main area's place kept as it scrolls, the setting on or off; one never scrolled is at its top, where every one starts
  const scroll = (e: Event) => {
    const el = e.target;
    if (!(el instanceof Element) || !el.matches(MAIN)) {
      return;
    }
    const r = zenStep(
      zen.value,
      runs.get(el) ?? { top: 0, run: 0 },
      el.scrollTop,
      {
        user: performance.now() - input < LATE && performance.now() >= still,
        typing: takesText(document.activeElement),
      }
    );
    runs.set(el, r.at);
    if (on()) {
      zen.value = r.zen;
    }
  };
  const move = (e: PointerEvent) => {
    if (e.buttons) {
      user();
    }
    if (zen.value && e.clientY <= 4) {
      zen.value = false;
    }
  };
  const stop = new AbortController();
  const opts = { capture: true, passive: true, signal: stop.signal };
  document.addEventListener("scroll", scroll, opts);
  for (const t of ["wheel", "touchmove", "keydown", "pointerdown"]) {
    document.addEventListener(t, user, opts);
  }
  document.addEventListener("pointermove", move, opts);
  // Tab into the bars brings them back, so a focused control is never out of sight
  document.addEventListener(
    "focusin",
    (e) => {
      if (zen.value && (e.target as Element).closest?.(".topbar")) {
        zen.value = false;
      }
    },
    opts
  );
  return () => (stop.abort(), unsee());
}
