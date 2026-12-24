import { signal } from "@preact/signals";

import { aim, zoomOf } from "./util";

/**
 * Zen's slide (modules/shell/zen.ts#slide): the page it moves, each box of it that moves within the last; how far down from
 * where its layout puts it what's in the last stands as it starts and as it ends, in the page's pixels; how long, and its easing.
 */
export interface Slide {
  page: Element[];
  from: number;
  to: number;
  ms: number;
  easing: string;
}
/**
 * Zen's slide under way, moving the page by a transform on the compositor, where no scroll or resize says so: what holds its place in
 * the window, as the minimap's foot does, moves with it, in step.
 */
export const sliding = signal<Slide | undefined>(undefined);

/**
 * Holds what's under a card in place on screen while the card folds, for `ms` and a little more, when the card's top is above the
 * view: you read to its end and checked it, and the card after it stays before you instead of the fold pulling it up out of view.
 */
export function keepBelow(el: HTMLElement | null, ms: number) {
  const next = el?.nextElementSibling;
  const box = scrollerOf(el);
  if (
    !el ||
    !next ||
    !box ||
    el.getBoundingClientRect().top >= box.getBoundingClientRect().top
  ) {
    return;
  }
  const y = next.getBoundingClientRect().top;
  const end = performance.now() + ms + 100;
  const hold = () => {
    box.scrollTop += next.getBoundingClientRect().top - y;
    if (performance.now() < end) {
      requestAnimationFrame(hold);
    }
  };
  requestAnimationFrame(hold);
}

/**
 * Holds what you read in a pane where it is while `row`, pressed, opens its lines, until they're drawn (the file read first) or a
 * hand of yours scrolls: lines opened `up`, above it, push nothing after them out of view, lines opened below open under it.
 */
export function holdView(
  pane: Element | null | undefined,
  row: Element,
  up: boolean,
  ms = 1500
) {
  if (!pane) {
    return;
  }
  // Under the header held over the view: a card's own, once it moved from the card's top; every other sits where its card does
  const top = Math.max(
    pane.getBoundingClientRect().top,
    ...[...pane.querySelectorAll(".ch")].flatMap((h) => {
      const { top, bottom } = h.getBoundingClientRect();
      return top > h.parentElement!.getBoundingClientRect().top + 2
        ? [bottom]
        : [];
    })
  );
  // The first line or row in view that stays as the pressed one goes; opening up, the first after it, as the new lines come before that
  const el = [...pane.querySelectorAll<HTMLElement>(".cl, .cmore")].find(
    (e) =>
      e !== row &&
      e.getBoundingClientRect().bottom > top + 1 &&
      (!up || row.compareDocumentPosition(e) & Node.DOCUMENT_POSITION_FOLLOWING)
  );
  if (!el) {
    return;
  }
  const y = el.getBoundingClientRect().top;
  const end = performance.now() + ms;
  let on = true;
  const stop = () => (on = false);
  pane.addEventListener("wheel", stop, { once: true, passive: true });
  pane.addEventListener("pointerdown", stop, { once: true, passive: true });
  // The pane moved and the line with it: another hand scrolled (a wheel, the keys), which ends the hold; the pane moved and the line
  // stayed: the browser's own anchoring held it
  let was = pane.scrollTop;
  const hold = () => {
    if (!on || !el.isConnected) {
      return;
    }
    const d = el.getBoundingClientRect().top - y;
    if (Math.abs(pane.scrollTop - was) > 1 && Math.abs(d) > 0.5) {
      stop();
      return;
    }
    if (Math.abs(d) > 0.5) {
      pane.scrollTop += d;
    }
    was = pane.scrollTop;
    if (performance.now() < end) {
      requestAnimationFrame(hold);
    } else {
      pane.removeEventListener("wheel", stop);
      pane.removeEventListener("pointerdown", stop);
    }
  };
  requestAnimationFrame(hold);
}

/**
 * Where a card picked lands, for reveal: at its top; a card whose change picked (its part keyed `key`, else its first) would still be
 * out of view there, as a file read whole is past its first screen, at that change, under the card's header held over it, so a long
 * file opens on what to read.
 */
