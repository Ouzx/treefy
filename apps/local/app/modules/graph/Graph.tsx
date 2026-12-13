import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";

import {
  guess,
  hues,
  settled,
  simulate,
  step,
  track,
} from "../../shared/graph";
import type {
  Font,
  GEdge,
  GNode,
  Ground,
  Measure,
  Plan,
  Shape,
  Sim,
} from "../../shared/graph";
import type { OutlineRow } from "../../shared/outline";
import type { Pr, PrGraph, PrLink } from "../../types";

/**
 * The tree docs as a graph: each hangs from its parent in the root tree, cross-links between them; lanes and islands by the area of
 * the root tree each is in, the root's child it hangs under. `lit` holds the docs on the way to a change, and their lines light up.
 */
export function docsGraph(
  rows: OutlineRow[],
  changed: ReadonlySet<string>,
  lit: ReadonlySet<string>,
  cross: { from: string; to: string }[]
) {
  const up: string[] = [];
  const titles = new Map(rows.map((r) => [r.path, r.title]));
  const nodes: GNode[] = rows.map((r) => {
    up[r.depth] = r.path;
    up.length = r.depth + 1;
    const area = titles.get(up[Math.min(1, r.depth)]!) ?? r.title;
    return {
      id: r.path,
      label: r.title,
      sub: r.path,
      state:
        r.depth === 0 && !r.loose
          ? "root"
          : r.loose
            ? "loose"
            : changed.has(r.path)
              ? "chg"
              : lit.has(r.path)
                ? "lit"
                : "plain",
      ...(r.depth > 0 && { parent: up[r.depth - 1] }),
      lane: area,
      group: area,
    };
  });
  const edges: GEdge[] = [
    ...nodes.flatMap((n): GEdge[] =>
      n.parent
        ? [
            {
              from: n.parent,
              to: n.id,
              kind: "tree",
              ...(lit.has(n.parent) && lit.has(n.id) && { lit: true }),
            },
          ]
        : []
    ),
    ...cross.map((c): GEdge => ({ ...c, kind: "cross" })),
  ];
  return { nodes, edges };
}

/**
 * The PRs as a graph: each on the one it's stacked on, else on the branch it merges into, the PRs it names, the links you drew. Lanes:
 * a stack's own, else its base's; islands: the flow most of its files are in, so PRs on one flow sit together. Each its line's color,
 * and its checks, a conflict and a parent that moved on, for its marker.
 */
export function prsGraph(
  g: PrGraph,
  links: PrLink[],
  flowOf: (file: string) => string | undefined
) {
  const byId = new Map(g.prs.map((p) => [p.id, p]));
  const top = (id: string): string => {
    const up = byId.get(id)?.parent;
    return up && byId.has(up) ? top(up) : id;
  };
  // On the PR it's stacked on while that one shows, else on the branch it merges into
  const on = (p: Pr) => (p.parent && byId.has(p.parent) ? p.parent : undefined);
  const nodes: GNode[] = g.prs.map((p) => {
    const stacked = !!on(p) || g.prs.some((q) => on(q) === p.id);
    const tally = new Map<string, number>();
    for (const f of p.files) {
      const flow = flowOf(f);
      if (flow) {
        tally.set(flow, (tally.get(flow) ?? 0) + 1);
      }
    }
    const main = [...tally].sort((a, b) => b[1] - a[1])[0]?.[0];
    return {
      id: p.id,
      // A branch with no PR yet by its name, said so, its newest commit beneath; drawn dimmer (.g-node.local)
      label: p.number
        ? `#${p.number} ${p.title}`
        : p.state === "local"
          ? p.head
          : p.title,
      sub:
        p.state === "local"
          ? `no PR yet · ${p.title}`
          : [p.author, p.head].filter(Boolean).join(" · "),
      state: p.state,
      ...(on(p) ? { parent: on(p) } : { base: p.base }),
      time: Date.parse(p.created) || 0,
      lane: stacked
        ? `stack on ${byId.get(top(p.id))!.head}`
        : `into ${p.base}`,
      group: main ?? "No flow",
      marks: {
        ...(p.checks && { checks: p.checks.state }),
        ...((p.merge === "conflicts" || !!p.conflicts?.length) && {
          clash: true,
        }),
        ...(p.restack && { restack: true }),
      },
    };
  });
  const hue = hues(nodes);
  for (const n of nodes) {
    n.hue = hue.get(n.id);
  }
  const edges: GEdge[] = [
    ...g.prs.flatMap((p): GEdge[] =>
      on(p) ? [{ from: p.parent!, to: p.id, kind: "stack" }] : []
    ),
    ...g.prs.flatMap((p) =>
      p.mentions
        .filter((m) => byId.has(m))
        .map((m): GEdge => ({ from: p.id, to: m, kind: "mention" }))
    ),
    ...links
      .filter((l) => byId.has(l.from) && byId.has(l.to))
      .map((l): GEdge => ({ from: l.from, to: l.to, kind: "link" })),
  ];
  return { nodes, edges };
}

