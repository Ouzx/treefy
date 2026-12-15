import type { Doubted, Hunk, TourStep } from "@treefy/core";
import type { RefObject } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";

import { body } from "./derive";
import { selection } from "./lit";
import {
  lift,
  longEnough,
  mapMarks,
  matchMarks,
  reach,
  seek,
  viewBox,
} from "./minimap";
import type { MapPart, Mark } from "./minimap";
import { scrollerOf, sliding } from "./scroll";
import { zoomOf } from "./util";

/** Each mark's color, as the page's tokens name it. */
const COLOR: Record<Mark["kind"], string> = {
  add: "--green",
  del: "--red",
  x: "--red",
  q: "--amber",
  ok: "--agent",
  dq: "--agent",
  sel: "--accent",
};

/**
 * A card's minimap (the setting Minimap: Auto on a card longer than about two screens, On on every card, Off on none): a thin strip
 * held at the card's right edge as you read down it, the card's changes on it, removed red and added green, a selection's other
 * matches beside them in its highlight's accent, your agent's marks by call at its right, and the view's place drawn; a press or a
 * drag there scrolls that part of the card to the view's middle. Its foot stays put, 88 px over the pane's foot, wherever its top
 * sits (shared/minimap.ts#reach); it goes up with the card's end. Drawn on a canvas, again as the card's size, the theme or the color
 * theme changes, and only while its card is near the view, so a card of thousands of lines costs a few rectangles and a PR of
 * hundreds of cards only the ones in sight.
 */
