import { leads } from "@treefy/core";
import type { Catalog, Review } from "@treefy/core";
import { useEffect, useRef, useState } from "preact/hooks";

import { Undo } from "../../shared/icons";
import { peek } from "../../shared/named";
import { outline } from "../../shared/outline";
import { still } from "../../shared/scroll";
import { tip } from "../../shared/Tip";
import { store as kept, zoomOf } from "../../shared/util";
import { name } from "../../store";
import { Glyph } from "../graph/Graph";
import { docsGraph } from "../graph/graphs";
import { lighting, sky } from "../prs/stars";
import { galaxy } from "./galaxy";

type Pt = { x: number; y: number };
/** Where the map stands: how far it was dragged, in its own units, and how much larger than whole it's drawn. */
type Sky = Pt & { k: number };
const WHOLE: Sky = { x: 0, y: 0, k: 1 };
/** The most a wheel draws it larger. */
const CLOSEST = 6;
/** How long after a scroll of the page the wheel is still the page's, as the atlas passes under the pointer, in milliseconds. */
const PASSING = 300;
/** The room left around the outermost docs, their dots in it; and the least the map is wide and high, so a few docs aren't drawn huge. */
const PAD = 48;
const [LEAST_W, LEAST_H] = [420, 270];
/** How high it's drawn, as its sheet has it: what a doc's size on screen is told by. */
const HIGH = 264;
/** How much wider than high it's drawn, as the card is. */
const WIDE = 1.4;

/** A line between two docs: what hangs from what straight, a link between two bent toward the middle, out of the others' way. */
const lineOf = (bent: boolean, a: Pt, b: Pt) =>
  bent
    ? `M${a.x} ${a.y}Q${(a.x + b.x) * 0.3} ${(a.y + b.y) * 0.3} ${b.x} ${b.y}`
    : `M${a.x} ${a.y}L${b.x} ${b.y}`;

/** The last map laid out, kept so the page opens again with it. */
let made:
  | { cat: Catalog; review?: Review; map: ReturnType<typeof lay> }
  | undefined;
/** A catalog's map, lit by a review: laid out once for them. */
function mapOf(cat: Catalog, review?: Review) {
  if (made?.cat !== cat || made.review !== review) {
    made = { cat, review, map: lay(cat, review) };
  }
  return made.map;
}

/** The docs strewn around their root (galaxy.ts), what hangs from what, and the way to a change lit. */
function lay(cat: Catalog, review?: Review) {
  const lit = lighting(review);
  const { attach, cross, stars } = sky(cat, lit);
  const path = new Set([...leads(attach, lit.changed), ...lit.changed]);
  const rows = outline(cat);
  const { edges } = docsGraph(rows, lit.changed, path, cross);
  const all = rows.map((row) => ({ ...row, ...stars.get(row.path)! }));
  const at = galaxy(all);
  const docs = all.map(({ path: id, depth, loose, ...d }, i) => ({
    ...d,
    id,
    loose,
    root: depth === 0 && !loose,
    changed: lit.changed.has(id),
    x: at[i]!.x * WIDE,
    y: at[i]!.y,
  }));
  const ends = (of: "x" | "y", least: number) => {
    const from = Math.min(...docs.map((d) => d[of] - d.r)) - PAD;
    const to = Math.max(...docs.map((d) => d[of] + d.r)) + PAD;
    const more = Math.max(0, least - (to - from));
    return [from - more / 2, to - from + more] as const;
  };
  const [[x, w], [y, h]] = [ends("x", LEAST_W), ends("y", LEAST_H)];
  // Of many docs each is still a star to see and to press, not a speck
  const least = h / HIGH;
  for (const d of docs) {
    d.r = Math.max(d.r, least * (d.root ? 9 : d.changed ? 5.5 : 4));
  }
  return { docs, edges, box: { x, y, w, h } };
}

/**
 * The atlas, small: stars (docs), their node dots, the attach tree and cross-links, lit along the paths to a change. It grows into place as it
 * comes, then holds still. A doc dragged stays where it's dropped, and the room around the docs dragged moves the whole map,
 * both kept in this browser by project until a button in the corner puts all back. The wheel zooms it at the pointer; whole again, a
 * wheel down scrolls the page, and so does one that was scrolling it as the atlas came under the pointer. Pressed, a doc opens in place.
 */
