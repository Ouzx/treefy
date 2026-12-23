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
 * A doc dragged stays where it's dropped, kept in this browser by project, until a button in the corner puts them all back. Pressed,
 * it opens in the atlas, as the room around the docs opens the whole of it.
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
  const [held, setHeld] = useState<string>();
  // A press, and whether it moved enough to be a drag: the click after one opens nothing
  const drag = useRef<{ from: Pt; at: Pt; moved: boolean }>(undefined);
  const at = (p: string) => ({ ...stars.get(p)!, ...put[p] });
  const keep = (all: Record<string, Pt>) => (setPut(all), kept.set(key, all));
  const size = { w: box.x1 - box.x0, h: box.y1 - box.y0 };

  const move = (e: PointerEvent, p: string) => {
    const d = drag.current;
    if (!d) {
      return;
    }
    const [dx, dy] = [e.clientX - d.from.x, e.clientY - d.from.y];
    // A press that barely moves is still a press
    if (!d.moved && Math.hypot(dx, dy) < 4) {
      return;
    }
    d.moved = true;
    setHeld(p);
    const svg = (e.currentTarget as SVGElement).ownerSVGElement!;
    const r = svg.getBoundingClientRect();
    const scale = Math.min(r.width / size.w, r.height / size.h);
    const within = (v: number, a: number, b: number) =>
      Math.min(b - 40, Math.max(a + 40, v));
    setPut({
      ...put,
      [p]: {
        x: within(d.at.x + dx / scale, box.x0, box.x1),
        y: within(d.at.y + dy / scale, box.y0, box.y1),
      },
    });
  };
  /** Every doc back to its own place, gliding there. */
  const back = () => {
    const from = put;
    kept.set(key, {});
    if (still()) {
      return setPut({});
    }
    const t0 = performance.now();
    const step = (now: number) => {
      const t = Math.min(1, (now - t0) / 350);
      const k = 1 - (1 - t) ** 3;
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
        class="ma-room"
        aria-label="Open the atlas"
        onClick={() => go({ view: "docs", entry })}
      />
      {Object.keys(put).some((p) => stars.has(p)) && !held && (
        <button
          type="button"
          class="iconbtn sm ma-back"
          aria-label="Put the docs back"
          {...tip("Put the docs you moved back in their places")}
          onClick={back}
        >
          <Undo size={14} />
        </button>
      )}
      <svg
        role="img"
        viewBox={`${box.x0} ${box.y0} ${size.w} ${size.h}`}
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
              onPointerDown={(e) => {
                if (e.button === 0) {
                  e.currentTarget.setPointerCapture(e.pointerId);
                  drag.current = {
                    from: { x: e.clientX, y: e.clientY },
                    at: { x, y },
                    moved: false,
                  };
                }
              }}
              onPointerMove={(e) => move(e, s.path)}
              onLostPointerCapture={() => {
                if (drag.current?.moved) {
                  keep(put);
                }
                setHeld(undefined);
              }}
              onClick={(e) => {
                e.stopPropagation();
                const { moved } = drag.current ?? {};
                drag.current = undefined;
                if (!moved) {
                  go({ view: "docs", entry, doc: s.path });
                }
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
