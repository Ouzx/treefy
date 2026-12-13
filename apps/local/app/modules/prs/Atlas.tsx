import { leads, resolveLink } from "@treefy/core";
import type { Catalog, Review } from "@treefy/core";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";

import {
  Badge,
  EntryIcon,
  tip as keyTip,
  pressKey,
  reveal,
} from "../../shared/bits";
import { looseOf } from "../../shared/derive";
import { hubbed, plan, SHAPES } from "../../shared/graph";
import type { GNode, Shape } from "../../shared/graph";
import { Branch, Fit, Minus, Plus, Search, X } from "../../shared/icons";
import { controlOf, which as keyOf, stepTo } from "../../shared/keys";
import { outline } from "../../shared/outline";
import { links as linksOf, model, places, touched } from "../../shared/tree";
import { fuzzy, plural, store as kept, zoomOf } from "../../shared/util";
import {
  fill,
  go,
  here,
  loadReview,
  name,
  patch,
  project,
  reviews,
  route,
  src,
  toast,
} from "../../store";
import type { Route } from "../../store";
import type { Pr, PrGraph, PrLink } from "../../types";
import { DocPanel } from "../docs/Docs";
import {
  ArrowDef,
  calm,
  docsGraph,
  Glyph,
  GraphDraw,
  Marker,
  measure,
  prsGraph,
  remeasure,
  tint,
} from "../graph/Graph";
import { typing } from "../review/Review";
import { isNews, PrSide, shownStates, STATES } from "./Prs";

interface Dot {
  x: number;
  y: number;
  tone?: "add" | "del" | "flag";
  name: string;
}
interface Star {
  path: string;
  title: string;
  x: number;
  y: number;
  r: number;
  depth: number;
  root: boolean;
  loose: boolean;
  nodes: number;
  dots: Dot[];
  parent?: string;
}
interface Edge {
  from: string;
  to: string;
  d: string;
  cross?: boolean;
}

const polar = (a: number, r: number): [number, number] => [
  Math.cos(a - Math.PI / 2) * r,
  Math.sin(a - Math.PI / 2) * r,
];

/** What a review does to each doc: whether it changed, and its nodes as dots with their change and flags. */
function lighting(r?: Review) {
  const docs = new Map<
    string,
    { status: string; nodes: { name: string; tone?: Dot["tone"] }[] }
  >();
  if (!r) {
    return { docs, changed: new Set<string>() };
  }
  for (const d of r.docs) {
    const m = model(d.tree);
    const flagged = new Set(
      r.flags.flatMap((f) =>
        "doc" in f && f.doc === d.path && "node" in f ? [f.node] : []
      )
    );
    docs.set(d.path, {
      status: d.status,
      nodes: m.order.map((id) => {
        const n = m.byId.get(id)!;
        return {
          name: m.names.get(id) ?? "",
          tone: flagged.has(id)
            ? "flag"
            : n.diff === "+"
              ? "add"
              : n.diff === "-"
                ? "del"
                : touched(n)
                  ? "add"
                  : undefined,
        };
      }),
    });
  }
  return {
    docs,
    changed: new Set(
      r.docs.filter((d) => d.status !== "unchanged").map((d) => d.path)
    ),
  };
}