export function MiniAtlas({ cat, review }: { cat: Catalog; review?: Review }) {
  const { docs, edges, box } = mapOf(cat, review);
  // Names of their own: places kept before this map had its shape (galaxy.ts) are of another
  const key = `treefy:galaxy:${name.value}`;
  const [put, setPut] = useState(() => kept.get<Record<string, Pt>>(key, {}));
  const skyKey = `treefy:galaxy-view:${name.value}`;
  const [at, setAt] = useState<Sky>(() => ({
    ...WHOLE,
    ...kept.get<Partial<Sky>>(skyKey, WHOLE),
  }));
  const [held, setHeld] = useState<string>();
  // The doc under the pointer, and where its name goes
  const [on, setOn] = useState<{ id: string; title: string } & Pt>();
  const svg = useRef<SVGSVGElement>(null);
  // A press, and whether it moved enough to be a drag: the click after one opens nothing
  const drag = useRef<{ from: Pt; at: Pt; moved: boolean }>(undefined);
  const places = new Map(docs.map((d) => [d.id, put[d.id] ?? d]));
  const keep = (all: Record<string, Pt>) => (setPut(all), kept.set(key, all));

  const within = (v: number, a: number, b: number) =>
    Math.min(b, Math.max(a, v));
  /** The map where it's asked to be, never so far that the middle of the card leaves it. */
  const settled = ({ x, y, k }: Sky): Sky => ({
    x: within(x, (box.w / 2) * (1 / k - 2), box.w / (2 * k)),
    y: within(y, (box.h / 2) * (1 / k - 2), box.h / (2 * k)),
    k,
  });
  /** What of it shows, as the svg's viewBox has it. */
  const view = {
    x: box.x - at.x,
    y: box.y - at.y,
    w: box.w / at.k,
    h: box.h / at.k,
  };
  /** How near the card's edge a doc is dropped at most, the same on screen at any zoom. */
  const pad = 40 / at.k;

  /** A doc's nodes and its glyph, once it's drawn large enough to tell them: a map of many shows them as you come closer. */
  const seen = (r: number) => (r * at.k * HIGH) / box.h >= 9;

  const room = useRef<HTMLDivElement>(null);
  const wheel = useRef<(e: WheelEvent) => void>(undefined);
  wheel.current = (e) => {
    const k = within(at.k * Math.exp(-e.deltaY * 0.0016), 1, CLOSEST);
    if (k === at.k) {
      return;
    }
    e.preventDefault();
    setOn(undefined);
    // What's under the pointer stays under it
    const to = new DOMPoint(e.clientX, e.clientY).matrixTransform(
      svg.current!.getScreenCTM()!.inverse()
    );
    const next = settled({
      x: box.x - to.x + ((to.x - view.x) * at.k) / k,
      y: box.y - to.y + ((to.y - view.y) * at.k) / k,
      k,
    });
    setAt(next);
    kept.set(skyKey, next);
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

  const grab = (e: PointerEvent, from: Pt) => {
    if (e.button === 0) {
      (e.currentTarget as Element).setPointerCapture(e.pointerId);
      drag.current = {
        from: { x: e.clientX, y: e.clientY },
        at: from,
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
    setOn(undefined);
    const r = svg.current!.getBoundingClientRect();
    const scale = Math.min(r.width / box.w, r.height / box.h) * at.k;
    return { x: d.at.x + dx / scale, y: d.at.y + dy / scale };
  };
  /** A drag let go of: kept, if it moved. */
  const drop = (keepIt: () => void) => {
    if (drag.current?.moved) {
      keepIt();
    }
    setHeld(undefined);
  };
  /** The map and every doc back to their own places, gliding there. */
  const back = () => {
    const [from, off] = [put, at];
    kept.set(key, {});
    kept.set(skyKey, WHOLE);
    if (still()) {
      setAt(WHOLE);
      return setPut({});
    }
    let t0: number | undefined;
    const step = (now: number) => {
      t0 ??= now;
      const t = Math.min(1, (now - t0) / 350);
      const k = 1 - (1 - t) ** 3;
      setAt({
        x: off.x * (1 - k),
        y: off.y * (1 - k),
        k: off.k + (1 - off.k) * k,
      });
      setPut(
        t === 1
          ? {}
          : Object.fromEntries(
              docs.flatMap((d) => {
                const a = from[d.id];
                return a
                  ? [
                      [
                        d.id,
                        { x: a.x + (d.x - a.x) * k, y: a.y + (d.y - a.y) * k },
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
  const moved =
    docs.some((d) => put[d.id]) || !!at.x || !!at.y || at.k > WHOLE.k;
  return (
    <div class="mini-atlas" ref={room}>
      {/* The room around the docs, under them: a finger on it scrolls the page */}
      <div
        class={`ma-room ${held === "" ? "held" : ""}`}
        onPointerDown={(e) => e.pointerType !== "touch" && grab(e, at)}
        onPointerMove={(e) => {
          const to = move(e, "");
          if (to) {
            setAt(settled({ ...to, k: at.k }));
          }
        }}
        onLostPointerCapture={() => drop(() => kept.set(skyKey, at))}
      />
      {moved && held === undefined && (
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
        aria-label="The tree docs, around their root"
      >
        {edges.map((e) => {
          const [a, b] = [places.get(e.from), places.get(e.to)];
          const near = on && (e.from === on.id || e.to === on.id);
          return a && b ? (
            <path
              key={`${e.from}>${e.to}`}
              class={`ma-edge ${e.kind} ${e.lit ? "lit" : ""} ${near ? "near" : ""}`}
              d={lineOf(e.kind === "cross", a, b)}
            />
          ) : null;
        })}
        {docs.map((d) => {
          const { x, y } = places.get(d.id)!;
          return (
            <g
              key={d.id}
              data-at={JSON.stringify({ doc: d.id })}
              class={`a-doc ${d.root ? "root" : ""} ${d.changed ? "changed" : ""} ${d.loose ? "orphan" : ""} ${held === d.id ? "held" : ""}`}
              transform={`translate(${x},${y})`}
              onPointerDown={(e) => grab(e, { x, y })}
              onPointerMove={(e) => {
                const to = move(e, d.id);
                if (to) {
                  setPut({
                    ...put,
                    [d.id]: {
                      x: within(to.x, view.x + pad, view.x + view.w - pad),
                      y: within(to.y, view.y + pad, view.y + view.h - pad),
                    },
                  });
                }
              }}
              onLostPointerCapture={() => drop(() => keep(put))}
              onPointerEnter={(e) => {
                if (drag.current?.moved && e.buttons) {
                  return;
                }
                const r = e.currentTarget
                  .querySelector(".disc")!
                  .getBoundingClientRect();
                const box = room.current!.getBoundingClientRect();
                const z = zoomOf();
                setOn({
                  id: d.id,
                  title: d.title,
                  x: (r.left + r.width / 2 - box.left) / z,
                  y: (r.top - box.top) / z,
                });
              }}
              onPointerLeave={() => setOn(undefined)}
              onClick={(e) => {
                const was = drag.current?.moved;
                drag.current = undefined;
                if (!was) {
                  setOn(undefined);
                  peek({ doc: d.id }, e.currentTarget);
                }
              }}
            >
              <g class="ma-star">
                <circle class="disc" r={d.r} />
                {seen(d.r) && (
                  <>
                    {d.dots.map((tone, k) => {
                      const a = (k / d.dots.length) * 2 * Math.PI - Math.PI / 2;
                      const far = d.r + (d.dots.length > 40 && k % 2 ? 14 : 8);
                      return (
                        <circle
                          key={k}
                          class={`a-dot ${tone ?? ""}`}
                          cx={Math.cos(a) * far}
                          cy={Math.sin(a) * far}
                          r={1.8}
                        />
                      );
                    })}
                    <g class="glyph" transform="translate(-7,-7)">
                      <Glyph />
                    </g>
                  </>
                )}
              </g>
            </g>
          );
        })}
      </svg>
      {on && (
        <span
          class="ma-name"
          style={{ left: `${on.x}px`, top: `${on.y}px` }}
          aria-hidden="true"
        >
          {on.title}
        </span>
      )}
    </div>
  );
}
