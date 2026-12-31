import { signal } from "@preact/signals";
import type { RefObject } from "preact";

import { glide, gliding, letGo, placed, scrollerOf, YOURS } from "./camera";
import { yourMove } from "./nav";
import { still } from "./still";
import { aim, zoomOf } from "./util";

export { scrollerOf } from "./camera";

/**
 * Zen's slide (modules/shell/zen.ts#slide): the page it moves, how far down from where its layout puts it that stands as it starts and as
 * it ends, in the page's pixels; how long, and its easing.
 */
export interface Slide {
  page: Element;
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
 * Holds `el` where it is on screen for `ms` while what's over it changes its height, each frame before it's drawn, and on till nothing
 * has moved it for 12 frames, as a slow machine starts and ends a fold later: till a hand of yours takes the pane, or it's on its way
 * to what you picked.
 */
function hold(box: Element, el: Element, ms: number) {
  const y = el.getBoundingClientRect().top;
  const end = performance.now() + ms;
  const stop = new AbortController();
  for (const t of YOURS) {
    box.addEventListener(t, () => stop.abort(), {
      passive: true,
      signal: stop.signal,
    });
  }
  // The pane moved and what's held as far with it, after a key of yours: that scrolled it. The browser moves the pane too, for what's
  // drawn over the view on the way, and now and then as far as a fold moves what's held in the same frame
  const yours = yourMove();
  let was = box.scrollTop;
  let quiet = 0;
  const frame = () => {
    if (stop.signal.aborted || !el.isConnected || gliding(box)) {
      return;
    }
    const by = (el.getBoundingClientRect().top - y) / zoomOf();
    const moved = box.scrollTop - was;
    if (yours() && Math.abs(moved) > 1 && Math.abs(by + moved) < 2) {
      return stop.abort();
    }
    quiet += 1;
    if (Math.abs(by) > 0.5) {
      quiet = 0;
      box.scrollBy({ top: by, behavior: "instant" });
    }
    if (box.scrollTop !== was) {
      placed(box);
    }
    was = box.scrollTop;
    if (performance.now() < end || quiet < 12) {
      requestAnimationFrame(frame);
    } else {
      stop.abort();
    }
  };
  requestAnimationFrame(frame);
}

/** What a fold has gliding to its place. */
const gliders = new Map<Element, Animation>();
/** How far down from where it rests an element stands on screen, as it or what holds it glides there; what measures a page reads past it. */
export const adrift = (el: Element | null | undefined) => {
  for (let x = gliders.size ? el : undefined; x; x = x.parentElement) {
    if (gliders.has(x)) {
      return new DOMMatrix(getComputedStyle(x).transform).m42 * zoomOf();
    }
  }
  return 0;
};
/** An element's top on screen, where it rests. */
export const restTop = (el: Element) =>
  el.getBoundingClientRect().top - adrift(el);

/**
 * Asked before a card folds, gives what to call once it has, before the paint. What's under the card glides from where it stood to where
 * it is now, by transforms, which the compositor moves with nothing laid out or painted again; each as far as it moved, a screen at
 * most. With the card's top above the view, what's under it stays where it is on screen instead: you read to its end and checked it, and
 * what comes after stays before you.
 */
export function folding(
  card: RefObject<HTMLElement | null>
): (() => void) | undefined {
  const el = card.current;
  const box = scrollerOf(el);
  if (!el || !box) {
    return undefined;
  }
  const view = box.getBoundingClientRect();
  const was = el.getBoundingClientRect();
  const under: [Element, number][] = [];
  for (let at: Element | null = el; at && at !== box; at = at.parentElement) {
    for (let x = at.nextElementSibling; x; x = x.nextElementSibling) {
      const { top } = x.getBoundingClientRect();
      if (top - adrift(x) > view.bottom + was.height) {
        break;
      }
      // What's held at the pane's edge moves with nothing under the card
      if (getComputedStyle(x).position !== "sticky") {
        under.push([x, top]);
      }
    }
  }
  return () => {
    for (const [x] of under) {
      gliders.get(x)?.cancel();
      gliders.delete(x);
    }
    const [next] = under;
    if (next && was.top < view.top) {
      const by = next[0].getBoundingClientRect().top - next[1];
      box.scrollBy({ top: by / zoomOf(), behavior: "instant" });
      placed(box);
      // With the pane at its top before that, what's left glides, which a hold would scroll against
      if (Math.abs(next[0].getBoundingClientRect().top - next[1]) < 1) {
        hold(box, next[0], 100);
      }
    }
    if (still()) {
      return;
    }
    const most = box.clientHeight;
    const moved = under.map(([x, from]) => {
      const by = (from - x.getBoundingClientRect().top) / zoomOf();
      return [x, Math.max(-most, Math.min(most, by))] as const;
    });
    for (const [x, by] of moved) {
      if (Math.abs(by) >= 1) {
        const a = x.animate(
          { transform: [`translateY(${by}px)`, "none"] },
          { duration: 350, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
        );
        gliders.set(x, a);
        a.onfinish = () => gliders.get(x) === a && gliders.delete(x);
      }
    }
  };
}

/**
 * Holds what you read in a pane where it is while `row`, pressed, opens its lines, until they're drawn (the file read first): lines
 * opened `up`, above it, push nothing after them out of view, lines opened below open under it.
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
  // The first line or row in sight that stays as the pressed one goes; opening up, the first after it, as the new lines come before
  // that. Looked for where it would be: asking every line where it is lays out all those out of sight
  const { left, width, top, bottom } = pane.getBoundingClientRect();
  for (let y = top + 1; y < bottom; y += 8) {
    const el = document
      .elementFromPoint(left + width / 2, y)
      ?.closest(".cl, .cmore");
    if (
      el &&
      el !== row &&
      pane.contains(el) &&
      (!up ||
        row.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING)
    ) {
      return hold(pane, el, ms);
    }
  }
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

/** The card picked waiting for its file to land again (revealCard), let go of. */
let waiting: (() => void) | undefined;
/** Ends a pane's reveal under way: a move of the pane's own, as the arrows' or back to its top, takes over. */
export const unreveal = (box: Element) => {
  letGo(box);
  waiting?.();
};

/**
 * Brings what was picked into view, under its pane's held header with room above it (shared/util.ts#aim): `top` always puts it there
 * (a card, read from its top); else only when it's out of view. It glides there, or cuts with `jump` (shared/camera.ts#glide), and
 * lands in its place however late what's near the view is drawn. Whether it was out of view.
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
    const r = el.getBoundingClientRect();
    const off = adrift(el);
    return aim(
      { bottom: r.bottom - off, top: r.top - off },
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
  const { seen } = measure();
  if (top || !seen) {
    // Measured on screen, scrolled in the page's own pixels: the app's size zooms the one and not the other
    glide(
      box,
      () => (el.isConnected ? { y: measure().by / zoomOf() } : undefined),
      jump
    );
  }
  return !seen;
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
 * A card picked, at its change `key`, brought into view where it lands (landing); under the one a check just `marked`, shut.
 * A card still reading its file (`data-reading`, a file read whole) draws the lines between its changes once read, which moves the
 * change: it lands again then, unless a newer pick, the keys or your own scrolling moved the pane first. `first`: a pane's first card,
 * its cards shown with none picked, lands at its first change at once, only when that change would be out of view (round 13).
 */
export const revealCard = (
  card: Element | null | undefined,
  marked?: Element | null,
  key?: string,
  first = false,
  /** At once, with no glide: as a page opens. */
  cut = first
): boolean => {
  waiting?.();
  if (marked && card) {
    // Shut, the marked one is its bar alone: the card comes to the pane's top under it, wherever the fold leaves the two
    const bar =
      marked.querySelector(".ch")?.getBoundingClientRect().height ?? 0;
    return reveal(card, true, cut, bar + 12);
  }
  const box = scrollerOf(card);
  if (card?.hasAttribute("data-reading") && box) {
    const read = new MutationObserver(() => {
      if (!card.hasAttribute("data-reading")) {
        revealCard(card, undefined, key, first, cut);
      }
    });
    const off = () => {
      read.disconnect();
      for (const t of YOURS) {
        box.removeEventListener(t, off);
      }
      waiting = undefined;
    };
    read.observe(card, { attributeFilter: ["data-reading"] });
    for (const t of YOURS) {
      box.addEventListener(t, off, { once: true, passive: true });
    }
    waiting = off;
  }
  const [el, under] = landing(card, key);
  // A short file's first change in view already: the pane stays at its top
  if (first && el === card) {
    return false;
  }
  return reveal(el, true, cut, under);
};

/** A pane's cards shown with none picked: its first card's first change in view, as revealCard lands it (round 13). */
export const landFirst = (box: Element | null | undefined) =>
  revealCard(box?.querySelector(".chg[data-hunk]"), undefined, undefined, true);