/** The tree docs as a radial tree around the root: attached docs ring by ring, the ones the root can't reach outside. */
function layout(cat: Catalog, lit: ReturnType<typeof lighting>) {
  const flows = new Map(cat.flows.map((f) => [f.path, f]));
  for (const path of lit.docs.keys()) {
    if (!flows.has(path)) {
      flows.set(path, {
        path,
        title: path,
        tree: "",
        attach: [],
        variants: [],
      });
    }
  }
  const attach = new Map(
    [...flows].map(([p, f]) => [
      p,
      [...new Set(f.attach.map((a) => a.doc))].filter((d) => flows.has(d)),
    ])
  );
  const kids = new Map<string, string[]>();
  const seen = new Set<string>();
  const order: string[] = [];
  if (cat.root && flows.has(cat.root)) {
    seen.add(cat.root);
    const queue = [cat.root];
    while (queue.length) {
      const p = queue.shift()!;
      order.push(p);
      const list = (attach.get(p) ?? []).filter((d) => !seen.has(d));
      list.forEach((d) => seen.add(d));
      kids.set(p, list);
      queue.push(...list);
    }
  }
  const leaves = new Map<string, number>();
  const count = (p: string): number => {
    const k = kids.get(p) ?? [];
    const n = k.length ? k.reduce((s, c) => s + count(c), 0) : 1;
    leaves.set(p, n);
    return n;
  };
  const stars = new Map<string, Star>();
  const nodesOf = (path: string) => {
    const l = lit.docs.get(path);
    if (l) {
      return l.nodes;
    }
    const f = flows.get(path);
    if (!f?.tree) {
      return [];
    }
    const m = model(f.tree);
    return m.order.map((id) => ({
      name: m.names.get(id) ?? "",
      tone: undefined,
    }));
  };
  const RING = [0, 210, 370, 510, 640];
  const radiusAt = (depth: number) =>
    RING[depth] ?? RING.at(-1)! + (depth - RING.length + 1) * 130;
  const place = (
    path: string,
    depth: number,
    angle: number,
    parent?: string
  ) => {
    const nodes = nodesOf(path);
    const r =
      depth === 0 ? 30 : 15 + Math.min(13, Math.sqrt(nodes.length) * 2.1);
    const [x, y] = polar(angle, radiusAt(depth));
    const dots: Dot[] = nodes.slice(0, 96).map((n, i, all) => {
      const ring = all.length > 40 ? (i % 2 ? r + 14 : r + 8) : r + 8;
      const a = (i / all.length) * Math.PI * 2;
      const [dx, dy] = polar(a, ring);
      return { x: x + dx, y: y + dy, tone: n.tone, name: n.name };
    });
    stars.set(path, {
      path,
      title: flows.get(path)?.title ?? path,
      x,
      y,
      r,
      depth,
      root: depth === 0 && path === cat.root,
      loose: false,
      nodes: nodes.length,
      dots,
      parent,
    });
  };
  const walk = (
    p: string,
    depth: number,
    from: number,
    to: number,
    parent?: string
  ) => {
    place(p, depth, (from + to) / 2, parent);
    const k = kids.get(p) ?? [];
    const total = k.reduce((s, c) => s + (leaves.get(c) ?? 1), 0);
    let at = from;
    for (const c of k) {
      const span = ((to - from) * (leaves.get(c) ?? 1)) / (total || 1);
      walk(c, depth + 1, at, at + span, p);
      at += span;
    }
  };
  if (cat.root && flows.has(cat.root)) {
    count(cat.root);
    walk(cat.root, 0, 0, Math.PI * 2);
  }
  const deepest = Math.max(0, ...[...stars.values()].map((s) => s.depth));
  const rest = [...flows.keys()].filter((p) => !stars.has(p)).sort();
  const loose = looseOf(cat);
  // Docs the root shown first doesn't reach, another repo's or loose: an outer ring of their own (all of them when there is no root)
  rest.forEach((p, i) => {
    const angle =
      rest.length === 1
        ? Math.PI * 0.82
        : Math.PI * 0.6 + (i / Math.max(1, rest.length - 1)) * Math.PI * 0.8;
    const radius = (stars.size ? radiusAt(deepest) + 150 : 220) + (i % 2) * 22;
    const nodes = nodesOf(p);
    const r = 15 + Math.min(13, Math.sqrt(nodes.length) * 2.1);
    const [x, y] = polar(
      stars.size ? angle : (i / rest.length) * Math.PI * 2,
      radius
    );
    const dots = nodes.slice(0, 96).map((n, j, all) => {
      const [dx, dy] = polar((j / all.length) * Math.PI * 2, r + 8);
      return { x: x + dx, y: y + dy, tone: n.tone, name: n.name };
    });
    stars.set(p, {
      path: p,
      title: flows.get(p)?.title ?? p,
      x,
      y,
      r,
      depth: deepest + 1,
      root: false,
      loose: loose.has(p),
      nodes: nodes.length,
      dots,
    });
  });
  const edges: Edge[] = [];
  for (const s of stars.values()) {
    if (!s.parent) {
      continue;
    }
    const a = stars.get(s.parent)!;
    const [mx, my] = [(a.x + s.x) / 2, (a.y + s.y) / 2];
    const pull = a.root ? 0.18 : 0.35;
    edges.push({
      from: a.path,
      to: s.path,
      d: `M${a.x},${a.y} Q${mx * (1 - pull) + a.x * pull * 0},${my * (1 - pull)} ${s.x},${s.y}`,
    });
  }
  // Cross-links: wikilinks a node writes after ←, or attaches beyond the spanning tree
  const docs = [...flows.keys()];
  const pairs = new Set(edges.map((e) => `${e.from}>${e.to}`));
  for (const [p, f] of flows) {
    if (!f.tree) {
      continue;
    }
    const m = model(f.tree);
    for (const n of m.byId.values()) {
      for (const l of linksOf(n)) {
        const to = resolveLink(docs, l.doc, p);
        if (
          !to ||
          to === p ||
          pairs.has(`${p}>${to}`) ||
          pairs.has(`${to}>${p}`)
        ) {
          continue;
        }
        pairs.add(`${p}>${to}`);
        const a = stars.get(p);
        const b = stars.get(to);
        if (a && b) {
          edges.push({
            from: p,
            to,
            cross: true,
            d: `M${a.x},${a.y} Q${(a.x + b.x) * 0.3},${(a.y + b.y) * 0.3} ${b.x},${b.y}`,
          });
        }
      }
    }
  }
  const all = [...stars.values()];
  const pad = 90;
  const box = all.length
    ? {
        x0: Math.min(...all.map((s) => s.x - s.r)) - pad,
        y0: Math.min(...all.map((s) => s.y - s.r)) - pad,
        x1: Math.max(...all.map((s) => s.x + s.r)) + pad,
        y1: Math.max(...all.map((s) => s.y + s.r)) + pad + 30,
      }
    : { x0: -200, y0: -200, x1: 200, y1: 200 };
  return { stars, edges, box, attach };
}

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

/**
 * An atlas page: the tree docs' (a doc picked is read in its side), or the PRs'; drawn in the shape picked for it, panned and zoomed,
 * the view gliding to a node picked and toward the pointer on the wheel.
 */
