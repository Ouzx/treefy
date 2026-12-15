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
  seek,
  viewBox,
} from "./minimap";
import type { MapPart, Mark } from "./minimap";
import { scrollerOf } from "./scroll";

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

/** The room a strip leaves at the window's foot: the review session's button (session.css, 54 px, 18 px above it) and a gap. */
const FOOT = 88;

/**
 * A long card's minimap (the setting Minimap, on by default): a thin strip held at the card's right edge as you read down it, the
 * card's changes on it, removed red and added green, a selection's other matches beside them in its highlight's accent, your agent's
 * marks by call at its right, and the view's place drawn; a press or a drag there scrolls that part of the card to the view's middle. Only for a card longer than about two screens; drawn on a canvas,
 * again as the card's size, the theme or the color theme changes, so a card of thousands of lines costs a few rectangles.
 */
export function Minimap({
  of,
  parts,
  gaps,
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
    if (!el || !pane || !w || !c) {
      return;
    }
    let strip = 0;
    let height = 0;
    let frame = 0;
    const place = () => {
      const body = el.getBoundingClientRect();
      const b = viewBox(
        body.top,
        height,
        pane.getBoundingClientRect().top,
        pane.clientHeight,
        strip
      );
      // Up with the card's end once it is in view, a few pixels over it: the card would cut the strip's foot off, a change near the
      // file's end with it
      const up = lift(w.getBoundingClientRect().top, strip, body.bottom - 4);
      c.style.transform = up ? `translateY(${-up}px)` : "";
      view.current!.style.transform = `translateY(${b.y - up}px)`;
      view.current!.style.height = `${Math.max(2, b.h)}px`;
    };
    const draw = () => {
      frame = 0;
      height = el.offsetHeight;
      const long = longEnough(height, pane.clientHeight);
      w.classList.toggle("on", long);
      if (!long) {
        return;
      }
      // Under the card's header where it sticks, down to above the review session's button, which floats over the window's foot:
      // a change near a long file's end is marked there
      strip = Math.max(
        80,
        pane.clientHeight -
          Number(getComputedStyle(w).top.replace("px", "")) -
          FOOT
      );
      w.style.setProperty("--mmh", `${strip}px`);
      const top = el.getBoundingClientRect().top;
      const els = [...el.querySelectorAll<HTMLElement>(".hpart")];
      const map: MapPart[] = parts.map((p, i) => {
        const r = els[i]?.getBoundingClientRect();
        return {
          top: r ? r.top - top : 0,
          height: r?.height ?? 0,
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
                return { top: r.top - top, height: r.height, lines };
              }),
            ],
            sel,
            height,
            strip
          )
        : [];
      const dpr = devicePixelRatio || 1;
      c.width = 14 * dpr;
      c.height = strip * dpr;
      const g = c.getContext("2d");
      if (g) {
        // Each kind's color as the page draws it: a palette's token is light-dark(), which only a property's computed color resolves
        const css = getComputedStyle(c);
        const fill = (token: string) => (
          (c.style.color = `var(${token})`),
          css.color
        );
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, 14, strip);
        for (const m of [...mapMarks(map, height, strip), ...found]) {
          g.fillStyle = fill(COLOR[m.kind]);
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
      frame ||= requestAnimationFrame(draw);
    };
    const sized = new ResizeObserver(later);
    sized.observe(el);
    sized.observe(pane);
    // The theme or the color theme switched, by L, the system or Settings: drawn again in its colors
    const themed = new MutationObserver(later);
    themed.observe(document.documentElement, {
      attributeFilter: ["data-theme", "data-colors"],
    });
    const dark = matchMedia("(prefers-color-scheme: dark)");
    dark.addEventListener("change", later);
    pane.addEventListener("scroll", place, { passive: true });
    draw();
    return () => {
      cancelAnimationFrame(frame);
      sized.disconnect();
      themed.disconnect();
      dark.removeEventListener("change", later);
      pane.removeEventListener("scroll", place);
    };
  }, [parts, gaps, sel]);
  // A press or a drag on the strip: that part of the card to the view's middle
  const go = (e: PointerEvent) => {
    const el = of.current;
    const pane = scrollerOf(el);
    const c = canvas.current;
    if (!el || !pane || !c) {
      return;
    }
    const r = c.getBoundingClientRect();
    const to = seek(e.clientY - r.top, r.height, el.offsetHeight);
    pane.scrollTop +=
      el.getBoundingClientRect().top +
      to -
      (pane.getBoundingClientRect().top + pane.clientHeight / 2);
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
