import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";

import { guess, track } from "../../shared/graph";
import type {
  Font,
  GEdge,
  GNode,
  Ground,
  Measure,
  Plan,
  Shape,
} from "../../shared/graph";

/** The atlas's fonts, as its stylesheet sets them, and their letter spacing per character. */
const FONTS: Record<Font, [string, number]> = {
  name: ["500 12px Geist, ui-sans-serif, system-ui, sans-serif", -0.12],
  strong: ["700 12px Geist, ui-sans-serif, system-ui, sans-serif", -0.12],
  sub: ['10.5px "Geist Mono", ui-monospace, monospace', 0],
  label: ["600 11px Geist, ui-sans-serif, system-ui, sans-serif", 0.44],
};
const widths = new Map<string, number>();
let pen: CanvasRenderingContext2D | null | undefined;
/** How wide a text draws in the atlas, measured by a canvas once and remembered; a guess where there is no canvas. */
export const measure: Measure = (text, font) => {
  const key = `${font}${text}`;
  let w = widths.get(key);
  if (w === undefined) {
    pen ??= document.createElement("canvas").getContext("2d");
    if (!pen) {
      return guess(text, font);
    }
    pen.font = FONTS[font][0];
    w =
      pen.measureText(font === "label" ? text.toUpperCase() : text).width +
      FONTS[font][1] * text.length;
    widths.set(key, w);
  }
  return w;
};
/** Forgets the widths measured before the fonts loaded, when the canvas drew them in a fallback. */
export const remeasure = () => widths.clear();

/** Whether the reader asked for less motion: then every move is instant. */
export const calm = () =>
  matchMedia("(prefers-reduced-motion: reduce)").matches;

type Pt = { x: number; y: number };
const f1 = (v: number) => Math.round(v * 10) / 10;

/** A line between two docs: what hangs from what straight, a cross-link bent away from it, so lines that share ends don't hide each other. */
function edgePath(e: GEdge, a: Pt, b: Pt) {
  const [from, to] = [`M ${f1(a.x)} ${f1(a.y)}`, `${f1(b.x)} ${f1(b.y)}`];
  if (e.kind !== "cross") {
    return `${from} L ${to}`;
  }
  const x = (a.x + b.x) / 2 - (b.y - a.y) * 0.18;
  const y = (a.y + b.y) / 2 + (b.x - a.x) * 0.18;
  return `${from} Q ${f1(x)} ${f1(y)} ${to}`;
}

/**
 * A PR's marker: its state as the shape and fill in a ring of its line's color, and what it carries: a red ring when it conflicts, its
 * checks while they fail or run, an amber mark when its parent moved on. Each mark pops in as it comes.
 */
export function Marker({ n }: { n: GNode }) {
  const m = n.marks ?? {};
  return (
    <>
      {m.clash && <circle class="gm-clash" r={11.5} />}
      <circle class="gm-ring" r={8} />
      <circle class="gm-pr" r={4.6} />
      {n.state === "merged" && (
        <path class="gm-ink" d="M -2.4 0.1 L -0.7 1.8 L 2.5 -1.7" />
      )}
      {n.state === "closed" && (
        <path class="gm-ink" d="M -2.2 -2.2 L 2.2 2.2 M 2.2 -2.2 L -2.2 2.2" />
      )}
      {m.restack && (
        <g class="gm-restack" transform="translate(-7.2 6.8)">
          <circle r={4} />
          <path d="M -1.9 0.3 A 1.9 1.9 0 1 1 0.4 1.85 M -1.9 0.3 L -2.3 -1.3 M -1.9 0.3 L -0.4 -0.2" />
        </g>
      )}
      {m.checks && (
        <g
          key={m.checks}
          class={`gm-chk ${m.checks}`}
          transform="translate(7.2 6.8)"
        >
          <circle r={4.2} />
          {m.checks === "pass" ? (
            <path d="M -1.9 0.1 L -0.5 1.5 L 2 -1.3" />
          ) : m.checks === "fail" ? (
            <path d="M -1.5 -1.5 L 1.5 1.5 M 1.5 -1.5 L -1.5 1.5" />
          ) : (
            <circle class="gm-run" r={1.6} />
          )}
        </g>
      )}
    </>
  );
}

/** A line's color, as the stylesheet sets it for each theme. */
export const tint = (hue?: number) =>
  hue === undefined ? undefined : { "--c": `var(--line-${hue})` };