export function Atlas({ kind }: { kind: "docs" | "prs" }) {
  const p = project.value!;
  const cat = p.catalog;
  const r = route.value;
  const entry = r.entry;
  const review = entry ? reviews.value.get(entry) : undefined;
  useEffect(() => {
    if (entry) {
      loadReview(entry).catch(() => {});
    }
  }, [entry]);
  const stage = useRef<HTMLDivElement>(null);
  const [focus, setFocus] = useState<string | undefined>();
  const [q, setQ] = useState("");
  const lit = useMemo(() => lighting(review), [review]);
  const geo = useMemo(() => layout(cat, lit), [cat, lit]);
  const rows = useMemo(() => outline(cat), [cat]);

  // Which atlas, the docs' or the PRs', and the shape each is drawn in, kept in this browser
  const which = kind;
  const [shapes, setShapes] = useState(() => ({
    docs: kept.get<Shape>("treefy:shape:docs", "radial"),
    prs: kept.get<Shape>("treefy:shape:prs", "metro"),
  }));
  const shape = shapes[which];
  const pickShape = (to: Shape) => (
    setShapes((x) => ({ ...x, [which]: to })),
    kept.set(`treefy:shape:${which}`, to)
  );
  // The PRs, read once the PR atlas opens, and again when asked
  const [prs, setPrs] = useState<PrGraph>();
  const [links, setLinks] = useState<PrLink[]>([]);
  const [states, setStates] = useState(shownStates);
  const [connecting, setConnecting] = useState<string>();
  const loadPrs = (again = false) =>
    void Promise.all([
      src.value.prs(name.value, again, setPrs),
      src.value.links(name.value),
    ]).then(
      ([g, l]) => (setPrs(g), setLinks(l)),
      (e: unknown) =>
        toast(
          `The PRs weren't read: ${e instanceof Error ? e.message : String(e)}`
        )
    );
  useEffect(() => {
    if (which === "prs") {
      loadPrs();
    }
  }, [which]);
  // Each file's flows, from the code their nodes name: where a PR's files sit
  const flowsByFile = useMemo(() => {
    const out = new Map<string, { path: string; title: string }[]>();
    for (const f of cat.flows) {
      for (const [, n] of model(f.tree).byId) {
        for (const pl of places(n)) {
          const list = out.get(pl.path) ?? [];
          if (!list.some((x) => x.path === f.path)) {
            out.set(pl.path, [...list, { path: f.path, title: f.title }]);
          }
        }
      }
    }
    return out;
  }, [cat]);
  const flowsOf = (pr: Pr) => [
    ...new Map(
      pr.files.flatMap((f) => flowsByFile.get(f) ?? []).map((x) => [x.path, x])
    ).values(),
  ];
  const lead = useMemo(
    () => new Set([...leads(geo.attach, lit.changed), ...lit.changed]),
    [geo, lit]
  );
  const graph = useMemo(() => {
    if (which === "prs") {
      return prsGraph(
        {
          base: prs?.base ?? "",
          source: prs?.source ?? "local",
          prs: (prs?.prs ?? []).filter((x) => states.has(x.state)),
        },
        links,
        (f) => flowsByFile.get(f)?.[0]?.title
      );
    }
    const g = docsGraph(
      rows,
      lit.changed,
      lead,
      geo.edges.filter((e) => e.cross)
    );
    // Each doc a star as big as its tree, a dot for each of its nodes
    for (const n of g.nodes) {
      const s = geo.stars.get(n.id);
      if (s) {
        Object.assign(n, { r: s.r, dots: s.dots.map((d) => d.tone) });
      }
    }
    return g;
  }, [which, prs, links, states, flowsByFile, rows, lit, lead, geo]);
  // In radial, force and islands, each branch the PRs merge into is a hub they gather around
  const shown = useMemo(
    () => hubbed(shape, graph.nodes, graph.edges),
    [shape, graph]
  );
  // Where you dropped nodes, each atlas and shape its own: the next plan keeps them, Unpin lets them go
  const pinsBy = useMemo(
    () => new Map<Shape, Map<string, { x: number; y: number }>>(),
    [which]
  );
  const pinsOf = (s: Shape) =>
    pinsBy.get(s) ?? pinsBy.set(s, new Map()).get(s)!;
  const [, setPinned] = useState(0);
  const [unpinned, setUnpinned] = useState(0);
  // Labels are measured in the atlas's fonts: again once they've loaded
  const [fonts, setFonts] = useState(0);
  useEffect(
    () => void document.fonts?.ready.then(() => (remeasure(), setFonts(1))),
    []
  );
  const gp = useMemo(
    () => plan(shape, shown.nodes, shown.edges, measure, pinsOf(shape)),
    [shape, shown, fonts, unpinned, pinsBy]
  );
  const box = gp.box;
  const sky = which === "docs" && (shape === "radial" || shape === "force");
  // A node picked keeps its stack or its tree, what it names and what names it, its hub and its links bright; a hub its PRs
  const near = useMemo(() => {
    const at = which === "prs" ? (r.pr ?? focus) : focus;
    if (!at) {
      return undefined;
    }
    const keep = new Set([at]);
    for (const e of shown.edges) {
      if (e.from === at || e.to === at) {
        keep.add(e.from).add(e.to);
      }
    }
    return keep;
  }, [which, r.pr, focus, shown]);
  const picked = which === "prs" ? r.pr : r.doc;
  // A pick glides the view to it only when you just made it, in the atlas or its side: not on load, back or forward, or from elsewhere
  const asked = useRef({ how: "", t: 0 });
  const ask = (how: "atlas" | "side") =>
    (asked.current = { how, t: performance.now() });
  const pickNode = (id: string) => {
    ask("atlas");
    if (which === "docs") {
      return (setFocus(id), patch({ doc: id, node: undefined }));
    }
    // A hub lights its PRs, the view's own pick: the PR picked lets go for it
    if (id.startsWith("hub:")) {
      return void (setFocus(id), r.pr && patch({ pr: undefined }));
    }
    if (connecting && connecting !== id) {
      return void src.value
        .saveLink(name.value, { from: connecting, to: id })
        .then(() => (setConnecting(undefined), loadPrs()))
        .catch((e: unknown) =>
          toast(e instanceof Error ? e.message : String(e))
        );
    }
    return patch({ pr: id });
  };
  /** Lets the pick go; a step back brings it again. */
  const drop = () => {
    setFocus(undefined);
    if (which === "prs" ? r.pr : r.doc) {
      patch(
        which === "prs"
          ? { pr: undefined }
          : { doc: undefined, node: undefined }
      );
    }
  };
  const openNode = (id: string) => {
    if (which === "docs") {
      return openDoc(id);
    }
    const x = prs?.prs.find((y) => y.id === id);
    if (x?.entry) {
      go({ view: "review", entry: x.entry });
    } else if (x?.url) {
      window.open(x.url, "_blank", "noopener");
    }
  };

  // The view: drawn straight to the page each frame, gliding toward where it's aimed
  const vp = useRef<SVGGElement>(null);
  const cam = useRef({ k: 1, x: 0, y: 0 });
  const aim = useRef<{ k: number; x: number; y: number } | undefined>(
    undefined
  );
  const size = useRef({ w: 0, h: 0 });
  const glider = useRef(0);
  const far = useRef("");
  const draw = () => {
    const c = cam.current;
    vp.current?.setAttribute(
      "transform",
      `translate(${c.x} ${c.y}) scale(${c.k})`
    );
    // Far out, second lines fade, then names, but for the ones lit
    const f = c.k < 0.3 ? "names" : c.k < 0.5 ? "subs" : "";
    if (f !== far.current) {
      stage.current?.setAttribute("data-far", (far.current = f));
    }
  };
  const glide = (to: { k: number; x: number; y: number }, smooth = true) => {
    if (!smooth || calm()) {
      [cam.current, aim.current] = [to, undefined];
      return draw();
    }
    aim.current = to;
    if (glider.current) {
      return;
    }
    let last = performance.now();
    const tick = (t: number) => {
      const [a, c] = [aim.current, cam.current];
      if (!a) {
        return void (glider.current = 0);
      }
      const f = 1 - Math.exp(-(t - last) / 80);
      last = t;
      cam.current = {
        k: c.k + (a.k - c.k) * f,
        x: c.x + (a.x - c.x) * f,
        y: c.y + (a.y - c.y) * f,
      };
      if (
        Math.abs(a.k - c.k) < a.k * 1e-3 &&
        Math.abs(a.x - c.x) < 0.5 &&
        Math.abs(a.y - c.y) < 0.5
      ) {
        [cam.current, aim.current] = [a, undefined];
      }
      draw();
      glider.current = aim.current ? requestAnimationFrame(tick) : 0;
    };
    glider.current = requestAnimationFrame(tick);
  };
  useEffect(() => () => cancelAnimationFrame(glider.current), []);
  /** The whole graph in view; whether there was a stage to fit it to. */
  const fit = (smooth = true) => {
    const { w, h } = size.current;
    if (!w || !h) {
      return false;
    }
    const k = Math.min(w / (box.x1 - box.x0), h / (box.y1 - box.y0), 1.6);
    glide(
      {
        k,
        x: w / 2 - ((box.x0 + box.x1) / 2) * k,
        y: h / 2 - ((box.y0 + box.y1) / 2) * k,
      },
      smooth
    );
    return true;
  };
  // Fitted once there is a graph and a stage: at once the first time, gliding when the data or the shape moves it
  const fitted = useRef(false);
  const empty = !graph.nodes.length;
  const refit = useRef(() => {});
  refit.current = () => {
    if (!empty) {
      fitted.current = fit(fitted.current) || fitted.current;
    }
  };
  useLayoutEffect(() => {
    const el = stage.current!;
    size.current = { w: el.clientWidth, h: el.clientHeight };
    // A stage that changes size keeps what's in its middle there; one that had no size yet fits
    const ro = new ResizeObserver(() => {
      const [w, h, s] = [el.clientWidth, el.clientHeight, size.current];
      for (const v of [cam.current, aim.current]) {
        if (v) {
          [v.x, v.y] = [v.x + (w - s.w) / 2, v.y + (h - s.h) / 2];
        }
      }
      size.current = { w, h };
      if (fitted.current) {
        draw();
      } else {
        refit.current();
      }
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => refit.current(), [box.x0, box.y0, box.x1, box.y1, empty]);
  // Each atlas its own places, written by the drawing as its nodes move
  const live = useMemo(
    () => new Map<string, { x: number; y: number }>(),
    [which]
  );
  const center = (id: string, closer = false) => {
    const [at, { w, h }, v] = [
      live.get(id),
      size.current,
      aim.current ?? cam.current,
    ];
    if (!at || !w) {
      return;
    }
    const k = closer ? Math.max(v.k, 1) : v.k;
    glide({ k, x: w / 2 - at.x * k, y: h / 2 - at.y * k });
  };
  // A pick you made glides to it: from the atlas as it is, from the side closer; any other leaves the view alone
  useEffect(() => {
    const { how, t } = asked.current;
    asked.current = { how: "", t: 0 };
    if (picked && how && performance.now() - t < 1000) {
      center(picked, how === "side");
    }
  }, [picked]);
  // A doc open is what the arrows scroll
  const reading = which === "docs" && !!r.doc;
  useEffect(() => {
    if (!reading) {
      return;
    }
    here.pane = () => document.querySelector(".docpanel");
    return () => void (here.pane = undefined);
  }, [reading]);
  // Esc lets the pick go, or the link being drawn, once no layer over the page took it first (ui/bits.tsx#useLayer). W and S walk the
  // side's list, the map gliding to each; D or Enter goes in, the doc read or the PR reviewed, and A comes out, the doc closed or the
  // PR let go. The camera's keys: the arrows move around, as they scroll elsewhere, Q and E change the shape, = and - zoom, Space fits
  // it all, as a game's camera re-centers. A doc open has the arrows, and W and S walk its nodes (ui/Docs.tsx#DocPanel)
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      if (typing(e) || document.querySelector(".scrim, :popover-open")) {
        return;
      }
      const k = keyOf(e, [
        "close",
        "out",
        "in",
        ...(reading
          ? []
          : ([
              "up",
              "down",
              "scrollUp",
              "scrollDown",
              "scrollLeft",
              "scrollRight",
            ] as const)),
        "prevTab",
        "nextTab",
        "zoomIn",
        "zoomOut",
        "act",
        ...(which === "prs" ? PR_KEYS : (["open"] as const)),
      ]);
      if (!k) {
        return;
      }
      // Enter on a control is the control's
      const control = !!(e.target as HTMLElement).closest?.("button, a");
      // A PR's actions: the picked card's button, else the side's own (Read again, Clean up); D reviews it, as Enter does
      if (
        which === "prs" &&
        (k === "in" || (PR_KEYS as readonly string[]).includes(k))
      ) {
        const a = k === "in" ? "open" : (k as (typeof PR_KEYS)[number]);
        if (
          (k !== "open" || !control) &&
          (pressKey(a, document.querySelector(".pcard")) ||
            pressKey(a, document.querySelector(".prside")))
        ) {
          e.preventDefault();
        }
        return;
      }
      if (k === "in" || k === "open") {
        if (!reading && focus && (k === "in" || !control)) {
          e.preventDefault();
          center(focus, true);
          patch({ doc: focus, node: undefined });
        }
        return;
      }
      if (k === "close" || k === "out") {
        if (connecting) {
          setConnecting(undefined);
        } else if (k === "out" && reading) {
          patch({ doc: undefined, node: undefined });
        } else if (picked || focus) {
          drop();
        }
        return;
      }
      if (k === "act" && controlOf(e.target, document.documentElement)) {
        return;
      }
      e.preventDefault();
      const v = aim.current ?? cam.current;
      const step = 120;
      if (k === "up" || k === "down") {
        const items = [
          ...document.querySelectorAll<HTMLElement>(
            ".atlas-side :is(.flowitem, .pitem)"
          ),
        ];
        const i = items.findIndex((x) => x.matches(".focus, .on"));
        const to = items[stepTo(items.length, i, k === "down") ?? -1];
        const at = to && (JSON.parse(to.dataset.at!) as Partial<Route>);
        if (at?.pr) {
          ask("atlas");
          fill({ pr: at.pr });
        } else if (at?.doc) {
          setFocus(at.doc);
          center(at.doc);
        }
        requestAnimationFrame(() =>
          reveal(
            document.querySelector(
              ".atlas-side :is(.flowitem.focus, .pitem.on)"
            ),
            false
          )
        );
      } else if (k === "prevTab" || k === "nextTab") {
        const i = SHAPES.findIndex((x) => x.value === shape);
        pickShape(
          SHAPES[
            (i + (k === "nextTab" ? 1 : SHAPES.length - 1)) % SHAPES.length
          ]!.value
        );
      } else if (k === "zoomIn" || k === "zoomOut") {
        zoom(k === "zoomIn" ? 1.25 : 0.8);
      } else if (k === "act") {
        fit();
      } else {
        glide({
          k: v.k,
          x:
            v.x + (k === "scrollLeft" ? step : k === "scrollRight" ? -step : 0),
          y: v.y + (k === "scrollUp" ? step : k === "scrollDown" ? -step : 0),
        });
      }
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  });
  const zoom = (
    f: number,
    cx = size.current.w / 2,
    cy = size.current.h / 2
  ) => {
    const v = aim.current ?? cam.current;
    const k = Math.min(4, Math.max(0.05, v.k * f));
    glide({
      k,
      x: cx - ((cx - v.x) / v.k) * k,
      y: cy - ((cy - v.y) / v.k) * k,
    });
  };
  // A pointer's screen pixels, as the stage's own: the app's zoom divided out
  const toWorld = (x: number, y: number) => {
    const [b, c, z] = [
      stage.current!.getBoundingClientRect(),
      cam.current,
      zoomOf(),
    ];
    return {
      x: ((x - b.left) / z - c.x) / c.k,
      y: ((y - b.top) / z - c.y) / c.k,
    };
  };
  const pan = useRef<{
    x: number;
    y: number;
    vx: number;
    vy: number;
    moved: boolean;
    z: number;
  } | null>(null);
  const pins = pinsOf(shape);
  const unpin = () => (pins.clear(), setUnpinned((n) => n + 1));
  const tip = useRef<((path?: string, e?: PointerEvent) => void) | undefined>(
    undefined
  );
  const openDoc = (path: string) => {
    if (review && lit.docs.has(path)) {
      go({ view: "review", entry, doc: path });
    } else {
      patch({ doc: path, node: undefined });
    }
  };
  const shownRows = q.trim()
    ? rows.filter((x) => fuzzy(q, `${x.title} ${x.path}`))
    : rows;
  const changed = [...lit.changed];
  // Nothing to draw: no tree docs, or no PRs and no branches of their own; or every PR in a state the side hides
  const none = which === "docs" ? !cat.flows.length : prs?.prs.length === 0;
  const hidden = which === "prs" && !!prs?.prs.length && empty;
  // A PR that changed since you looked: its name bold, until you pick it
  const prById = useMemo(
    () => new Map((prs?.prs ?? []).map((x) => [x.id, x])),
    [prs]
  );
  const news =
    prs && which === "prs"
      ? (id: string) =>
          id !== r.pr && !!prById.get(id) && isNews(prs, prById.get(id)!)
      : undefined;
  // A press or a key in the side is yours: the pick it makes glides there
  const side = {
    onPointerDownCapture: (e: PointerEvent) => e.button === 0 && ask("side"),
    onKeyDownCapture: (e: KeyboardEvent) =>
      (e.key === "Enter" || e.key === " ") && ask("side"),
  };

  return (
    <div
      class={`atlas-wrap ${which === "docs" && r.doc ? "reading" : ""} ${(which === "docs" && r.doc) || (which === "prs" && r.pr) ? "side-open" : ""}`}
    >
      <div
        ref={stage}
        class="atlas-stage"
        onWheel={(e) => {
          e.preventDefault();
          const [b, z] = [stage.current!.getBoundingClientRect(), zoomOf()];
          zoom(
            Math.exp(-e.deltaY * 0.0016),
            (e.clientX - b.left) / z,
            (e.clientY - b.top) / z
          );
        }}
        onPointerDown={(e) => {
          // A press on a node or a control is theirs: only the background pans
          if (
            (e.target as Element).closest(
              ".a-doc, .atlas-float, .atlas-tools, button, input, select"
            )
          ) {
            return;
          }
          (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
          pan.current = {
            x: e.clientX,
            y: e.clientY,
            vx: cam.current.x,
            vy: cam.current.y,
            moved: false,
            z: zoomOf(),
          };
        }}
        onPointerMove={(e) => {
          const d = pan.current;
          if (!d) {
            return;
          }
          if (
            !d.moved &&
            Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 3
          ) {
            ((d.moved = true), e.currentTarget.classList.add("dragging"));
          }
          aim.current = undefined;
          cam.current = {
            ...cam.current,
            x: d.vx + (e.clientX - d.x) / d.z,
            y: d.vy + (e.clientY - d.y) / d.z,
          };
          draw();
        }}
        onPointerUp={(e) => {
          // A press on the background lets the pick go, or the link being drawn
          if (pan.current && !pan.current.moved) {
            connecting ? setConnecting(undefined) : drop();
          }
          pan.current = null;
          e.currentTarget.classList.remove("dragging");
        }}
      >
        <svg
          role="img"
          aria-label={
            which === "prs"
              ? "The PRs of this project"
              : "The tree docs of this project"
          }
        >
          <ArrowDef />
          <g
            ref={vp}
            transform={`translate(${cam.current.x} ${cam.current.y}) scale(${cam.current.k})`}
          >
            <GraphDraw
              key={which}
              shape={shape}
              plan={gp}
              nodes={shown.nodes}
              edges={shown.edges}
              docs={which === "docs"}
              sel={which === "prs" ? (r.pr ?? focus) : (r.doc ?? focus)}
              near={near}
              live={live}
              toWorld={toWorld}
              pins={pins}
              news={news}
              onPins={() => setPinned((n) => n + 1)}
              onPick={pickNode}
              onOpen={openNode}
              onHover={
                which === "docs" ? (id, e) => tip.current?.(id, e) : undefined
              }
            />
          </g>
        </svg>

        {which === "docs" && (
          <DocTip api={tip} stage={stage} cat={cat} lit={lit} review={review} />
        )}
        {none && (
          <AtlasEmpty kind={which} g={prs} reload={() => loadPrs(true)} />
        )}
        {hidden && (
          <div class="atlas-empty">
            <div class="atlas-empty-card">
              <h3>None in the states shown</h3>
              <p class="muted">
                Every PR here is in a state the side hides. Turn one on there,
                or show them all.
              </p>
              <button
                type="button"
                class="btn small"
                onClick={() => (
                  kept.set("treefy:pr-states", STATES),
                  setStates(new Set(STATES))
                )}
              >
                Show every state
              </button>
            </div>
          </div>
        )}
        <div class={`atlas-tools ${empty ? "away" : ""}`}>
          <button
            type="button"
            class="btn small"
            onClick={() => zoom(1.25)}
            aria-label="Zoom in"
            {...keyTip("Zoom in", "zoomIn")}
          >
            <Plus size={14} />
          </button>
          <button
            type="button"
            class="btn small"
            onClick={() => zoom(0.8)}
            aria-label="Zoom out"
            {...keyTip("Zoom out", "zoomOut")}
          >
            <Minus size={14} />
          </button>
          <button
            type="button"
            class="btn small"
            onClick={() => fit()}
            {...keyTip("Fit the whole map in view", "act")}
          >
            <Fit size={14} /> Fit
          </button>
          {pins.size > 0 && (
            <button
              type="button"
              class="btn small atlas-unpin"
              onClick={unpin}
              title="Let every node you dropped in this shape go back to its place"
            >
              <svg
                width="14"
                height="14"
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                stroke-width="1.6"
                stroke-linecap="round"
                stroke-linejoin="round"
                aria-hidden="true"
              >
                <path d="M9 4h6M10 4v5.5L7 13h10l-3-3.5V4M12 13v7" />
              </svg>
              Unpin{" "}
              <span key={pins.size} class="num atlas-count">
                {pins.size}
              </span>
            </button>
          )}
        </div>
        <div class={`atlas-float ${empty ? "away" : ""}`}>
          <ShapePicker value={shape} onChange={pickShape} />
          {sky ? (
            <div class="legend" key="sky" aria-label="Legend">
              <span>
                <svg width="22" height="10" aria-hidden="true">
                  <path d="M1 5h20" class="a-edge lit" />
                </svg>
                path to a change
              </span>
              <span>
                <svg width="22" height="10" aria-hidden="true">
                  <path d="M1 5h20" class="a-edge cross" />
                </svg>
                cross-link
              </span>
              <span>
                <span class="dot green" /> added <span class="dot red" />{" "}
                removed <span class="dot amber" /> flagged
              </span>
              <span>
                <svg width="14" height="14" aria-hidden="true">
                  <circle
                    cx="7"
                    cy="7"
                    r="5.5"
                    fill="none"
                    stroke="var(--red)"
                    stroke-dasharray="3 3"
                  />
                </svg>
                the root can't reach it
              </span>
            </div>
          ) : (
            <GraphLegend
              key={which}
              prs={which === "prs"}
              hubs={
                shape === "radial" || shape === "force" || shape === "islands"
              }
            />
          )}
        </div>
      </div>
      {which === "docs" && r.doc ? (
        <aside class="atlas-side" {...side}>
          <DocPanel
            path={r.doc}
            node={r.node}
            onBack={() => patch({ doc: undefined, node: undefined })}
          />
          <button
            type="button"
            class="iconbtn sm atlas-close"
            {...keyTip("Close the doc", "close")}
            aria-label="Close the doc"
            onClick={() => patch({ doc: undefined, node: undefined })}
          >
            <X size={14} />
          </button>
        </aside>
      ) : which === "prs" ? (
        <aside class="atlas-side" {...side}>
          <PrSide
            g={prs}
            links={links}
            sel={r.pr}
            states={states}
            setStates={setStates}
            flowsOf={flowsOf}
            connecting={connecting}
            setConnecting={setConnecting}
            reload={loadPrs}
          />
        </aside>
      ) : (
        <aside class="atlas-side" {...side}>
          <div class="head">
            <div>
              <div style={{ fontWeight: 600, letterSpacing: "-0.02em" }}>
                Atlas
              </div>
              <div class="muted" style={{ fontSize: "var(--text-md)" }}>
                {plural(cat.flows.length, "tree doc")} around{" "}
                {cat.root ? (
                  <span class="mono">{cat.root}</span>
                ) : (
                  "no root tree"
                )}
              </div>
            </div>
            <label
              class="muted"
              style={{
                fontSize: "var(--text-sm)",
                display: "grid",
                gap: "8px",
              }}
            >
              Light up a change
              <select
                class="input"
                value={entry ?? ""}
                onChange={(e) =>
                  patch({ entry: e.currentTarget.value || undefined })
                }
              >
                <option value="">No change</option>
                {p.entries.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.label}
                    {e.subject ? ` · ${e.subject.slice(0, 48)}` : ""}
                  </option>
                ))}
              </select>
            </label>
            {review && (
              <div style={{ display: "flex", gap: "8px", flexWrap: "wrap" }}>
                <Badge tone="amber">
                  {plural(changed.length, "flow")} changed
                </Badge>
                {review.flags.length ? (
                  <Badge tone="red">
                    {plural(review.flags.length, "flag")}
                  </Badge>
                ) : (
                  <Badge tone="green">no flags</Badge>
                )}
                <button
                  type="button"
                  class="btn small"
                  onClick={() => go({ view: "review", entry })}
                >
                  <EntryIcon entry={p.entries.find((x) => x.id === entry)} />{" "}
                  Review it
                </button>
              </div>
            )}
            <div style={{ position: "relative" }}>
              <span
                style={{
                  position: "absolute",
                  left: "10px",
                  top: "9px",
                  color: "var(--fg-3)",
                }}
              >
                <Search size={15} />
              </span>
              <input
                class="input"
                style={{ paddingLeft: "32px" }}
                placeholder="Find a flow"
                value={q}
                onInput={(e) => setQ(e.currentTarget.value)}
                aria-label="Find a flow"
              />
            </div>
          </div>
          <div class="scroll" style={{ flex: 1, minHeight: 0 }}>
            <div class="flowlist">
              {shownRows.map((x) => (
                <button
                  type="button"
                  key={x.path}
                  data-at={JSON.stringify({ doc: x.path })}
                  class={`flowitem ${focus === x.path ? "focus" : ""}`}
                  onMouseEnter={() => setFocus(x.path)}
                  onClick={() => (
                    center(x.path, true),
                    setFocus(x.path),
                    patch({ doc: x.path, node: undefined })
                  )}
                  style={{ paddingLeft: `${8 + x.depth * 14}px` }}
                >
                  <span
                    class={`dot ${lit.changed.has(x.path) ? "amber" : x.loose ? "red" : ""}`}
                  />
                  <span style={{ minWidth: 0 }}>
                    <span class="nm" style={{ display: "block" }}>
                      {x.title}
                    </span>
                    <span class="pth" style={{ display: "block" }}>
                      {x.path}
                    </span>
                  </span>
                  <span
                    class="faint num"
                    style={{ fontSize: "var(--text-sm)" }}
                  >
                    {geo.stars.get(x.path)?.nodes ?? 0}
                  </span>
                </button>
              ))}
            </div>
          </div>
        </aside>
      )}
    </div>
  );
}