function landing(
  card: Element | null | undefined,
  key?: string
): [Element | null | undefined, number] {
  const box = scrollerOf(card);
  const head = card?.querySelector(".ch")?.getBoundingClientRect();
  const parts = [...(card?.querySelectorAll<HTMLElement>(".hpart") ?? [])];
  const part = parts.find((p) => p.dataset.hunk === key) ?? parts[0];
  if (!card || !box || !head || !part) {
    return [card, 0];
  }
  const below =
    part.getBoundingClientRect().top - card.getBoundingClientRect().top;
  return below > box.getBoundingClientRect().height / 2
    ? [part, head.height]
    : [card, 0];
}

/** The pane an element scrolls in: its nearest ancestor that scrolls up and down. */
export function scrollerOf(el: Element | null | undefined) {
  let box = el?.parentElement;
  while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) {
    box = box.parentElement;
  }
  return box ?? undefined;
}

/** Whether the person asked for less motion: a scroll is a jump then. */
export const still = () =>
  matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Each pane's reveal under way: a newer one there, or your own scrolling, ends its corrections. */
const revealing = new WeakMap<Element, object>();
/** What your own scrolling starts with. */
const yours = ["wheel", "pointerdown", "touchstart"] as const;
/** The card picked waiting for its file to land again (revealCard), let go of. */
let waiting: (() => void) | undefined;
/** Ends a pane's reveal under way: a move of the pane's own, as the arrows' or back to its top, takes over. */
export const unreveal = (box: Element) => {
  revealing.delete(box);
  waiting?.();
};

/**
 * Brings what the keys picked into view, under its pane's held header with room above it (shared/util.ts#aim): `top` always puts it
 * there (a card, read from its top); else only when it's out of view (a tree's row, its parents still in sight). A short move eases,
 * a far one jumps, as does any with `jump`. Cards out of sight are laid out at an estimated height (content-visibility) until they
 * come near, so the place measured before the move can be off once they're drawn: it's measured again each frame after (an eased
 * move once it ends), and set right at once, until it holds a few frames; the pane scrolled by you or another hand meanwhile is
 * left to it. Whether it was out of view.
 */
export function reveal(
  el: Element | null | undefined,
  top: boolean,
  jump = false,
  /** Room left above it, in the page's pixels on screen: a card's own header held over the change it lands on. */
  under = 0
) {
  const box = scrollerOf(el);
  if (!el || !box) {
    return false;
  }
  const measure = () => {
    const b = box.getBoundingClientRect();
    // The pane's own header, held at its top, and its foot, held at its bottom (the Wizard's buttons), hide what scrolls under them
    const held = [...box.children].flatMap((c) => {
      const s = getComputedStyle(c);
      return s.position === "sticky"
        ? [{ s, r: c.getBoundingClientRect() }]
        : [];
    });
    return aim(
      el.getBoundingClientRect(),
      {
        top:
          Math.max(
            b.top,
            ...held.filter((h) => h.s.top !== "auto").map((h) => h.r.bottom)
          ) + under,
        bottom: Math.min(
          b.bottom,
          ...held
            .filter((h) => h.s.top === "auto" && h.s.bottom !== "auto")
            .map((h) => h.r.top)
        ),
      },
      top
    );
  };
  // Measured on screen, scrolled in the page's own pixels: the app's size zooms the one and not the other
  const go = (by: number, ease: boolean) =>
    box.scrollBy({
      top: by / zoomOf(),
      behavior: ease && !jump && !still() ? "smooth" : "auto",
    });
  const first = measure();
  const eased = !!first.by && first.ease && !jump && !still();
  if (first.by) {
    go(first.by, first.ease);
  }
  const run = {};
  revealing.set(box, run);
  const off = () => revealing.get(box) === run && revealing.delete(box);
  for (const t of yours) {
    box.addEventListener(t, off, { once: true, passive: true });
  }
  let end = 0;
  let was = 0;
  let calm = 0;
  const done = () => {
    off();
    for (const t of yours) {
      box.removeEventListener(t, off);
    }
  };
  const settle = () => {
    if (revealing.get(box) !== run || !el.isConnected || calm >= 3) {
      return done();
    }
    const at = box.scrollTop;
    const now = measure();
    const by = top || !now.seen ? now.by : 0;
    const most = box.scrollHeight - box.clientHeight;
    // The pane moved by another hand (back and forward putting it where you left it) leaves it theirs; the browser holding what's on
    // screen as what's above it is drawn keeps it where it should be
    if ((at !== was && by) || performance.now() > end) {
      return done();
    }
    if (by && !(by < 0 ? at <= 0 : at >= most - 1)) {
      calm = 0;
      go(by, false);
    } else {
      calm += 1;
    }
    was = box.scrollTop;
    requestAnimationFrame(settle);
  };
  // An eased move is left to finish first
  let started = false;
  const start = () => {
    if (!started) {
      started = true;
      was = box.scrollTop;
      end = performance.now() + 1000;
      requestAnimationFrame(settle);
    }
  };
  if (eased) {
    box.addEventListener("scrollend", start, { once: true });
    setTimeout(start, 800);
  } else {
    start();
  }
  return !first.seen;
}