/** The atlas's fonts, as its stylesheet sets them, and their letter spacing per character. */
const FONTS: Record<Font, [string, number]> = {
  name: ["500 12px Geist, ui-sans-serif, system-ui, sans-serif", -0.12],
  strong: ["700 12px Geist, ui-sans-serif, system-ui, sans-serif", -0.12],
  sub: ['10.5px "Geist Mono", ui-monospace, monospace', 0],
  label: ["600 11px Geist, ui-sans-serif, system-ui, sans-serif", 0.44],
  hub: ['600 11.5px "Geist Mono", ui-monospace, monospace', 0],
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

/**
 * A line between two places as a shape draws it: what hangs from what straight, a hub's spokes too, cards on one row edge to edge,
 * the rest bent away from the straight line, so lines that share ends don't hide each other; an arrow stops at the marker it points to.
 */
function edgePath(shape: Shape, e: GEdge, a: Pt, b: Pt, card: Plan["card"]) {
  const straight =
    e.kind === "base" ||
    ((e.kind === "stack" || e.kind === "tree") && shape !== "islands");
  if (shape === "lanes" && straight && Math.abs(a.y - b.y) < 1) {
    const s = Math.sign(b.x - a.x) || 1;
    return `M ${f1(a.x + (s * card.w) / 2)} ${f1(a.y)} L ${f1(b.x - (s * card.w) / 2)} ${f1(b.y)}`;
  }
  const cut =
    e.kind === "stack" || e.kind === "link"
      ? shape === "lanes"
        ? card.h / 2 + 2
        : 11
      : 0;
  const to = (from: Pt) => {
    const d = Math.hypot(b.x - from.x, b.y - from.y) || 1;
    return `${f1(b.x - ((b.x - from.x) / d) * cut)} ${f1(b.y - ((b.y - from.y) / d) * cut)}`;
  };
  if (straight) {
    return `M ${f1(a.x)} ${f1(a.y)} L ${to(a)}`;
  }
  const c = {
    x: (a.x + b.x) / 2 - (b.y - a.y) * 0.18,
    y: (a.y + b.y) / 2 + (b.x - a.x) * 0.18,
  };
  return `M ${f1(a.x)} ${f1(a.y)} Q ${f1(c.x)} ${f1(c.y)} ${to(c)}`;
}

/**
 * A node's marker: a doc's part in a change; a PR's state as the shape and fill in a ring of its line's color, and what it carries:
 * a red ring when it conflicts, its checks' glyph, an amber mark when its parent moved on. Each mark pops in as it comes.
 */
export function Marker({ n, docs }: { n: GNode; docs: boolean }) {
  if (docs) {
    return <rect class="gm-doc" x={-6} y={-6} width={12} height={12} rx={3} />;
  }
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
  /** The force shape, running while it's warm; its bodies in `ids`' order. */
  sim?: Sim;
  ids: string[];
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
 * A graph as a shape lays it out: its ground (trunks and lines, lanes, islands, rings), the lines between nodes, and the nodes, as
 * markers, stars, cards or hubs, with their names. Nodes move: from shape to shape, in the force shape's simulation, and under the
 * pointer, a dragged one pinned where it's dropped, in every shape. Metro's lines and joins follow their stations as they move.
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
  /** Where nodes were dropped in this shape: a drop adds one, and the plan keeps them. */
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
  const m = useRef<Motion>({ raf: 0, ids: [], dragged: false }).current;
  // oxlint-disable-next-line eslint/no-unused-vars -- set in the pointer handlers below, inside comma expressions oxlint misses
  const [hover, setHover] = useState<string>();
  // In metro, a stack and what hangs from what are the lines themselves
  const drawn = useMemo(
    () =>
      edges.filter(
        (e) => !(shape === "metro" && (e.kind === "stack" || e.kind === "tree"))
      ),
    [edges, shape]
  );
  const now = useRef({ drawn, shape, p });
  now.current = { drawn, shape, p };
  const els = useRef<{
    nodes: [string, Element][];
    edges: [GEdge, Element][];
    tracks: [Ground, Element][];
  }>({ nodes: [], edges: [], tracks: [] });

  const paint = () => {
    const { shape, p } = now.current;
    for (const [id, el] of els.current.nodes) {
      const q = live.get(id);
      if (q) {
        el.setAttribute("transform", `translate(${f1(q.x)} ${f1(q.y)})`);
      }
    }
    for (const [e, el] of els.current.edges) {
      const [a, b] = [live.get(e.from), live.get(e.to)];
      if (a && b) {
        el.setAttribute("d", edgePath(shape, e, a, b, p.card));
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
    const s = m.sim;
    if (s && !m.tween && !settled(s)) {
      step(s);
      m.ids.forEach((id, i) => {
        const [q, b] = [live.get(id), s.bodies[i]!];
        if (q) {
          [q.x, q.y] = [b.x, b.y];
        }
      });
      busy = true;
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
    m.ids = nodes.map((n) => n.id);
    m.sim =
      shape === "force" ? simulate(nodes, edges, to, p.labels) : undefined;
    for (const [i, id] of m.ids.entries()) {
      const pin = m.sim && pins.get(id);
      if (pin) {
        Object.assign(m.sim!.bodies[i]!, { fx: pin.x, fy: pin.y });
      }
    }
    if (calm() || !from.size) {
      for (const [id, q] of to) {
        Object.assign(live.get(id)!, q);
      }
      if (m.sim) {
        while (!settled(m.sim)) {
          step(m.sim);
        }
      }
      m.sim?.bodies.forEach((b, i) =>
        Object.assign(live.get(m.ids[i]!)!, { x: b.x, y: b.y })
      );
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
    const i = m.ids.indexOf(d.id);
    const b = m.sim?.bodies[i];
    if (m.sim && b) {
      Object.assign(b, { x, y, fx: x, fy: y });
      // Its neighbors follow through the links while it's held
      if (!calm()) {
        m.sim.target = 0.3;
      }
    }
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
    // It stays where it's dropped, in every shape
    pins.set(d.id, { x: q.x, y: q.y });
    onPins();
    if (m.sim) {
      m.sim.target = 0;
      if (calm()) {
        while (!settled(m.sim)) {
          step(m.sim);
        }
        m.sim.bodies.forEach((b, i) =>
          Object.assign(live.get(m.ids[i]!)!, { x: b.x, y: b.y })
        );
      }
    }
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
  const look =
    shape === "lanes"
      ? "card"
      : docs && (shape === "radial" || shape === "force")
        ? "star"
        : "dot";
  // What a node is, for the review session to mention
  const at$ = (id: string) => JSON.stringify(docs ? { doc: id } : { pr: id });
  const { w, h } = p.card;
  // Each node's line color: a metro line and join take their station's, a stack and a spoke the PR's they lead to
  const hueOf = useMemo(
    () => new Map(nodes.map((n) => [n.id, n.hue])),
    [nodes]
  );
  return (
    <g ref={root} class={`graph ${shape} ${look}s ${at ? "hovering" : ""}`}>
      <g class="g-ground" key={shape}>
        {p.ground.map((g, i) => {
          if (g.kind === "lane") {
            return (
              <g key={i}>
                <rect
                  class="g-lane"
                  x={g.x}
                  y={g.y}
                  width={g.w}
                  height={g.h}
                  rx={14}
                />
                <text class="g-label" x={g.lx} y={g.ly}>
                  {g.label}
                </text>
              </g>
            );
          }
          if (g.kind === "island") {
            return (
              <g key={i}>
                <circle class="g-island" cx={g.cx} cy={g.cy} r={g.r} />
                <text class="g-label" x={g.lx} y={g.ly} text-anchor="middle">
                  {g.label}
                </text>
              </g>
            );
          }
          if (g.kind === "ring") {
            return (
              <g key={i}>
                <circle
                  class={`g-ring ${g.label ? "core" : ""}`}
                  cx={g.cx}
                  cy={g.cy}
                  r={g.r}
                />
                {g.label && (
                  <text class="g-label" x={0} y={4} text-anchor="middle">
                    {g.label}
                  </text>
                )}
              </g>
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
          const hue =
            e.kind === "stack" || e.kind === "base"
              ? hueOf.get(e.to)
              : undefined;
          return (
            <path
              key={`${e.kind}:${e.from}>${e.to}`}
              class={`g-edge ${e.kind} ${e.lit ? "lit" : ""} ${hue === undefined ? "" : "hued"} ${hot ? "hot" : bright && !on ? "dim" : ""}`}
              style={{ "--i": Math.min(i, 40), ...tint(hue) }}
              marker-end={
                e.kind === "stack" || e.kind === "link"
                  ? "url(#g-arrow)"
                  : undefined
              }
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
          const lk = n.state === "hub" ? "hub" : look;
          const cls = `a-doc g-node ${lk} ${docs ? "doc" : "pr"} ${n.state} ${sel === n.id ? "sel" : ""} ${at === n.id ? "hot" : ""} ${bright && !bright.has(n.id) ? "dim" : ""}`;
          const [bw, bh] = [l.box.x1 - l.box.x0, l.box.y1 - l.box.y0];
          return (
            <g
              key={n.id}
              data-id={n.id}
              class={cls}
              style={tint(n.hue)}
              data-at={lk === "hub" ? undefined : at$(n.id)}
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
              {!docs && (
                <title>
                  {lk === "hub"
                    ? `${n.label}: the branch the PRs around it merge into`
                    : `${n.label}${n.sub ? `\n${n.sub}` : ""}`}
                </title>
              )}
              {pins.has(n.id) &&
                (lk === "card" || lk === "hub" ? (
                  // Around its box: a card's, or a hub's pill
                  <rect
                    class="g-pin"
                    x={l.box.x0 - 5}
                    y={l.box.y0 - 5}
                    width={bw + 10}
                    height={bh + 10}
                    rx={lk === "card" ? 14 : bh / 2 + 5}
                  />
                ) : (
                  <circle
                    class="g-pin"
                    r={lk === "star" ? (n.r ?? 16) + 19 : 15}
                  />
                ))}
              {sel === n.id && lk === "dot" && !docs && (
                <circle class="g-halo" r={15} />
              )}
              <g class="g-pop" key={lk} style={{ "--i": Math.min(i, 30) }}>
                {lk === "hub" ? (
                  // A branch: its name in a pill, apart from the PRs around it
                  <g class="g-mk">
                    <rect
                      class="g-hub"
                      x={l.box.x0}
                      y={l.box.y0}
                      width={bw}
                      height={bh}
                      rx={bh / 2}
                    />
                    <text class="g-hubname" x={0} y={l.y} text-anchor="middle">
                      {l.name}
                    </text>
                  </g>
                ) : lk === "card" ? (
                  <>
                    <rect
                      class="g-card"
                      x={-w / 2}
                      y={-h / 2}
                      width={w}
                      height={h}
                      rx={10}
                    />
                    {n.hue !== undefined && (
                      <rect
                        class="g-stripe"
                        x={-w / 2 + 4}
                        y={-h / 2 + 12}
                        width={3}
                        height={h - 24}
                        rx={1.5}
                      />
                    )}
                    <g transform={`translate(${-w / 2 + 19} ${-h / 2 + 20})`}>
                      <g class="g-mk">
                        <Marker n={n} docs={docs} />
                      </g>
                    </g>
                  </>
                ) : lk === "star" ? (
                  <Star n={n} />
                ) : (
                  <>
                    <circle class="g-hit" r={14} />
                    <g class="g-mk">
                      <Marker n={n} docs={docs} />
                    </g>
                  </>
                )}
                {lk !== "hub" && (
                  <text
                    class={`g-name ${news?.(n.id) ? "news" : ""}`}
                    x={l.x}
                    y={l.y}
                    text-anchor={l.anchor}
                  >
                    {l.name}
                  </text>
                )}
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

/** The arrowhead a stack and a link end in. */
export const ArrowDef = () => (
  <defs>
    <marker
      id="g-arrow"
      viewBox="0 0 10 10"
      refX="9"
      refY="5"
      markerWidth="7"
      markerHeight="7"
      orient="auto-start-reverse"
    >
      <path d="M 0 0 L 10 5 L 0 10 z" class="g-arrowhead" />
    </marker>
  </defs>
);
