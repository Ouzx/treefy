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
 * How far from the window's right edge it stands at that side, in the window's pixels: `least`, past a scrollbar; further where a card's
 * minimap would be under what of it reaches `wide` in from there.
 */
export const clearOf = (
  win: number,
  maps: readonly { left: number; right: number }[],
  least: number,
  wide: number
) =>
  Math.max(
    least,
    ...maps
      .filter((m) => m.left > win / 2 && m.right > win - least - wide)
      .map((m) => win - m.left + 6)
  );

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

/** Holds an element clear of the scrollbar and the minimaps at the right side, as the page and the window's size change (`--clear`). */
export function useClear(
  el: RefObject<HTMLElement | null>,
  least: number,
  /** What of it is over the page; the whole of it by default. */
  wide?: number
) {
  const { side } = held.value;
  const { view, entry } = route.value;
  useLayoutEffect(() => {
    if (side === "left") {
      return;
    }
    const put = () => {
      const z = zoomOf();
      const maps = [
        ...document.querySelectorAll("main .minimap.on canvas"),
      ].map((x) => x.getBoundingClientRect());
      const by = clearOf(
        innerWidth,
        maps,
        least * z,
        wide === undefined ? (el.current?.offsetWidth ?? 0) * z : wide * z
      );
      el.current?.style.setProperty("--clear", `${Math.round(by / z)}px`);
    };
    put();
    // The page's cards, and their minimaps, are drawn a little after it
    const later = [250, 900, 2500].map((ms) => setTimeout(put, ms));
    addEventListener("resize", put);
    return () => {
      for (const t of later) {
        clearTimeout(t);
      }
      removeEventListener("resize", put);
    };
  }, [side, view, entry]);
}