const pressedAt = new WeakMap<EventTarget, number>();
/**
 * A resize line's drag, as every one in the app goes: a press holds the pointer, each move goes to `move` and letting go to `end`,
 * the page selecting no text meanwhile (.resizing); a second press soon after the first, a double click, calls `reset` instead.
 */
export function resizeDrag(
  e: PointerEvent,
  on: {
    move: (e: PointerEvent) => void;
    end: () => void;
    reset: () => void;
  }
) {
  const bar = e.currentTarget as HTMLElement;
  const was = pressedAt.get(bar) ?? Number.NEGATIVE_INFINITY;
  pressedAt.set(bar, e.timeStamp);
  if (e.timeStamp - was < 400) {
    pressedAt.delete(bar);
    return on.reset();
  }
  e.preventDefault();
  bar.setPointerCapture(e.pointerId);
  document.documentElement.classList.add("resizing");
  const up = () => {
    bar.removeEventListener("pointermove", on.move);
    bar.removeEventListener("lostpointercapture", up);
    document.documentElement.classList.remove("resizing");
    on.end();
  };
  bar.addEventListener("pointermove", on.move);
  bar.addEventListener("lostpointercapture", up);
}

/**
 * Lights an element up a moment, as what the keys or undo just changed: its `.flash`, started again; or another class's moment, as
 * `.edge`, the blink of what's picked at an end the keys can't pass.
 */
export function flash(el: Element | null | undefined, cls = "flash") {
  if (el) {
    el.classList.remove(cls);
    void (el as HTMLElement).offsetWidth;
    el.classList.add(cls);
  }
}

/** Scrolls a pane as the arrows do: a few lines, or a page less a little, so where you were stays in sight; sideways by a few characters. */
export function scrollPane(
  box: Element,
  dir: "up" | "down" | "left" | "right",
  page: boolean,
  quick = false
) {
  const y = page ? Math.max(64, box.clientHeight - 64) : 64;
  unreveal(box);
  box.scrollBy({
    top: dir === "up" ? -y : dir === "down" ? y : 0,
    left: dir === "left" ? -96 : dir === "right" ? 96 : 0,
    behavior: quick || still() ? "auto" : "smooth",
  });
}

/**
 * A card picked, at its change `key`, brought into view where it lands (landing); the card a check just marked, at its top, at once.
 * A card still reading its file (`data-reading`, a file read whole) draws the lines between its changes once read, which moves the
 * change: it lands again then, unless a newer pick, the keys or your own scrolling moved the pane first. `first`: a pane's first card,
 * its cards shown with none picked, lands at its first change at once, only when that change would be out of view (round 13).
 */
export const revealCard = (
  card: Element | null | undefined,
  marked?: Element | null,
  key?: string,
  first = false
): boolean => {
  waiting?.();
  if (marked) {
    return reveal(marked, true, true);
  }
  const box = scrollerOf(card);
  if (card?.hasAttribute("data-reading") && box) {
    const read = new MutationObserver(() => {
      if (!card.hasAttribute("data-reading")) {
        revealCard(card, undefined, key, first);
      }
    });
    const off = () => {
      read.disconnect();
      for (const t of yours) {
        box.removeEventListener(t, off);
      }
      waiting = undefined;
    };
    read.observe(card, { attributeFilter: ["data-reading"] });
    for (const t of yours) {
      box.addEventListener(t, off, { once: true, passive: true });
    }
    waiting = off;
  }
  const [el, under] = landing(card, key);
  // A short file's first change in view already: the pane stays at its top
  if (first && el === card) {
    return false;
  }
  return reveal(el, true, first, under);
};

/** A pane's cards shown with none picked: its first card's first change in view, as revealCard lands it (round 13). */
export const landFirst = (box: Element | null | undefined) =>
  revealCard(box?.querySelector(".chg[data-hunk]"), undefined, undefined, true);
