import { leads } from "@treefy/core";
import type { Catalog, Review } from "@treefy/core";
import { useEffect, useMemo, useRef, useState } from "preact/hooks";

import { Undo } from "../../shared/icons";
import { tip } from "../../shared/Tip";
import { store as kept } from "../../shared/util";
import { go, name } from "../../store";
import { Glyph } from "../graph/Graph";
import { layout, lighting, lineOf } from "./stars";

type Pt = { x: number; y: number };
/** Where the map stands: how far it was dragged, in its own units, and how much larger than whole it's drawn. */
type Sky = Pt & { k: number };
const WHOLE: Sky = { x: 0, y: 0, k: 1 };
/** The most a wheel draws it larger. */
const CLOSEST = 6;
/** How long after a scroll of the page the wheel is still the page's, as the atlas passes under the pointer, in milliseconds. */
const PASSING = 300;
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The atlas, small, for the overview: stars (docs), their node dots, the attach tree and cross-links, lit along the paths to a change.
 * A doc dragged stays where it's dropped, and the room around the docs dragged moves the whole map, both kept in this browser by
 * project until a button in the corner puts all back. The wheel zooms it at the pointer; whole again, a wheel down scrolls the page, and
 * so does one that was scrolling it as the atlas came under the pointer. Pressed, a doc opens in the atlas, and the room opens the whole of it; let go
 * after a drag, neither opens anything.
 */
