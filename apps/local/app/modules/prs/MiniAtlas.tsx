import { leads } from "@treefy/core";
import type { Catalog, Review } from "@treefy/core";
import { useMemo } from "preact/hooks";

import { Glyph } from "../graph/Graph";
import { layout, lighting } from "./stars";

/** The atlas, small and still, for the overview: stars (docs), their node dots, the attach tree and cross-links, lit along the paths to a change. */
export function MiniAtlas({ cat, review }: { cat: Catalog; review?: Review }) {
  const lit = useMemo(() => lighting(review), [review]);
  const { stars, edges, attach, box } = useMemo(
    () => layout(cat, lit),
    [cat, lit]
  );
  const path = useMemo(
    () => new Set([...leads(attach, lit.changed), ...lit.changed]),
    [attach, lit]
  );
  return (
    <svg
      viewBox={`${box.x0} ${box.y0} ${box.x1 - box.x0} ${box.y1 - box.y0}`}
      style={{ width: "100%", height: "220px", display: "block" }}
      aria-label="The tree docs as an atlas"
    >
      {edges.map((e) => (
        <path
          key={`${e.from}>${e.to}`}
          class={`a-edge ${e.cross ? "cross" : ""} ${!e.cross && path.has(e.to) && path.has(e.from) ? "lit" : ""}`}
          d={e.d}
        />
      ))}
      {[...stars.values()].map((s) => (
        <g
          key={s.path}
          data-at={JSON.stringify({ doc: s.path })}
          class={`a-doc ${s.root ? "root" : ""} ${lit.changed.has(s.path) ? "changed" : ""} ${s.loose ? "orphan" : ""}`}
        >
          {s.dots.map((d, i) => (
            <circle
              key={i}
              class={`a-dot ${d.tone ?? ""}`}
              cx={d.x}
              cy={d.y}
              r={1.6}
            />
          ))}
          <circle class="disc" cx={s.x} cy={s.y} r={s.r} />
          <g class="glyph" transform={`translate(${s.x - 7},${s.y - 7})`}>
            <Glyph />
          </g>
        </g>
      ))}
    </svg>
  );
}