const SHAPE_ICONS: Record<Shape, preact.JSX.Element> = {
  radial: (
    <>
      <circle cx="12" cy="12" r="2.4" />
      <circle cx="12" cy="12" r="8.5" />
      <circle cx="12" cy="3.5" r="1.6" fill="currentColor" />
      <circle cx="19.4" cy="16.2" r="1.6" fill="currentColor" />
      <circle cx="4.6" cy="16.2" r="1.6" fill="currentColor" />
    </>
  ),
  metro: (
    <>
      <path d="M3 8h18M8 8c3.5 0 3.5 8 7 8h6" />
      <circle cx="15" cy="16" r="1.6" fill="currentColor" />
    </>
  ),
  lanes: (
    <>
      <rect x="3" y="4.5" width="7.5" height="5.5" rx="1.6" />
      <rect x="13.5" y="4.5" width="7.5" height="5.5" rx="1.6" />
      <rect x="3" y="14" width="7.5" height="5.5" rx="1.6" />
    </>
  ),
  islands: (
    <>
      <circle cx="8" cy="9" r="5" />
      <circle cx="16.5" cy="15.5" r="4.5" />
    </>
  ),
  force: (
    <>
      <circle cx="6" cy="7" r="2.2" />
      <circle cx="17.5" cy="5.5" r="1.8" />
      <circle cx="11.5" cy="17.5" r="2.4" />
      <circle cx="19.5" cy="15.5" r="1.6" />
      <path d="M8.1 6.6 15.7 5.8M7.1 9 10.4 15.4M14 16.9l3.9-1.1M17.8 7.3l1.4 6.5" />
    </>
  ),
};

