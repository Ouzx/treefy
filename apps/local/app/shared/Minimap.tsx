import type { Doubted, Hunk, TourStep } from "@treefy/core";
import type { RefObject } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";

import { settings } from "../store";
import { body } from "./derive";
import { selection } from "./lit";
import {
  LANES,
  lift,
  longEnough,
  mapMarks,
  matchMarks,
  reach,
  seek,
  viewBox,
} from "./mapMarks";
import type { MapPart, Mark } from "./mapMarks";
import { scrollerOf, sliding } from "./scroll";
import type { Slide } from "./scroll";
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
 * Each kind's color as the page draws it, a palette's token being light-dark(), which only a property's computed color resolves. Kept till
 * the theme changes: each one asked has the whole page styled first, and cards come near many at once.
 */
const known = new Map<string, Map<Mark["kind"], string>>();
function colorsOf(
  c: HTMLElement,
  css: CSSStyleDeclaration,
  kinds: ReadonlySet<Mark["kind"]>
) {
  const { theme, colors } = document.documentElement.dataset;
  const at = `${theme} ${colors} ${matchMedia("(prefers-color-scheme: dark)").matches}`;
  const of = known.get(at) ?? new Map<Mark["kind"], string>();
  known.set(at, of);
  for (const kind of kinds) {
    if (!of.has(kind)) {
      c.style.color = `var(${COLOR[kind]})`;
      of.set(kind, css.color);
    }
  }
  return of;
}