/** A tree doc's glyph: a root and two branches. */
export const Glyph = () => (
  <svg
    width="14"
    height="14"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    stroke-width="2"
    stroke-linecap="round"
  >
    <path d="M5 4v16M5 9h7M5 16h7" />
    <circle cx="15" cy="9" r="2.2" />
    <circle cx="15" cy="16" r="2.2" />
  </svg>
);

/** A doc as a star: its disc, sized by its tree, ringed by a dot for each node, green, red or amber by its part in a change. */
function Star({ n }: { n: GNode }) {
  const r = n.r ?? 16;
  const dots = n.dots ?? [];
  return (
    <>
      <circle class="g-hit" r={r + 14} />
      {n.state === "chg" && <circle class="a-pulse" r={r + 4} />}
      <g class="g-mk">
        {dots.map((tone, i) => {
          const ring = dots.length > 40 && i % 2 ? r + 14 : r + 8;
          const a = (i / dots.length) * 2 * Math.PI - Math.PI / 2;
          return (
            <circle
              key={i}
              class={`a-dot ${tone ?? ""}`}
              cx={f1(Math.cos(a) * ring)}
              cy={f1(Math.sin(a) * ring)}
              r={2.2}
            />
          );
        })}
        <circle class="disc" r={r} />
        <g class="glyph" transform="translate(-7 -7)">
          <Glyph />
        </g>
      </g>
    </>
  );
}

interface Motion {
  raf: number;
  /** Each node on its way from where it was to where the shape puts it. */
  tween?: { from: Map<string, Pt>; to: Map<string, Pt>; t0: number };
  /** A node pressed, and whether it has moved enough to be dragged. */
  drag?: {
    id: string;
    x: number;
    y: number;
    dx: number;
    dy: number;
    moved: boolean;
  };
  /** A drag just ended: the click that follows it picks nothing. */
  dragged: boolean;
}

/**
 * A graph as a shape lays it out: its ground (trunks and lines, rings), the lines between nodes, and the nodes, PRs as markers and docs
 * as stars, with their names. Nodes move: to their places as those change, and under the pointer, a dragged one pinned where it's
 * dropped. Metro's lines and joins follow their stations as they move.
 * Hovering a node lights it, its neighbors and the lines between them. Pressing a node picks it; pressing it twice opens it. Their
 * places are written straight to the page each frame, from `live`, which the atlas reads to center on one.
 */