/** The PR side's actions, each its button's key (lib/keys.ts#KEYS). */
const PR_KEYS = [
  "open",
  "merge",
  "cleanup",
  "checkout",
  "restack",
  "github",
  "link",
  "reread",
] as const;

/** The shapes an atlas can take, as icons beside its legend; the one picked lit by a pill that slides to it. */
function ShapePicker({
  value,
  onChange,
}: {
  value: Shape;
  onChange: (s: Shape) => void;
}) {
  return (
    <div
      class="shapes"
      role="radiogroup"
      aria-label="The atlas's shape"
      style={{ "--at": SHAPES.findIndex((s) => s.value === value) }}
    >
      {SHAPES.map((s) => (
        <button
          type="button"
          key={s.value}
          role="radio"
          aria-checked={value === s.value}
          class={value === s.value ? "on" : ""}
          title={s.label}
          aria-label={s.label}
          onClick={() => onChange(s.value)}
        >
          <svg
            width="18"
            height="18"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.6"
            stroke-linecap="round"
            aria-hidden="true"
          >
            {SHAPE_ICONS[s.value]}
          </svg>
        </button>
      ))}
    </div>
  );
}

/** A marker as the atlas draws it, alone, for a legend: a PR's or a doc's, in its state, with what it carries. */
export const LegendMark = ({
  prs,
  state,
  marks = {},
}: {
  prs: boolean;
  state: string;
  marks?: GNode["marks"];
}) => (
  <svg width="18" height="18" viewBox="-11 -11 22 22" aria-hidden="true">
    <g class={`g-node ${prs ? "pr" : "doc"} ${state} plain-ring`}>
      <Marker
        n={{ id: "", label: "", state, lane: "", group: "", marks }}
        docs={!prs}
      />
    </g>
  </svg>
);

