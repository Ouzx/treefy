import { resolveLink } from "@treefy/core";
import type { Catalog, Review } from "@treefy/core";

import { looseOf } from "../../shared/derive";
import { links as linksOf, model, touched } from "../../shared/tree";

/** A node of a doc, by its place from the doc's middle. */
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
  cross?: boolean;
}
type Pt = Pick<Star, "x" | "y">;

/** An edge's line between its two docs where they are now, bent toward the middle. */
export const lineOf = ({ cross }: Edge, a: Pt & { root: boolean }, b: Pt) => {
  const bend = cross ? 0.3 : (a.root ? 0.82 : 0.65) / 2;
  return `M${a.x},${a.y} Q${(a.x + b.x) * bend},${(a.y + b.y) * bend} ${b.x},${b.y}`;
};

/** The room kept between two docs, their nodes' dots counted. */
const GAP = 44;
/** Moves docs that would lie over each other apart, each as little as it takes; the root, in the middle, stays. */
export function spread(all: readonly (Pt & Pick<Star, "r" | "root">)[]) {
  for (let k = 0; k < 80; k++) {
    let moved = false;
    for (const [i, a] of all.entries()) {
      for (const b of all.slice(i + 1)) {
        const [dx, dy] = [b.x - a.x, b.y - a.y];
        const far = Math.hypot(dx, dy) || 1;
        const over = a.r + b.r + GAP - far;
        if (over <= 0.5) {
          continue;
        }
        moved = true;
        const [ux, uy] = far === 1 ? [1, 0] : [dx / far, dy / far];
        const share = a.root || b.root ? over : over / 2;
        if (!a.root) {
          a.x -= ux * share;
          a.y -= uy * share;
        }
        if (!b.root) {
          b.x += ux * share;
          b.y += uy * share;
        }
      }
    }
    if (!moved) {
      return;
    }
  }
}

const polar = (a: number, r: number): [number, number] => [
  Math.cos(a - Math.PI / 2) * r,
  Math.sin(a - Math.PI / 2) * r,
];

/** What a review does to each doc: whether it changed, and its nodes as dots with their change and flags. */
export function lighting(r?: Review) {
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
export function layout(cat: Catalog, lit: ReturnType<typeof lighting>) {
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
      return { x: dx, y: dy, tone: n.tone, name: n.name };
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
      return { x: dx, y: dy, tone: n.tone, name: n.name };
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
    edges.push({ from: s.parent, to: s.path });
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
        if (stars.has(p) && stars.has(to)) {
          edges.push({ from: p, to, cross: true });
        }
      }
    }
  }
  const all = [...stars.values()];
  spread(all);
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