export function GraphDraw({
  shape,
  plan: p,
  nodes,
  edges,
  docs,
  sel,
  near,
  live,
  toWorld,
  pins,
  news,
  onPins,
  onPick,
  onOpen,
  onHover,
}: {
  shape: Shape;
  plan: Plan;
  nodes: GNode[];
  edges: GEdge[];
  docs: boolean;
  sel?: string;
  /** The nodes to keep bright, the rest dimmed: what a pick or a filter leaves. */
  near?: ReadonlySet<string>;
  live: Map<string, Pt>;
  /** A point on the page, in the graph's own units. */
  toWorld: (x: number, y: number) => Pt;
  /** Where nodes were dropped: a drop adds one, and the plan keeps them. */
  pins: Map<string, Pt>;
  /** Whether a PR changed since you looked at it: its name bold. */
  news?: (id: string) => boolean;
  /** A node was dropped, and pinned. */
  onPins: () => void;
  onPick: (id: string) => void;
  onOpen: (id: string) => void;
  onHover?: (id?: string, e?: PointerEvent) => void;
}) {
  const root = useRef<SVGGElement>(null);
  const m = useRef<Motion>({ raf: 0, dragged: false }).current;
  // oxlint-disable-next-line eslint/no-unused-vars -- set in the pointer handlers below, inside comma expressions oxlint misses
  const [hover, setHover] = useState<string>();
  // In metro, a stack is the lines themselves
  const drawn = useMemo(() => edges.filter((e) => e.kind !== "stack"), [edges]);
  const els = useRef<{
    nodes: [string, Element][];
    edges: [GEdge, Element][];
    tracks: [Ground, Element][];
  }>({ nodes: [], edges: [], tracks: [] });

  const paint = () => {
    for (const [id, el] of els.current.nodes) {
      const q = live.get(id);
      if (q) {
        el.setAttribute("transform", `translate(${f1(q.x)} ${f1(q.y)})`);
      }
    }
    for (const [e, el] of els.current.edges) {
      const [a, b] = [live.get(e.from), live.get(e.to)];
      if (a && b) {
        el.setAttribute("d", edgePath(e, a, b));
      }
    }
    // Metro's lines through where their stations are now
    for (const [g, el] of els.current.tracks) {
      const d = track(g, (id) => live.get(id));
      if (d) {
        el.setAttribute("d", d);
      }
    }
  };
  const frame = (t: number) => {
    m.raf = 0;
    let busy = false;
    const tw = m.tween;
    if (tw) {
      const k = Math.min(1, (t - tw.t0) / 380);
      const e = 1 - (1 - k) ** 4;
      for (const [id, b] of tw.to) {
        const [a, q] = [tw.from.get(id), live.get(id)];
        if (a && q && id !== m.drag?.id) {
          [q.x, q.y] = [a.x + (b.x - a.x) * e, a.y + (b.y - a.y) * e];
        }
      }
      if (k < 1) {
        busy = true;
      } else {
        m.tween = undefined;
      }
    }
    paint();
    if (busy) {
      m.raf = requestAnimationFrame(frame);
    }
  };
  const kick = () => {
    if (!m.raf) {
      m.raf = requestAnimationFrame(frame);
    }
  };
  useEffect(() => () => cancelAnimationFrame(m.raf), []);

  /** Every node on its way to where the shape puts it, a pinned one to its pin; at once for new nodes, or with less motion. */
  const arrive = () => {
    const to = new Map<string, Pt>();
    for (const [id, q] of p.pos) {
      to.set(id, pins.get(id) ?? q);
    }
    const from = new Map<string, Pt>();
    for (const [id, q] of live) {
      if (to.has(id)) {
        from.set(id, { ...q });
      } else {
        live.delete(id);
      }
    }
    for (const [id, q] of to) {
      if (!live.has(id)) {
        live.set(id, { ...q });
      }
    }
    m.tween = undefined;
    if (calm() || !from.size) {
      for (const [id, q] of to) {
        Object.assign(live.get(id)!, q);
      }
      return;
    }
    m.tween = { from, to, t0: performance.now() };
    kick();
  };
  useLayoutEffect(arrive, [p]);
  // After each render: the elements to move, then their places now
  useLayoutEffect(() => {
    const g = root.current!;
    els.current.nodes = [
      ...g.querySelectorAll(":scope > .g-nodes > [data-id]"),
    ].map((el) => [(el as SVGElement).dataset.id!, el]);
    els.current.edges = [...g.querySelectorAll(":scope > .g-edges > path")].map(
      (el, i) => [drawn[i]!, el]
    );
    els.current.tracks = [
      ...g.querySelectorAll(":scope > .g-ground [data-g]"),
    ].map((el) => [p.ground[Number((el as SVGElement).dataset.g)]!, el]);
    paint();
  });

  const press = (e: PointerEvent, id: string) => {
    const q = live.get(id);
    if (e.button !== 0 || !q) {
      return;
    }
    e.stopPropagation();
    onHover?.();
    (e.currentTarget as Element).setPointerCapture(e.pointerId);
    const w = toWorld(e.clientX, e.clientY);
    m.dragged = false;
    m.drag = {
      id,
      x: e.clientX,
      y: e.clientY,
      dx: w.x - q.x,
      dy: w.y - q.y,
      moved: false,
    };
  };
  const move = (e: PointerEvent) => {
    const d = m.drag;
    if (!d) {
      return;
    }
    if (!d.moved) {
      // A press that barely moves is still a press
      if (Math.hypot(e.clientX - d.x, e.clientY - d.y) < 4) {
        return;
      }
      d.moved = true;
      (e.currentTarget as Element).classList.add("held");
    }
    const [w, q] = [toWorld(e.clientX, e.clientY), live.get(d.id)];
    if (!q) {
      return;
    }
    const [x, y] = [w.x - d.dx, w.y - d.dy];
    Object.assign(q, { x, y });
    paint();
    kick();
  };
  const release = (e: PointerEvent) => {
    const d = m.drag;
    m.drag = undefined;
    if (!d?.moved) {
      return;
    }
    m.dragged = true;
    (e.currentTarget as Element).classList.remove("held");
    const q = live.get(d.id);
    if (!q) {
      return;
    }
    // It stays where it's dropped
    pins.set(d.id, { x: q.x, y: q.y });
    onPins();
    paint();
    kick();
  };

  // What a hovered node lights: itself, its neighbors and the lines between them
  const around = useMemo(() => {
    const out = new Map<string, Set<string>>();
    for (const e of edges) {
      out.set(e.from, (out.get(e.from) ?? new Set()).add(e.to));
      out.set(e.to, (out.get(e.to) ?? new Set()).add(e.from));
    }
    return out;
  }, [edges]);
  // A node gone while under the pointer lights nothing
  const at = hover && p.pos.has(hover) ? hover : undefined;
  const bright = at ? new Set([at, ...(around.get(at) ?? [])]) : near;
  const lead = at ?? (near ? sel : undefined);
  const look = docs ? "star" : "dot";
  // What a node is, for the review session to mention
  const at$ = (id: string) => JSON.stringify(docs ? { doc: id } : { pr: id });
  // Each node's line color: a metro line and join take their station's
  const hueOf = useMemo(
    () => new Map(nodes.map((n) => [n.id, n.hue])),
    [nodes]
  );
  return (
    <g ref={root} class={`graph ${shape} ${look}s ${at ? "hovering" : ""}`}>
      <g class="g-ground" key={shape}>
        {p.ground.map((g, i) => {
          if (g.kind === "ring") {
            return (
              <circle key={i} class="g-ring" cx={g.cx} cy={g.cy} r={g.r} />
            );
          }
          const hue = g.kind === "trunk" ? undefined : hueOf.get(g.at!);
          return (
            <g key={i}>
              <path
                class={`g-${g.kind} ${g.state ?? ""} ${hue === undefined ? "" : "hued"}`}
                style={tint(hue)}
                d={g.d}
                data-g={g.kind === "trunk" ? undefined : i}
              />
              {g.kind === "trunk" && (
                <text class="g-label" x={g.lx} y={g.ly}>
                  {g.label}
                </text>
              )}
            </g>
          );
        })}
      </g>
      <g class="g-edges">
        {drawn.map((e, i) => {
          const on = bright?.has(e.from) && bright.has(e.to);
          const hot = lead && (e.from === lead || e.to === lead) && on;
          return (
            <path
              key={`${e.kind}:${e.from}>${e.to}`}
              class={`g-edge ${e.kind} ${e.lit ? "lit" : ""} ${hot ? "hot" : bright && !on ? "dim" : ""}`}
              style={{ "--i": Math.min(i, 40) }}
            />
          );
        })}
      </g>
      <g class="g-nodes">
        {nodes.map((n, i) => {
          const l = p.labels.get(n.id);
          if (!l) {
            return null;
          }
          const cls = `a-doc g-node ${look} ${docs ? "doc" : "pr"} ${n.state} ${sel === n.id ? "sel" : ""} ${at === n.id ? "hot" : ""} ${bright && !bright.has(n.id) ? "dim" : ""}`;
          return (
            <g
              key={n.id}
              data-id={n.id}
              class={cls}
              style={tint(n.hue)}
              data-at={at$(n.id)}
              onPointerDown={(e) => press(e as unknown as PointerEvent, n.id)}
              onPointerMove={(e) =>
                m.drag
                  ? move(e as unknown as PointerEvent)
                  : onHover?.(n.id, e as unknown as PointerEvent)
              }
              onPointerUp={(e) => release(e as unknown as PointerEvent)}
              onPointerCancel={(e) => release(e as unknown as PointerEvent)}
              onPointerEnter={(e) => (
                m.drag || setHover(n.id),
                onHover?.(n.id, e as unknown as PointerEvent)
              )}
              onPointerLeave={() => (
                m.drag || setHover(undefined),
                onHover?.()
              )}
              onClick={(e) => {
                e.stopPropagation();
                if (m.dragged) {
                  m.dragged = false;
                } else {
                  onPick(n.id);
                }
              }}
              onDblClick={() => m.dragged || onOpen(n.id)}
            >
              {!docs && <title>{n.label}</title>}
              {pins.has(n.id) && (
                <circle class="g-pin" r={docs ? (n.r ?? 16) + 19 : 15} />
              )}
              {sel === n.id && !docs && <circle class="g-halo" r={15} />}
              <g class="g-pop" style={{ "--i": Math.min(i, 30) }}>
                {docs ? (
                  <Star n={n} />
                ) : (
                  <>
                    <circle class="g-hit" r={14} />
                    <g class="g-mk">
                      <Marker n={n} />
                    </g>
                  </>
                )}
                <text
                  class={`g-name ${news?.(n.id) ? "news" : ""}`}
                  x={l.x}
                  y={l.y}
                  text-anchor={l.anchor}
                >
                  {l.name}
                </text>
                {l.sub && (
                  <text class="g-sub" x={l.x} y={l.sy} text-anchor={l.anchor}>
                    {l.sub}
                  </text>
                )}
              </g>
            </g>
          );
        })}
      </g>
    </g>
  );
}