/**
 * A card's minimap (the setting Minimap: Auto on a card longer than about two screens, On on every card, Off on none): a thin strip
 * held at the card's right edge as you read down it, the card's changes on it, removed red and added green, a selection's other
 * matches beside them in its highlight's accent, your agent's marks by call at its right, and the view's place drawn; a press or a
 * drag there scrolls that part of the card to the view's middle. Its foot stays put, at the pane's foot, wherever its top
 * sits (shared/mapMarks.ts#reach); it goes up with the card's end. Drawn on a canvas, again as the card's size, the theme or the color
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
  const size = settings.value.minimapSize;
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
    // The strip's drawn length, none while it shows none; the card body's height; where it's held, down the pane; what's held over the
    // pane's foot, as the Wizard's bar; whether the card is near the view
    let strip = 0;
    let height = 0;
    let held = 0;
    let bar = 0;
    let frame = 0;
    let near = false;
    // Zen's slide under way: the strip's own motion, in step with the page's
    let moving: Animation | undefined;
    // Where the strip and the view's frame go with the page moved `dy` down from where it stands, measured on screen, which the app's
    // size zooms, and laid out in the page's own pixels (shared/util.ts#zoomOf)
    const where = (dy = 0) => {
      const z = zoomOf();
      const p = pane.getBoundingClientRect();
      const b = el.getBoundingClientRect();
      const at = w.getBoundingClientRect().top / z + dy;
      const top = p.top / z + pane.clientTop + dy;
      // The pane's part in sight: zen's slide moves the page by a transform, its foot past the window's a moment
      const sight = Math.min(pane.clientHeight, innerHeight / z - top);
      // Its foot at the pane's foot; shorter while its top is lower, by scale, so nothing lays out again as you scroll. Up with the card's end once it is in view, a few pixels over it, whole: the card would
      // cut the strip's foot off, a change near the file's end with it
      const shown = reach(Math.max(held, at - top), sight - bar, height);
      const k = shown / strip;
      const up = lift(at, shown, b.bottom / z + dy - 4);
      const box = viewBox(b.top / z + dy, height, top, sight, strip);
      return {
        strip: `translateY(${-up}px) scaleY(${k})`,
        frame: `translateY(${box.y * k - up}px)`,
        h: `${Math.max(2, box.h * k)}px`,
      };
    };
    const heldAt = () => Number(getComputedStyle(w).top.replace("px", ""));
    // Every read first, then the writes
    const place = () => {
      if (!strip) {
        return;
      }
      const to = where();
      c.style.transform = to.strip;
      v.style.transform = to.frame;
      v.style.height = to.h;
    };
    const draw = () => {
      frame = 0;
      // Asked for before a slide started: its motion is the strip's as drawn, so it waits for the slide's end, which draws
      if (moving) {
        return;
      }
      height = el.offsetHeight;
      if (!(every || longEnough(height, pane.clientHeight))) {
        strip = 0;
        w.classList.remove("on");
        return;
      }
      // Under the card's header where it sticks, down to the pane's foot: a change near a long file's end is marked there; a short
      // card's as long as the card
      const hold = heldAt();
      bar =
        pane.querySelector<HTMLElement>(":scope > .wnav")?.offsetHeight ?? 0;
      const next = reach(hold, pane.clientHeight - bar, height);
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
      const sel = selection.peek();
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
      const css = getComputedStyle(c);
      const colors = colorsOf(c, css, new Set(marks.map((m) => m.kind)));
      const wide = Number(css.getPropertyValue("--mmw").replace("px", ""));
      strip = next;
      held = hold;
      w.classList.add("on");
      w.style.setProperty("--mmh", `${strip}px`);
      const dpr = devicePixelRatio || 1;
      c.width = wide * dpr;
      c.height = strip * dpr;
      const g = c.getContext("2d");
      if (g) {
        g.setTransform(dpr, 0, 0, dpr, 0, 0);
        g.clearRect(0, 0, wide, strip);
        for (const m of marks) {
          g.fillStyle = colors.get(m.kind)!;
          const [x, w] =
            m.kind === "add" || m.kind === "del"
              ? LANES.edit
              : m.kind === "sel"
                ? LANES.sel
                : LANES.agent;
          // As wide as the Lab has the strip, whose usual is 14 px
          g.fillRect((x * wide) / 14, m.y, (w * wide) / 14, m.h);
        }
      }
      place();
    };
    // Drawn again in the next frame; while zen's slide runs, once it ends, as its motion is the strip's as drawn
    const later = () => {
      if (near && !moving) {
        frame ||= requestAnimationFrame(draw);
      }
    };
    // Zen's slide moves the page by a transform on the compositor, where no scroll or resize says so: the strip moves with it, from
    // where the slide starts the page to where it leaves it, in the slide's time and easing, its foot in one place all the way.
    // Measured from where the page's layout puts it, whatever of the slide's motion the page shows yet; a frame drawn before that
    // motion applies shows the page there, and the strip there too. Placed, and drawn again for the layout it leaves, once it ends
    const slid = (s: Slide | undefined) => {
      moving?.cancel();
      moving = undefined;
      if (!(near && strip)) {
        return;
      }
      if (s) {
        const now = new DOMMatrix(getComputedStyle(s.page).transform).m42;
        const still = where(-now);
        c.style.transform = still.strip;
        v.style.transform = still.frame;
        v.style.height = still.h;
        moving = c.animate(
          [
            { transform: where(s.from - now).strip },
            { transform: where(s.to - now).strip },
          ],
          { duration: s.ms, easing: s.easing, fill: "both" }
        );
      } else {
        place();
        later();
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
    // Placed each frame from a scroll till the strip holds still three frames: a smooth scroll's last steps move the card by parts of
    // a pixel that no scroll event says, and with the card's top in sight would leave the foot that far off
    let settle = 0;
    const scrolled = () => {
      // Scrolled while a slide moves it: its motion was for the place it left, so each frame places it instead
      moving?.cancel();
      moving = undefined;
      if (!near || settle) {
        return;
      }
      let was = Number.NaN;
      let calm = 0;
      const step = () => {
        const at = w.getBoundingClientRect().top;
        place();
        calm = at === was ? calm + 1 : 0;
        was = at;
        settle = calm < 3 ? requestAnimationFrame(step) : 0;
      };
      settle = requestAnimationFrame(step);
    };
    pane.addEventListener("scroll", scrolled, { passive: true });
    // A selection's matches: drawn again where it's in sight alone, every strip's watchers left as they are
    const unlit = selection.subscribe(later);
    // Drawn now when its card is in sight already, as it first shows
    const r = el.getBoundingClientRect();
    const p = pane.getBoundingClientRect();
    near = r.bottom > p.top - p.height && r.top < p.bottom + p.height;
    if (near) {
      draw();
    }
    // A slide starts or ends from now on; one under way already is left to end
    let first = true;
    const unslide = sliding.subscribe((s) => {
      if (!first) {
        slid(s);
      }
      first = false;
    });
    return () => {
      cancelAnimationFrame(frame);
      moving?.cancel();
      unslide();
      unlit();
      sight.disconnect();
      sized.disconnect();
      themed.disconnect();
      dark.removeEventListener("change", later);
      pane.removeEventListener("scroll", scrolled);
      cancelAnimationFrame(settle);
    };
  }, [parts, gaps, every, size]);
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
