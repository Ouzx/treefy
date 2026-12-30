import { signal } from "@preact/signals";
import type { RefObject } from "preact";
import { useLayoutEffect } from "preact/hooks";

import { still } from "../../shared/still";
import { store as kept, zoomOf } from "../../shared/util";
import { route } from "../../store";

/** Where the session's tab and its window are held: at the window's left or right side, their middle so far down it, from 0 to 1. */
export interface Held {
  side: "left" | "right";
  y: number;
}
const KEY = "treefy:session-at";
export const held = signal<Held>(kept.get(KEY, { side: "left", y: 0.5 }));

/** The side what's let go of sticks to, by where its middle is, and how far down, clear of both ends. */
export const sticksTo = (
  middle: { x: number; y: number },
  win: { w: number; h: number }
): Held => ({
  side: middle.x < win.w / 2 ? "left" : "right",
  y: Math.min(0.94, Math.max(0.06, middle.y / win.h)),
});

/**
 * How far from the page's right edge it stands at that side, in the window's pixels: `least`, a scrollbar's width where one is there;
 * further, right against it, where a card's minimap would be under what of it reaches `wide` in from there.
 */
export const clearOf = (
  edge: number,
  maps: readonly { left: number; right: number }[],
  least: number,
  wide: number
) =>
  Math.max(
    least,
    ...maps
      .filter((m) => m.left > edge / 2 && m.right > edge - least - wide)
      .map((m) => edge - m.left)
  );

/** What scrolls down at the page's right edge there. */
const scrollersAt = (edge: number, y: number) =>
  document
    .elementsFromPoint(edge - 2, y)
    .filter(
      (el): el is HTMLElement =>
        el instanceof HTMLElement &&
        el !== document.documentElement &&
        /auto|scroll/.test(getComputedStyle(el).overflowY)
    );
/** How far in from the page's right edge its scrollbar begins, in the window's pixels: 0 with nothing to scroll, or a bar drawn over the page. */
function barOf(el: HTMLElement, edge: number, z: number) {
  const s = getComputedStyle(el);
  const [left, right] = [s.borderLeftWidth, s.borderRightWidth].map((x) =>
    Number(x.replace("px", ""))
  ) as [number, number];
  const bar = el.offsetWidth - el.clientWidth - left - right;
  return bar > 0 && el.scrollHeight > el.clientHeight
    ? edge - el.getBoundingClientRect().right + (right + bar) * z
    : 0;
}

/** A move under this many pixels is a press. */
const SLIP = 6;

/** A press on the tab or the window's head that becomes a drag: it goes with the pointer, and let go, eases to the side it's nearest to. */
export function dragSide(e: PointerEvent, el: HTMLElement | null) {
  if (!el || e.button !== 0) {
    return;
  }
  const [x, y] = [e.clientX, e.clientY];
  const z = zoomOf();
  let going = false;
  const stop = new AbortController();
  const on = { signal: stop.signal };
  const move = (m: PointerEvent) => {
    const [dx, dy] = [m.clientX - x, m.clientY - y];
    if (!going && Math.hypot(dx, dy) < SLIP) {
      return;
    }
    if (!going) {
      going = true;
      el.classList.add("dragged");
      document.documentElement.classList.add("resizing");
    }
    el.style.translate = `${dx / z}px ${dy / z}px`;
  };
  const up = () => {
    stop.abort();
    if (!going) {
      return;
    }
    // The press that ends it presses nothing
    const click = (c: MouseEvent) => (c.preventDefault(), c.stopPropagation());
    addEventListener("click", click, { capture: true, once: true });
    setTimeout(() => removeEventListener("click", click, true), 0);
    const r = el.getBoundingClientRect();
    held.value = sticksTo(
      { x: r.left + r.width / 2, y: r.top + r.height / 2 },
      { w: innerWidth, h: innerHeight }
    );
    kept.set(KEY, held.value);
    document.documentElement.classList.remove("resizing");
    // From where it was let go to where it's held, once it's drawn there
    requestAnimationFrame(() => {
      el.classList.remove("dragged");
      el.style.translate = "";
      const to = el.getBoundingClientRect();
      if (!still()) {
        el.animate(
          [
            {
              translate: `${(r.left - to.left) / z}px ${(r.top - to.top) / z}px`,
            },
            { translate: "0 0" },
          ],
          { duration: 320, easing: "cubic-bezier(0.22, 1, 0.36, 1)" }
        );
      }
    });
  };
  addEventListener("pointermove", move, on);
  addEventListener("pointerup", up, on);
  addEventListener("pointercancel", up, on);
}

/**
 * Holds an element at the right side against what's there at its height (`--clear`): the page's edge, else the scrollbar, else the
 * minimap it would lie on. Measured again once a scroll rests, and as the page, its cards or the window's size change.
 */
export function useClear(
  el: RefObject<HTMLElement | null>,
  /** How far from the edge it stands at least, on the page's own scale. */
  least: number,
  /** What of it is over the page; the whole of it by default. */
  wide?: number
) {
  const { side, y } = held.value;
  const { view, entry } = route.value;
  useLayoutEffect(() => {
    if (side === "left") {
      return;
    }
    const sizes = new ResizeObserver(() => soon());
    const watched = new Set<Element>();
    let timer = 0;
    const put = () => {
      const it = el.current;
      if (!it) {
        return;
      }
      const z = zoomOf();
      // Where a scrollbar of the window's own begins: what's fixed at the right is left of it already
      const edge = document.documentElement.getBoundingClientRect().right;
      // At its own height, as it's let go of too, still where the drag left it
      const { translate } = it.style;
      it.style.translate = "";
      const { top, height } = it.getBoundingClientRect();
      it.style.translate = translate;
      const scrollers = new Set(
        [top + 1, top + height / 2, top + height - 1].flatMap((at) =>
          scrollersAt(edge, at)
        )
      );
      const maps = [...document.querySelectorAll("main .minimap.on canvas")]
        .map((x) => x.getBoundingClientRect())
        .filter((m) => m.bottom > top && m.top < top + height);
      const by = clearOf(
        edge,
        maps,
        Math.max(least * z, ...[...scrollers].map((x) => barOf(x, edge, z))),
        (wide ?? it.offsetWidth) * z
      );
      it.style.setProperty("--clear", `${by / z}px`);
      for (const x of [...scrollers].flatMap((x) => [x, ...x.children])) {
        // Once each: one watched again tells at once, and would have this measured for ever
        if (!watched.has(x)) {
          watched.add(x);
          sizes.observe(x);
        }
      }
    };
    const soon = () => {
      clearTimeout(timer);
      timer = window.setTimeout(put, 120);
    };
    put();
    // The page's cards, and their minimaps, are drawn a little after it
    const later = [250, 900, 2500].map((ms) => setTimeout(put, ms));
    addEventListener("resize", put);
    addEventListener("scroll", soon, { capture: true, passive: true });
    return () => {
      for (const t of [timer, ...later]) {
        clearTimeout(t);
      }
      sizes.disconnect();
      removeEventListener("resize", put);
      removeEventListener("scroll", soon, { capture: true });
    };
  }, [side, y, view, entry]);
}