export function MiniAtlas({
  cat,
  review,
  entry,
}: {
  cat: Catalog;
  review?: Review;
  entry?: string;
}) {
  const lit = useMemo(() => lighting(review), [review]);
  const { stars, edges, attach, box } = useMemo(
    () => layout(cat, lit),
    [cat, lit]
  );
  const path = useMemo(
    () => new Set([...leads(attach, lit.changed), ...lit.changed]),
    [attach, lit]
  );
  const key = `treefy:stars:${name.value}`;
  const [put, setPut] = useState(() => kept.get<Record<string, Pt>>(key, {}));
  const skyKey = `treefy:sky:${name.value}`;
  const [sky, setSky] = useState<Sky>(() => ({
    ...WHOLE,
    ...kept.get<Partial<Sky>>(skyKey, WHOLE),
  }));
  const [held, setHeld] = useState<string>();
  const svg = useRef<SVGSVGElement>(null);
  // A press, and whether it moved enough to be a drag: the click after one opens nothing
  const drag = useRef<{ from: Pt; at: Pt; moved: boolean }>(undefined);
  const at = (p: string) => ({ ...stars.get(p)!, ...put[p] });
  const keep = (all: Record<string, Pt>) => (setPut(all), kept.set(key, all));
  const size = { w: box.x1 - box.x0, h: box.y1 - box.y0 };

  const within = (v: number, a: number, b: number) =>
    Math.min(b, Math.max(a, v));
  /** The map where it's asked to be, never so far that the middle of the card leaves it. */
  const settled = ({ x, y, k }: Sky): Sky => ({
    x: within(x, (size.w / 2) * (1 / k - 2), size.w / (2 * k)),
    y: within(y, (size.h / 2) * (1 / k - 2), size.h / (2 * k)),
    k,
  });
  /** What of it shows, as the svg's viewBox has it. */
  const view = {
    x: box.x0 - sky.x,
    y: box.y0 - sky.y,
    w: size.w / sky.k,
    h: size.h / sky.k,
  };

  /** How near the card's edge a doc is dropped at most, the same on screen at any zoom. */
  const pad = 40 / sky.k;

  const room = useRef<HTMLDivElement>(null);
  const wheel = useRef<(e: WheelEvent) => void>(undefined);
  wheel.current = (e) => {
    const k = within(sky.k * Math.exp(-e.deltaY * 0.0016), 1, CLOSEST);
    if (k === sky.k) {
      return;
    }
    e.preventDefault();
    // What's under the pointer stays under it
    const at = new DOMPoint(e.clientX, e.clientY).matrixTransform(
      svg.current!.getScreenCTM()!.inverse()
    );
    const to = settled({
      x: box.x0 - at.x + ((at.x - view.x) * sky.k) / k,
      y: box.y0 - at.y + ((at.y - view.y) * sky.k) / k,
      k,
    });
    setSky(to);
    kept.set(skyKey, to);
  };
  useEffect(() => {
    const el = room.current!;
    // A scroll of the page that carries the atlas under the pointer goes on scrolling the page
    let page = Number.NEGATIVE_INFINITY;
    const passing = (e: WheelEvent) => {
      if (!el.contains(e.target as Node)) {
        page = e.timeStamp;
      }
    };
    const turn = (e: WheelEvent) => {
      if (e.timeStamp - page < PASSING) {
        page = e.timeStamp;
      } else {
        wheel.current!(e);
      }
    };
    document.addEventListener("wheel", passing, { passive: true });
    // Not passive, so the page holds still as it zooms
    el.addEventListener("wheel", turn, { passive: false });
    return () => {
      document.removeEventListener("wheel", passing);
      el.removeEventListener("wheel", turn);
    };
  }, []);

  const grab = (e: PointerEvent, at: Pt) => {
    if (e.button === 0) {
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
      drag.current = {
        from: { x: e.clientX, y: e.clientY },
        at,
        moved: false,
      };
    }
  };
  /** Where a drag has taken what it holds, a doc or, as "", the map; none while it's still a press. */
  const move = (e: PointerEvent, what: string): Pt | undefined => {
    const d = drag.current;
    // A press whose end was another's (it closed a menu) left it armed: with no button down, nothing is dragged
    if (!d || !(e.buttons & 1)) {
      drag.current = undefined;
      return undefined;
    }
    const [dx, dy] = [e.clientX - d.from.x, e.clientY - d.from.y];
    // A press that barely moves is still a press
    if (!d.moved && Math.hypot(dx, dy) < 4) {
      return undefined;
    }
    d.moved = true;
    setHeld(what);
    const r = svg.current!.getBoundingClientRect();
    const scale = Math.min(r.width / size.w, r.height / size.h) * sky.k;
    return { x: d.at.x + dx / scale, y: d.at.y + dy / scale };
  };
  /** A drag let go of: kept, if it moved. */
  const drop = (keepIt: () => void) => {
    if (drag.current?.moved) {
      keepIt();
    }
    setHeld(undefined);
  };
  /** The click a press ends in: nothing after a drag. */
  const press = (open: () => void) => {
    const { moved } = drag.current ?? {};
    drag.current = undefined;
    if (!moved) {
      open();
    }
  };
  /** The map and every doc back to their own places, gliding there. */
  const back = () => {
    const from = put;
    const off = sky;
    kept.set(key, {});
    kept.set(skyKey, WHOLE);
    if (still()) {
      setSky(WHOLE);
      return setPut({});
    }
    const t0 = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / 350);
      const k = 1 - (1 - t) ** 3;
      setSky({
        x: off.x * (1 - k),
        y: off.y * (1 - k),
        k: off.k + (1 - off.k) * k,
      });
      setPut(
        t === 1
          ? {}
          : Object.fromEntries(
              Object.entries(from).flatMap(([p, a]) => {
                const b = stars.get(p);
                return b
                  ? [
                      [
                        p,
                        { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k },
                      ],
                    ]
                  : [];
              })
            )
      );
      if (t < 1) {
        requestAnimationFrame(step);
      }
    };
    requestAnimationFrame(step);
  };
  return (
    <div class="mini-atlas" ref={room}>
      {/* The room around the docs, under them */}
      <button
        type="button"
        class={`ma-room ${held === "" ? "held" : ""}`}
        aria-label="Open the atlas"
        // A finger on it scrolls the page
        onPointerDown={(e) => e.pointerType !== "touch" && grab(e, sky)}
        onPointerMove={(e) => {
          const to = move(e, "");
          if (to) {
            setSky(settled({ ...to, k: sky.k }));
          }
        }}
        onLostPointerCapture={() => drop(() => kept.set(skyKey, sky))}
        onClick={() => press(() => go({ view: "docs", entry }))}
      />
      {(Object.keys(put).some((p) => stars.has(p)) ||
        !!sky.x ||
        !!sky.y ||
        sky.k > 1) &&
        held === undefined && (
          <button
            type="button"
            class="iconbtn sm ma-back"
            aria-label="Put the docs back"
            {...tip("Put the map and the docs you moved back in their places")}
            onClick={back}
          >
            <Undo size={14} />
          </button>
        )}
      <svg
        ref={svg}
        role="img"
        viewBox={`${view.x} ${view.y} ${view.w} ${view.h}`}
        aria-label="The tree docs as an atlas"
      >
        {edges.map((e) => (
          <path
            key={`${e.from}>${e.to}`}
            class={`a-edge ${e.cross ? "cross" : ""} ${!e.cross && path.has(e.to) && path.has(e.from) ? "lit" : ""}`}
            d={lineOf(e, at(e.from), at(e.to))}
          />
        ))}
        {[...stars.values()].map((s) => {
          const { x, y } = at(s.path);
          return (
            <g
              key={s.path}
              data-at={JSON.stringify({ doc: s.path })}
              class={`a-doc ${s.root ? "root" : ""} ${lit.changed.has(s.path) ? "changed" : ""} ${s.loose ? "orphan" : ""} ${held === s.path ? "held" : ""}`}
              transform={`translate(${x},${y})`}
              onPointerDown={(e) => grab(e, { x, y })}
              onPointerMove={(e) => {
                const to = move(e, s.path);
                if (to) {
                  setPut({
                    ...put,
                    [s.path]: {
                      x: within(to.x, view.x + pad, view.x + view.w - pad),
                      y: within(to.y, view.y + pad, view.y + view.h - pad),
                    },
                  });
                }
              }}
              onLostPointerCapture={() => drop(() => keep(put))}
              onClick={(e) => {
                e.stopPropagation();
                press(() => go({ view: "docs", entry, doc: s.path }));
              }}
            >
              <title>{s.title}</title>
              {s.dots.map((d, i) => (
                <circle
                  key={i}
                  class={`a-dot ${d.tone ?? ""}`}
                  cx={d.x}
                  cy={d.y}
                  r={1.6}
                />
              ))}
              <circle class="disc" r={s.r} />
              <g class="glyph" transform="translate(-7,-7)">
                <Glyph />
              </g>
            </g>
          );
        })}
      </svg>
    </div>
  );
}
