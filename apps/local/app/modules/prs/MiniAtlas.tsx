import { leads } from "@treefy/core";
import type { Catalog, Review } from "@treefy/core";
import { useMemo, useRef, useState } from "preact/hooks";

import { Undo } from "../../shared/icons";
import { tip } from "../../shared/Tip";
import { store as kept } from "../../shared/util";
import { go, name } from "../../store";
import { Glyph } from "../graph/Graph";
import { layout, lighting, lineOf } from "./stars";

type Pt = { x: number; y: number };
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * The atlas, small, for the overview: stars (docs), their node dots, the attach tree and cross-links, lit along the paths to a change.
 * A doc dragged stays where it's dropped, and the room around the docs dragged moves the whole map, both kept in this browser by
 * project until a button in the corner puts all back. Pressed, a doc opens in the atlas, and the room opens the whole of it; let go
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
  const [sky, setSky] = useState(() => kept.get<Pt>(skyKey, { x: 0, y: 0 }));
  const [held, setHeld] = useState<string>();
  const svg = useRef<SVGSVGElement>(null);
  // A press, and whether it moved enough to be a drag: the click after one opens nothing
  const drag = useRef<{ from: Pt; at: Pt; moved: boolean }>(undefined);
  const at = (p: string) => ({ ...stars.get(p)!, ...put[p] });
  const keep = (all: Record<string, Pt>) => (setPut(all), kept.set(key, all));
  const size = { w: box.x1 - box.x0, h: box.y1 - box.y0 };

  const within = (v: number, a: number, b: number) =>
    Math.min(b, Math.max(a, v));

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
    const scale = Math.min(r.width / size.w, r.height / size.h);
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
    kept.set(skyKey, { x: 0, y: 0 });
    if (still()) {
      setSky({ x: 0, y: 0 });
      return setPut({});
    }
    const t0 = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / 350);
      const k = 1 - (1 - t) ** 3;
      setSky({ x: off.x * (1 - k), y: off.y * (1 - k) });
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
    <div class="mini-atlas">
      {/* The room around the docs, under them */}
      <button
        type="button"
        class={`ma-room ${held === "" ? "held" : ""}`}
        aria-label="Open the atlas"
        // A finger on it scrolls the page
        onPointerDown={(e) => e.pointerType !== "touch" && grab(e, sky)}
        onPointerMove={(e) => {
          const to = move(e, "");
          // Never so far that no doc is left in sight
          if (to) {
            setSky({
              x: within(to.x, -size.w / 2, size.w / 2),
              y: within(to.y, -size.h / 2, size.h / 2),
            });
          }
        }}
        onLostPointerCapture={() => drop(() => kept.set(skyKey, sky))}
        onClick={() => press(() => go({ view: "docs", entry }))}
      />
      {(Object.keys(put).some((p) => stars.has(p)) || !!sky.x || !!sky.y) &&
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
        viewBox={`${box.x0 - sky.x} ${box.y0 - sky.y} ${size.w} ${size.h}`}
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
                      x: within(to.x, box.x0 - sky.x + 40, box.x1 - sky.x - 40),
                      y: within(to.y, box.y0 - sky.y + 40, box.y1 - sky.y - 40),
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