/** A line as an atlas draws it, alone, for a legend: its classes, and its line's hue. */
export const LegendLine = ({ cls, hue }: { cls: string; hue?: number }) => (
  <svg width="22" height="10" aria-hidden="true">
    <path d="M1 5h20" class={cls} style={tint(hue)} />
  </svg>
);

/**
 * What the generic shapes' markers and lines mean: a doc's part in a change; a PR's state by its marker's shape and fill, its line's
 * color by the ring, what it carries, the hubs; then the lines. The app's legend draws them too (ui/Legend.tsx#LegendButton).
 */
function GraphLegend({ prs, hubs }: { prs: boolean; hubs: boolean }) {
  const mk = (state: string, marks?: GNode["marks"]) => (
    <LegendMark prs={prs} state={state} marks={marks} />
  );
  const line = (kind: string, hue?: number) => (
    <LegendLine
      cls={`g-edge ${kind} ${hue === undefined ? "" : "hued"}`}
      hue={hue}
    />
  );
  if (!prs) {
    return (
      <div class="legend" aria-label="Legend">
        <span>
          {mk("root")} root {mk("chg")} changed {mk("lit")} on the way{" "}
          {mk("plain")} untouched
        </span>
        <span>
          {line("tree")} attached {line("cross")} cross-link
        </span>
      </div>
    );
  }
  return (
    <div class="legend" aria-label="Legend">
      <span title="A PR's state reads from its marker's middle: its shape and fill">
        {mk("open")} open {mk("draft")} draft {mk("local")} no PR yet{" "}
        {mk("merged")} merged {mk("closed")} closed
      </span>
      <span title="Each line has a color of its own, as on a subway map: a PR's ring, its lines and its card's edge">
        <span class="legend-hues">
          {[0, 1, 2, 3, 4, 5, 6].map((h) => (
            <i key={h} style={tint(h)} />
          ))}
        </span>
        its line's color
        {hubs && (
          <>
            <svg width="30" height="16" aria-hidden="true">
              <rect class="g-hub" x="1" y="2" width="28" height="12" rx="6" />
            </svg>
            the branch it merges into
          </>
        )}
      </span>
      <span>
        {mk("open", { checks: "pass" })} checks pass{" "}
        {mk("open", { checks: "fail" })} fail{" "}
        {mk("open", { checks: "pending" })} running
      </span>
      <span>
        {mk("open", { clash: true })} conflicts {mk("open", { restack: true })}{" "}
        restack <b class="legend-news">bold</b> new since you looked
      </span>
      <span>
        {line("stack", 0)} stacked {line("mention")} names {line("link")} your
        link
      </span>
    </div>
  );
}

