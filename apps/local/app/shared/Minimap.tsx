import type { Doubted, Hunk, TourStep } from "@treefy/core";
import type { RefObject } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";

import { body } from "./derive";
import { longEnough, mapMarks, seek, viewBox } from "./minimap";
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
};

/**
 * A long card's minimap (the setting Minimap, on by default): a thin strip held at the card's right edge as you read down it, the
 * card's changes on it, removed red and added green, your agent's marks beside them by call, and the view's place drawn; a press or a
 * drag there scrolls that part of the card to the view's middle. Only for a card longer than about two screens; drawn on a canvas,
 * again as the card's size or the theme changes, so a card of thousands of lines costs a few rectangles.
 */
export function Minimap({
  of,
  parts,
}: {
  /** The card's body, whose `.hpart`s are its parts, in `parts`' order. */
  of: RefObject<HTMLElement | null>;
  parts: readonly {
    h: Hunk;
    calls?: readonly TourStep[];
    doubts?: readonly Doubted[];
  }[];
}) {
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
      const b = viewBox(
        el.getBoundingClientRect().top,
        height,
        pane.getBoundingClientRect().top,
        pane.clientHeight,
        strip
      );
      view.current!.style.transform = `translateY(${b.y}px)`;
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
      strip = Math.max(80, pane.clientHeight - 140);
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
      const dpr = devicePixelRatio || 1;
      c.width = 10 * dpr;
      c.height = strip * dpr;
      const g = c.getContext("2d");
      if (g) {
        const css = getComputedStyle(c);
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, 10, strip);
        for (const m of mapMarks(map, height, strip)) {
          g.fillStyle = css.getPropertyValue(COLOR[m.kind]).trim();
          // The changes down its left, your agent's marks down its right
          const agent = m.kind !== "add" && m.kind !== "del";
          g.fillRect(agent ? 6 : 0, m.y, agent ? 4 : 5, m.h);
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
    // The theme switched, by L or by the system's: drawn again in its colors
    const themed = new MutationObserver(later);
    themed.observe(document.documentElement, {
      attributeFilter: ["data-theme"],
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
  }, [parts]);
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