export function Minimap({
  of,
  parts,
  gaps,
  every,
}: {
  /** The card's body, whose `.hpart`s are its parts, in `parts`' order, and whose `.cgaps` are its gaps, in `gaps`' order. */
  of: RefObject<HTMLElement | null>;
  parts: readonly {
    h: Hunk;
    calls?: readonly TourStep[];
    doubts?: readonly Doubted[];
  }[];
  /** The lines opened in each gap the card draws (modules/review/gaps.tsx#useGaps). */
  gaps: readonly (readonly string[])[];
  /** On every card, a short one too (the setting's On), not only a long one. */
  every: boolean;
}) {
  const sel = selection.value;
  const wrap = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const view = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = of.current;
    const pane = scrollerOf(el);
    const w = wrap.current;
    const c = canvas.current;
    const v = view.current;
    if (!el || !pane || !w || !c || !v) {
      return;
    }
    // The strip's drawn length, none while it shows none; the card body's height; whether the card is near the view
    let strip = 0;
    let height = 0;
    let frame = 0;
    let near = false;
    // Measured on screen, which the app's size zooms, and laid out in the page's own pixels (shared/util.ts#zoomOf): every read
    // first, then the writes
    const place = () => {
      if (!strip) {
        return;
      }
      const z = zoomOf();
      const p = pane.getBoundingClientRect();
      const b = el.getBoundingClientRect();
      const at = w.getBoundingClientRect().top / z;
      const top = p.top / z + pane.clientTop;
      // The pane's part in sight: zen's slide moves the page by a transform, its foot past the window's a moment
      const sight = Math.min(pane.clientHeight, innerHeight / z - top);
      // Its foot over the pane's foot, its marks clear of the review session's button; shorter while its top is lower, by scale, so
      // nothing lays out again as you scroll, never longer than drawn. Up with the card's end once it is in view, a few pixels over
      // it, whole: the card would cut the strip's foot off, a change near the file's end with it
      const shown = Math.min(strip, reach(at - top, sight, height));
      const k = shown / strip;
      const up = lift(at, shown, b.bottom / z - 4);
      const box = viewBox(b.top / z, height, top, sight, strip);
      c.style.transform = `translateY(${-up}px) scaleY(${k})`;
      v.style.transform = `translateY(${box.y * k - up}px)`;
      v.style.height = `${Math.max(2, box.h * k)}px`;
    };
    const draw = () => {
      frame = 0;
      height = el.offsetHeight;
      if (!(every || longEnough(height, pane.clientHeight))) {
        strip = 0;
        w.classList.remove("on");
        return;
      }
      // Under the card's header where it sticks, down to above the review session's button, which floats over the window's foot: a
      // change near a long file's end is marked there; a short card's as long as the card
      const next = reach(
        Number(getComputedStyle(w).top.replace("px", "")),
        pane.clientHeight,
        height
      );
      const z = zoomOf();
      const top = el.getBoundingClientRect().top;
      const els = [...el.querySelectorAll<HTMLElement>(".hpart")];
      const map: MapPart[] = parts.map((p, i) => {
        const r = els[i]?.getBoundingClientRect();
        return {
          top: r ? (r.top - top) / z : 0,
          height: (r?.height ?? 0) / z,
          start: p.h.new,
          lines: body(p.h.lines),
          calls: (p.calls ?? []).flatMap((x) =>
            x.at.lines && x.call ? [{ lines: x.at.lines, call: x.call }] : []
          ),
          doubts: (p.doubts ?? []).map((d) => ({ lines: d.lines })),
        };
      });
      // A selection's matches: in the changes' lines and in the lines opened around them
      const gapEls = [...el.querySelectorAll<HTMLElement>(".cgaps")];
      const found = sel
        ? matchMarks(
            [
              ...map.map((p) => ({
                top: p.top,
                height: p.height,
                lines: p.lines.map((l) => l.slice(1)),
              })),
              ...(gapEls.length === gaps.length ? gaps : []).map((lines, i) => {
                const r = gapEls[i]!.getBoundingClientRect();
                return { top: (r.top - top) / z, height: r.height / z, lines };
              }),
            ],
            sel,
            height,
            next
          )
        : [];
      const marks = [...mapMarks(map, height, next), ...found];
      // Each kind's color as the page draws it, once a kind: a palette's token is light-dark(), which only a property's computed
      // color resolves
      const css = getComputedStyle(c);
      const colors = new Map(
        [...new Set(marks.map((m) => m.kind))].map((kind) => {
          c.style.color = `var(${COLOR[kind]})`;
          return [kind, css.color] as const;
        })
      );
      strip = next;
      w.classList.add("on");
      w.style.setProperty("--mmh", `${strip}px`);
      const dpr = devicePixelRatio || 1;
      c.width = 14 * dpr;
      c.height = strip * dpr;
      const g = c.getContext("2d");
      if (g) {
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, 14, strip);
        for (const m of marks) {
          g.fillStyle = colors.get(m.kind)!;
          // The changes down its left, a selection's matches beside them, your agent's marks down its right
          const [x, w] =
            m.kind === "add" || m.kind === "del"
              ? [0, 5]
              : m.kind === "sel"
                ? [6, 3]
                : [10, 4];
          g.fillRect(x, m.y, w, m.h);
        }
      }
      place();
    };
    const later = () => {
      if (near) {
        frame ||= requestAnimationFrame(draw);
      }
    };
    // Only a card near the view draws and places its strip: one far off draws as it comes near
    const sight = new IntersectionObserver(
      ([e]) => {
        const was = near;
        near = !!e?.isIntersecting;
        if (!was) {
          later();
        }
      },
      { root: pane, rootMargin: "100% 0px" }
    );
    sight.observe(el);
    // The card's size or the pane's changed (zen folds the bars away): placed at once, for the frame the layout changed in, and drawn
    // again in the next
    const sized = new ResizeObserver(() => {
      if (near) {
        place();
        later();
      }
    });
    sized.observe(el);
    sized.observe(pane);
    // The theme or the color theme switched, by L, the system or Settings: drawn again in its colors
    const themed = new MutationObserver(later);
    themed.observe(document.documentElement, {
      attributeFilter: ["data-theme", "data-colors"],
    });
    const dark = matchMedia("(prefers-color-scheme: dark)");
    dark.addEventListener("change", later);
    const scrolled = () => near && place();
    pane.addEventListener("scroll", scrolled, { passive: true });
    // While zen's slide moves the page, placed each frame: no scroll or resize says so
    let tick = 0;
    const follow = () => {
      place();
      tick = sliding.value && near ? requestAnimationFrame(follow) : 0;
    };
    const unslide = sliding.subscribe((on) => {
      if (on && near && !tick) {
        tick = requestAnimationFrame(follow);
      }
    });
    // Drawn now when its card is in sight already, as it first shows
    const r = el.getBoundingClientRect();
    const p = pane.getBoundingClientRect();
    near = r.bottom > p.top - p.height && r.top < p.bottom + p.height;
    if (near) {
      draw();
    }
    return () => {
      cancelAnimationFrame(frame);
      cancelAnimationFrame(tick);
      unslide();
      sight.disconnect();
      sized.disconnect();
      themed.disconnect();
      dark.removeEventListener("change", later);
      pane.removeEventListener("scroll", scrolled);
    };
  }, [parts, gaps, sel, every]);
  // A press or a drag on the strip: that part of the card to the view's middle
  const go = (e: PointerEvent) => {
    const el = of.current;
    const pane = scrollerOf(el);
    const c = canvas.current;
    if (!el || !pane || !c) {
      return;
    }
    // The rects on screen, the scroll in the page's own pixels
    const r = c.getBoundingClientRect();
    const to = seek(e.clientY - r.top, r.height, el.offsetHeight);
    pane.scrollTop +=
      (el.getBoundingClientRect().top - pane.getBoundingClientRect().top) /
        zoomOf() +
      to -
      pane.clientHeight / 2;
  };
  return (
    <div ref={wrap} class="minimap" aria-hidden="true">
      <canvas
        ref={canvas}
        class="mm"
        onPointerDown={(e) => {
          e.preventDefault();
          e.stopPropagation();
          (e.currentTarget as Element).setPointerCapture(e.pointerId);
          go(e);
        }}
        onPointerMove={(e) => {
          if ((e.currentTarget as Element).hasPointerCapture(e.pointerId)) {
            go(e);
          }
        }}
        onClick={(e) => e.stopPropagation()}
      />
      <div ref={view} class="mmview" />
    </div>
  );
}