/** What the atlas has nothing to draw for: what's missing, and how to get some. */
function AtlasEmpty({
  kind,
  g,
  reload,
}: {
  kind: "docs" | "prs";
  g?: PrGraph;
  reload: () => void;
}) {
  return (
    <div class="atlas-empty">
      {kind === "docs" ? (
        <div class="atlas-empty-card">
          <div class="ei">
            <Glyph />
          </div>
          <h3>No tree docs here yet</h3>
          <p class="muted">
            A tree doc is a Markdown file whose tree tells one flow of the code,
            each node naming the code it explains;{" "}
            <span class="mono">docs/index.md</span> is the root tree the others
            hang from. Write one in{" "}
            <a
              class="linkish"
              href="https://github.com/Ouzx/treefy#readme"
              target="_blank"
              rel="noreferrer noopener"
            >
              the treefy format
            </a>
            , and it shows here.
          </p>
        </div>
      ) : (
        <div class="atlas-empty-card">
          <div class="ei">
            <Branch size={18} />
          </div>
          <h3>No PRs or branches yet</h3>
          <p class="muted">
            Each pull request shows here on the branch it merges into, and each
            branch here with commits of its own. Open a PR, or push a branch,
            then read again.
          </p>
          {g?.source === "local" && (
            <p class="faint">
              gh can't list this repo's PRs here: sign in with{" "}
              <span class="mono">gh auth login</span>, in a clone whose remote
              is on GitHub.
            </p>
          )}
          <button type="button" class="btn small" onClick={reload}>
            Read again
          </button>
        </div>
      )}
    </div>
  );
}

/** The tip of the doc under the pointer, beside it; it alone draws again as the pointer moves. */
function DocTip({
  api,
  stage,
  ...rest
}: {
  api: { current?: (path?: string, e?: PointerEvent) => void };
  stage: { current: HTMLDivElement | null };
  cat: Catalog;
  lit: ReturnType<typeof lighting>;
  review?: Review;
}) {
  const [at, setAt] = useState<{ path: string; x: number; y: number }>();
  api.current = (path, e) => {
    const [b, z] = [stage.current?.getBoundingClientRect(), zoomOf()];
    setAt(
      path && e && b
        ? { path, x: (e.clientX - b.left) / z, y: (e.clientY - b.top) / z }
        : undefined
    );
  };
  return at ? (
    <Tip {...at} w={stage.current?.clientWidth ?? 0} {...rest} />
  ) : null;
}

function Tip({
  path,
  x,
  y,
  w,
  cat,
  lit,
  review,
}: {
  path: string;
  x: number;
  y: number;
  w: number;
  cat: Catalog;
  lit: ReturnType<typeof lighting>;
  review?: Review;
}) {
  const f = cat.flows.find((x) => x.path === path);
  const l = lit.docs.get(path);
  const tones = { add: 0, del: 0, flag: 0 };
  for (const n of l?.nodes ?? []) {
    if (n.tone) {
      tones[n.tone]++;
    }
  }
  const nodes = l?.nodes.length ?? (f?.tree ? model(f.tree).order.length : 0);
  const left = x + 260 > w ? x - 250 : x + 16;
  return (
    <div class="tip" style={{ left: `${left}px`, top: `${y + 14}px` }}>
      <div class="t">{f?.title ?? path}</div>
      <div class="p">{path}</div>
      <div class="row">
        <Badge>{plural(nodes, "node")}</Badge>
        {f?.attach.length ? (
          <Badge tone="purple">attaches {f.attach.length}</Badge>
        ) : null}
        {l && l.status !== "unchanged" && (
          <Badge tone="amber">{l.status}</Badge>
        )}
        {tones.add ? <Badge tone="green">+{tones.add}</Badge> : null}
        {tones.del ? <Badge tone="red">−{tones.del}</Badge> : null}
        {tones.flag ? (
          <Badge tone="amber">{plural(tones.flag, "flag")}</Badge>
        ) : null}
      </div>
      <div
        class="faint"
        style={{ marginTop: "8px", fontSize: "var(--text-sm)" }}
      >
        {review && l
          ? "Press to read it, twice to review this flow"
          : "Press to read it"}
      </div>
    </div>
  );
}
