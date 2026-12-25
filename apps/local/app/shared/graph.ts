/** A node of an atlas, a doc or a PR, as a shape places it. */
export interface GNode {
  id: string;
  label: string;
  /** A second line: a doc's path, a PR's author and branch. */
  sub?: string;
  /** How its marker draws: a PR's state, a doc's part in a change. */
  state: string;
  /** What it hangs from: a doc's parent in the root tree, the PR it's stacked on. */
  parent?: string;
  /** The branch it merges into: its trunk. */
  base?: string;
  /** When it began, in ms; nodes with none keep their order. */
  time?: number;
  /** A doc's star: its disc's radius, and a dot for each node of its tree, with that node's part in a change. */
  r?: number;
  dots?: (string | undefined)[];
  /** A PR's line color, one of `LINES`: its ring and its lines (`hues`). */
  hue?: number;
  /** What a PR's marker carries beside its state: its checks, a conflict, a parent that moved on. A PR's name is measured bold. */
  marks?: {
    checks?: "pass" | "fail" | "pending";
    clash?: boolean;
    restack?: boolean;
  };
}

/** A line between two nodes: what hangs from what, a stack, a cross-link. */
export interface GEdge {
  from: string;
  to: string;
  kind: "tree" | "stack" | "cross";
  /** On the way to a change. */
  lit?: boolean;
}

/** How an atlas is laid out: the docs around their root, the PRs as a subway's lines along the branches they merge into. */
export type Shape = "radial" | "metro";

/** Something a shape draws under its nodes: a trunk or a line in metro, a ring in radial. */
export interface Ground {
  kind: "trunk" | "line" | "join" | "ring";
  d?: string;
  label?: string;
  lx?: number;
  ly?: number;
  cx?: number;
  cy?: number;
  r?: number;
  x?: number;
  y?: number;
  w?: number;
  h?: number;
  /** The state of the PR a line or join belongs to. */
  state?: string;
  /** The station a join leads to, or a line starts at. */
  at?: string;
  /** A line's stations in order; drawn through where they are (`track`). */
  stops?: string[];
  /**
   * Where a line runs level at a station's height, before or past it, as `[the station's index in stops, a station of another line,
   * how far from it]`: out to where a line leaves it or lands on it there.
   */
  hold?: [number, string, number][];
  /** A merged line's end: how far past its last station it rises, into the trunk at `ty` or onto its parent's line at `into`'s height. */
  rise?: number;
  /** The station on its parent's line a merged stacked line lands level with. */
  into?: string;
  /** An open line's end: it runs on to now, this far right. */
  now?: number;
  /** A closed line's end: a bar. */
  stop?: true;
  /** The station on its parent's line a join leaves level with; none when it leaves the trunk at `ty`. */
  from?: string;
  /** The trunk a join leaves or a line rises into. */
  ty?: number;
}

type Pt = { x: number; y: number };
export interface Box {
  x0: number;
  y0: number;
  x1: number;
  y1: number;
}

/** Where a node's name and second line draw from its place, by `anchor`, cut to fit; and the box they and its marker fill around it. */
export interface Label {
  name: string;
  sub: string;
  anchor: "start" | "middle" | "end";
  x: number;
  /** The name's baseline, and the second line's. */
  y: number;
  sy: number;
  box: Box;
}

export interface Plan {
  /** Each node's place: its marker's center. */
  pos: Map<string, Pt>;
  labels: Map<string, Label>;
  ground: Ground[];
  box: Box;
}

/** Which text a width is of: a node's name, a PR's (bold), its second line (mono), a ground's label (small capitals). */
export type Font = "name" | "strong" | "sub" | "label";
/** How wide a text draws, in px. */
export type Measure = (text: string, font: Font) => number;
/** A width guessed from the characters alone, where nothing can measure one: the tests. */
export const guess: Measure = (t, font) =>
  t.length * { name: 6.6, strong: 7, sub: 6.3, label: 7.8 }[font];

/** How many line colors there are: the palette's, in an order whose neighbors stay apart (the stylesheet's --line-0…6). */
export const LINES = 7;
/** A line's color: a PR's by its number, so PRs opened one after another differ; anything else's by its id. */
export function slot(id: string) {
  const n = /:(\d+)$/.exec(id);
  if (n) {
    return Number(n[1]) % LINES;
  }
  let h = 0;
  for (const c of id) {
    h = (Math.imul(h, 31) + c.charCodeAt(0)) | 0;
  }
  return ((h % LINES) + LINES) % LINES;
}

/**
 * Each node's line color, as metro draws its lines: what goes on along a line, a node's first child, takes the line's color; a node
 * that starts a line, its own. A color depends on the node and its parents alone, so nothing else shown or hidden repaints it.
 */
export function hues(nodes: GNode[]) {
  const { kids, roots } = shapeOf(nodes);
  const out = new Map<string, number>();
  const walk = (n: GNode, hue: number) => {
    out.set(n.id, hue);
    const [first, ...rest] = kids.get(n.id) ?? [];
    if (first) {
      walk(first, hue);
    }
    for (const c of rest) {
      walk(c, slot(c.id));
    }
  };
  for (const r of roots) {
    walk(r, slot(r.id));
  }
  return out;
}

/** A text cut to a width, an ellipsis at its end; whole when it fits. */
export function fit(text: string, w: number, font: Font, measure: Measure) {
  if (measure(text, font) <= w) {
    return text;
  }
  let [lo, hi] = [0, text.length - 1];
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1;
    if (measure(`${text.slice(0, m).trimEnd()}…`, font) <= w) {
      lo = m;
    } else {
      hi = m - 1;
    }
  }
  return `${text.slice(0, lo).trimEnd()}…`;
}

/** How wide a label may grow in each shape before it's cut. */
const WIDE = { radial: 180, metro: 220 };
/** Whether two boxes come closer than a few px. */
const meets = (a: Box, b: Box, gap = 6) =>
  a.x0 < b.x1 + gap &&
  b.x0 < a.x1 + gap &&
  a.y0 < b.y1 + gap &&
  b.y0 < a.y1 + gap;
const shift = (b: Box, x: number, y: number): Box => ({
  x0: b.x0 + x,
  y0: b.y0 + y,
  x1: b.x1 + x,
  y1: b.y1 + y,
});
/** Whether boxes keep clear of each other and of the ones already placed. */
const clear = (boxes: Box[], placed: Box[]) =>
  boxes.every(
    (b, i) =>
      !placed.some((o) => meets(b, o)) &&
      !boxes.some((o, j) => j > i && meets(b, o))
  );
/** How far a node's marker reaches from its place: a star with its ring of dots, a PR's ring with its marks, else a dot. */
const reach = (n: GNode) => (n.r ? n.r + 16 : n.marks ? 12 : 9);

/**
 * A node's label: its name from (x, y) and its second line from (x, sy), by `anchor`, each cut to `w`; its box holds the marker too.
 * A PR's name is measured bold, so it fits when it's news.
 */
function label(
  n: GNode,
  anchor: Label["anchor"],
  x: number,
  y: number,
  sy: number,
  w: number,
  measure: Measure
): Label {
  const font = n.marks ? "strong" : "name";
  const name = fit(n.label, w, font, measure);
  const sub = n.sub ? fit(n.sub, w, "sub", measure) : "";
  // The text, and the halo it's drawn with
  const wide = Math.max(measure(name, font), sub ? measure(sub, "sub") : 0) + 3;
  const x0 =
    anchor === "start"
      ? x - 1.5
      : anchor === "end"
        ? x - wide + 1.5
        : x - wide / 2;
  const e = reach(n);
  return {
    name,
    sub,
    anchor,
    x,
    y,
    sy,
    box: {
      x0: Math.min(x0, -e),
      y0: Math.min(y - 11, sub ? sy - 10 : y, -e),
      x1: Math.max(x0 + wide, e),
      y1: Math.max(y + 4, sub ? sy + 4 : y, e),
    },
  };
}

/** A label away from a middle: beside the marker on the left and right, above or below it near the top and bottom. */
function outward(n: GNode, angle: number, w: number, measure: Measure) {
  const [c, s, e] = [Math.cos(angle), Math.sin(angle), reach(n)];
  if (Math.abs(c) < 0.34) {
    return s < 0
      ? label(n, "middle", 0, n.sub ? -e - 19 : -e - 7, -e - 6, w, measure)
      : label(n, "middle", 0, e + 15, e + 28, w, measure);
  }
  return label(
    n,
    c < 0 ? "end" : "start",
    c < 0 ? -e - 6 : e + 6,
    n.sub ? -2 : 4,
    11,
    w,
    measure
  );
}

const r1 = (v: number) => Math.round(v * 10) / 10;
/** A bend from one place to another, level at both ends: from a line to a branch, between stations at two heights. */
const bend = (p: Pt, q: Pt) => {
  const mx = r1((p.x + q.x) / 2);
  return `C ${mx} ${r1(p.y)}, ${mx} ${r1(q.y)}, ${r1(q.x)} ${r1(q.y)}`;
};
const curve = (p: Pt, q: Pt) => `M ${r1(p.x)} ${r1(p.y)} ${bend(p, q)}`;

/** How wide a metro join or rise bends, and how far a join comes in level to its station, clear of the names in its column. */
const BEND = 36;
const IN = 14;

/**
 * A metro line or join as drawn from where its stations are now. A line through each of its stations, at each one's height as far
 * as the lines leaving it or landing on it there, before or past it, and bending between two at two heights; and its end, rising
 * into the trunk or onto its parent's line, a bar, or on to now. A join from just before its station, over the trunk or level with
 * the station of its parent's line it leaves by, coming in level. So where a line leaves or lands keeps across from the station it
 * belongs to and level with the line it meets, which reaches out to it, wherever either moves. Nothing while a station has no place.
 */
export function track(
  g: Ground,
  at: (id: string) => Pt | undefined
): string | undefined {
  if (g.kind === "join") {
    const [to, from] = [
      at(g.at!),
      g.from === undefined ? undefined : at(g.from),
    ];
    if (!to || (g.from !== undefined && !from)) {
      return undefined;
    }
    return `${curve({ x: to.x - BEND - IN, y: from ? from.y : g.ty! }, { x: to.x - IN, y: to.y })} H ${r1(to.x)}`;
  }
  const pts = (g.stops ?? []).map(at);
  const holds = (g.hold ?? []).map(([i, id, dx]) => ({ i, q: at(id), dx }));
  const into = g.into === undefined ? undefined : at(g.into);
  if (
    !pts.length ||
    pts.some((q) => !q) ||
    holds.some((h) => !h.q) ||
    (g.into !== undefined && !into)
  ) {
    return undefined;
  }
  // Each station's stretch at its height, from the first place on it to the last
  const span = (i: number) => {
    const xs = [
      pts[i]!.x,
      ...holds.filter((h) => h.i === i).map((h) => h.q!.x + h.dx),
    ];
    return [Math.min(...xs), Math.max(...xs)] as const;
  };
  let d = "";
  let p: Pt | undefined;
  for (const [i, q] of (pts as Pt[]).entries()) {
    const [a, b] = span(i);
    d += p
      ? Math.abs(q.y - p.y) < 0.5
        ? ` H ${r1(a)}`
        : ` ${bend(p, { x: a, y: q.y })}`
      : `M ${r1(a)} ${r1(q.y)}`;
    if (b > a) {
      d += ` H ${r1(b)}`;
    }
    p = { x: b, y: q.y };
  }
  if (g.rise !== undefined) {
    const s = { x: Math.max(p!.x, pts.at(-1)!.x + g.rise), y: p!.y };
    d += ` H ${r1(s.x)} ${bend(s, { x: s.x + BEND, y: into ? into.y : g.ty! })}`;
  } else if (g.stop) {
    d += " h 26 m 0 -7 v 14";
  } else if (g.now !== undefined) {
    d += ` H ${r1(Math.max(g.now, p!.x + 30))}`;
  }
  return d;
}

/** What hangs from each node, the nodes that hang from none, and an order: by time when every node has one, else as given. */
function shapeOf(nodes: GNode[]) {
  const ids = new Set(nodes.map((n) => n.id));
  const kids = new Map<string, GNode[]>();
  for (const n of nodes) {
    if (n.parent && ids.has(n.parent)) {
      kids.set(n.parent, [...(kids.get(n.parent) ?? []), n]);
    }
  }
  const timed = nodes.length > 0 && nodes.every((n) => n.time !== undefined);
  const order = new Map(nodes.map((n, i) => [n.id, i]));
  const before = (a: GNode, b: GNode) =>
    timed ? a.time! - b.time! : order.get(a.id)! - order.get(b.id)!;
  for (const list of kids.values()) {
    list.sort(before);
  }
  return {
    kids,
    roots: nodes.filter((n) => !n.parent || !ids.has(n.parent)).sort(before),
    timed,
    before,
  };
}

type Laid = Pick<Plan, "pos" | "labels" | "ground">;

/** A metro row's height; the gutter before each column, where lines rise out of the column before it, then join the one after. */
const LH = 58;
const GUTTER = 2 * BEND + IN;

/**
 * Metro: each base a trunk in the middle of its PRs' rows, in columns in time order. A column takes PRs one after another, each on
 * the free row nearest its trunk, the one below before the one above, until it holds as many as keep the whole about a screen's
 * shape; then the next begins, so a gap in time is a step like any other. Each PR on a trunk starts a line, what hangs from a node
 * goes on along its line, the first of it, and the rest start lines of their own, leaving it. A line holds its row while anything is
 * still to come on it: its stations, the lines leaving it and those landing back on it; then it ends, in the next gutter: a merged
 * line goes back into its trunk, from above or below, or a stacked one onto its parent's line, a closed one stops, and an open one
 * runs on to now, keeping its row. A row a line has left goes to the next line needing one. Lines move between rows only in the
 * gutters, where no name is, and each column is as wide as its widest name. Without bases (docs), the roots start the lines, down
 * from the top. Its lines and joins are kept as the stations they pass, so they're drawn from wherever those stations are.
 */
function metro(nodes: GNode[], measure: Measure): Laid {
  const { kids, roots, timed, before } = shapeOf(nodes);
  const byId = new Map(nodes.map((n) => [n.id, n]));
  // A station's name sits above its line and its second line below, so the line runs between them
  const labels = new Map(
    nodes.map((n) => [
      n.id,
      label(n, "start", -6, -13, 23, WIDE.metro, measure),
    ])
  );
  interface Block {
    base?: string;
    rows: (Line | undefined)[];
    ty?: number;
    top: number;
  }
  interface Line {
    ids: string[];
    up?: Line;
    block: Block;
    row: number;
    /** Its stations and the lines leaving it still to place; the last column anything happens on it; and how it ends. */
    left: number;
    e: number;
    end?: "rise" | "stop" | "now";
  }
  const blocks = new Map<string | undefined, Block>();
  const lines: Line[] = [];
  const lineOf = new Map<string, Line>();
  const start = (n: GNode, block: Block, up?: Line) => {
    const l: Line = {
      ids: [],
      block,
      row: 0,
      left: 0,
      e: 0,
      ...(up && { up }),
    };
    lines.push(l);
    for (let m: GNode | undefined = n; m; m = kids.get(m.id)?.[0]) {
      l.ids.push(m.id);
      lineOf.set(m.id, l);
      l.left++;
      for (const c of kids.get(m.id)?.slice(1) ?? []) {
        (l.left++, start(c, block, l));
      }
    }
    const last = byId.get(l.ids.at(-1)!)!.state;
    if (
      timed &&
      l.ids.some((id) => !["merged", "closed"].includes(byId.get(id)!.state))
    ) {
      l.end = "now";
    } else if (last === "closed") {
      l.end = "stop";
    } else if (last === "merged" && (up || block.base !== undefined)) {
      l.end = "rise";
    }
  };
  for (const r of roots) {
    start(
      r,
      blocks.get(r.base) ??
        blocks
          .set(r.base, {
            ...(r.base !== undefined && { base: r.base }),
            rows: [],
            top: 0,
          })
          .get(r.base)!
    );
  }

  // Each node in time, after what it hangs from, to a column; a line's first to a row
  const col = new Map<string, number>();
  const cap = Math.max(
    2,
    Math.round(Math.sqrt((nodes.length * (WIDE.metro + GUTTER)) / (1.4 * LH)))
  );
  let [sweep, used] = [0, 0];
  const free = (l: Line | undefined, c: number) =>
    !l || (l.left === 0 && l.end !== "now" && l.e < c);
  const done = (l: Line) => {
    if (!l.up) {
      return;
    }
    // A merged stacked line lands on its parent's line in the gutter after it ends, and that line goes on past it
    if (l.end === "rise") {
      l.up.e = Math.max(l.up.e, l.e + 1);
    }
    if (--l.up.left === 0) {
      done(l.up);
    }
  };
  const place = (n: GNode) => {
    // Nodes no root reaches, stacked round in a loop, have no line
    if (col.has(n.id) || !lineOf.has(n.id)) {
      return;
    }
    const up = n.parent === undefined ? undefined : byId.get(n.parent);
    if (up) {
      place(up);
    }
    const l = lineOf.get(n.id)!;
    let c = Math.max(sweep, up ? col.get(up.id)! + 1 : 0);
    if (n.id === l.ids[0]) {
      const { rows } = l.block;
      let r = rows.findIndex((h) => free(h, c));
      // The column full: the next one as soon as a row frees, else a new row
      const soon = Math.min(
        ...rows.map((h) =>
          h!.left === 0 && h!.end !== "now" ? h!.e + 1 : Infinity
        )
      );
      if (r < 0 && used >= cap && soon < Infinity) {
        [c, r] = [
          Math.max(c, soon),
          rows.findIndex((h) => free(h, Math.max(c, soon))),
        ];
      }
      if (r < 0) {
        [r, used] = [rows.length, used + 1];
      }
      rows[r] = l;
      l.row = r;
      if (l.up) {
        l.up.e = Math.max(l.up.e, c);
      }
    }
    col.set(n.id, c);
    sweep = c;
    l.e = Math.max(l.e, c);
    if (--l.left === 0) {
      done(l);
    }
  };
  for (const n of [...nodes].sort(before)) {
    place(n);
  }

  // Each column as wide as its widest name, a gutter before it; each trunk, then its rows
  const last = Math.max(0, ...lines.map((l) => l.e)) + 2;
  const wide = Array.from({ length: last + 1 }, () => 0);
  for (const [id, c] of col) {
    wide[c] = Math.max(wide[c]!, labels.get(id)!.box.x1);
  }
  const xs = [GUTTER];
  for (let c = 1; c <= last; c++) {
    xs.push(xs[c - 1]! + wide[c - 1]! + 6 + GUTTER);
  }
  const gutter = (c: number) => xs[c]! - GUTTER;
  // Each band in turn, a row apart: a trunk in the middle of its rows, the first below it, the next above, and on out; without one
  // (docs), its rows down from the top
  let y = 0;
  for (const b of blocks.values()) {
    if (b.base === undefined) {
      b.top = y;
    } else {
      b.ty = y + (b.rows.length >> 1) * LH;
    }
    y += (b.rows.length + 2) * LH;
  }
  const yOf = ({ block: b, row: r }: Line) =>
    b.ty === undefined
      ? b.top + r * LH
      : b.ty + (r % 2 ? -1 : 1) * ((r >> 1) + 1) * LH;
  const pos = new Map(
    [...col].map(([id, c]) => [id, { x: xs[c]!, y: yOf(lineOf.get(id)!) }])
  );

  // Where a line leaves l or lands on it in column c's gutter, across from a station of its own: level with l's station in column c,
  // else its last before, whose stretch reaches out to there
  const hold = new Map<Line, [number, string, number][]>();
  const meet = (l: Line, c: number, id: string, dx: number) => {
    const i = l.ids.findLastIndex((s) => col.get(s)! <= c);
    hold.set(l, [...(hold.get(l) ?? []), [i, id, dx]]);
    return l.ids[i]!;
  };
  const ground: Ground[] = [];
  const drawn = lines.map((l) => {
    const [first, end] = [l.ids[0]!, l.ids.at(-1)!];
    const [c, state] = [col.get(first)!, byId.get(first)!.state];
    // In from the trunk or off its parent's line, in the gutter before its first station
    if (l.up) {
      ground.push({
        kind: "join",
        at: first,
        from: meet(l.up, c, first, -BEND - IN),
        state,
      });
    } else if (l.block.ty !== undefined) {
      ground.push({ kind: "join", at: first, ty: l.block.ty, state });
    }
    const g: Ground = {
      kind: "line",
      stops: l.ids,
      state: byId.get(end)!.state,
      at: first,
    };
    // Out in the gutter after it ends
    const rise = gutter(l.e + 1) - pos.get(end)!.x;
    if (l.end === "now") {
      g.now = gutter(last);
    } else if (l.end === "stop") {
      g.stop = true;
    } else if (l.end === "rise" && l.up) {
      Object.assign(g, { rise, into: meet(l.up, l.e + 1, end, rise + BEND) });
    } else if (l.end === "rise") {
      Object.assign(g, { rise, ty: l.block.ty });
    }
    return g;
  });
  for (const [i, l] of lines.entries()) {
    if (hold.has(l)) {
      drawn[i]!.hold = hold.get(l);
    }
  }
  ground.push(...drawn);
  // Each trunk's name at its left end, in line with it, clear of the lines leaving it up and down
  for (const b of blocks.values()) {
    if (b.ty === undefined) {
      continue;
    }
    const name = fit(b.base!, 220, "label", measure);
    ground.push({
      kind: "trunk",
      label: name,
      d: `M -20 ${b.ty} H ${r1(gutter(last) + 30)}`,
      lx: -28 - measure(name, "label"),
      ly: b.ty + 4,
      x: -20,
      y: b.ty,
      w: gutter(last) + 50,
      h: 0,
    });
  }
  return { pos, labels, ground };
}

/**
 * Radial: the one root that holds the rest in the middle, the roots it can't reach on a ring of their own outside; with none that does,
 * the roots on the first ring round an empty middle. What hangs from each further out, within its share of the circle. Each label
 * points away from the middle, and each ring sits as close in as its labels allow, clear of each other and of all inside it.
 */
function radial(nodes: GNode[], measure: Measure): Laid {
  const { kids, roots } = shapeOf(nodes);
  const pos = new Map<string, Pt>();
  const labels = new Map<string, Label>();
  const ground: Ground[] = [];
  const leaves = new Map<string, number>();
  const count = (n: GNode): number =>
    leaves.get(n.id) ??
    leaves
      .set(n.id, (kids.get(n.id) ?? []).reduce((s, c) => s + count(c), 0) || 1)
      .get(n.id)!;
  const rings: { n: GNode; a: number }[][] = [];
  const spread = (list: GNode[], depth: number, from: number, span: number) => {
    const total = list.reduce((s, n) => s + count(n), 0);
    for (const n of list) {
      const s = (span * count(n)) / total;
      (rings[depth] ??= []).push({ n, a: from + s / 2 - Math.PI / 2 });
      spread(kids.get(n.id) ?? [], depth + 1, from, s);
      from += s;
    }
  };
  // What the first ring keeps clear of: the root in the middle, or the room for one
  const placed: Box[] = [];
  const [hub, ...rest] = roots;
  if (hub && (!rest.length || kids.has(hub.id))) {
    const l = label(
      hub,
      "middle",
      0,
      reach(hub) + 15,
      reach(hub) + 28,
      WIDE.radial,
      measure
    );
    pos.set(hub.id, { x: 0, y: 0 });
    labels.set(hub.id, l);
    placed.push(l.box);
    spread(kids.get(hub.id) ?? [], 1, 0, 2 * Math.PI);
    if (rest.length) {
      spread(rest, rings.length || 1, 0, 2 * Math.PI);
    }
  } else {
    ground.push({ kind: "ring", cx: 0, cy: 0, r: 26 });
    placed.push({ x0: -30, y0: -30, x1: 30, y1: 30 });
    spread(roots, 1, 0, 2 * Math.PI);
  }
  let R = 0;
  rings.forEach((ring, d) => {
    const ls = ring.map(({ n, a }) => outward(n, a, WIDE.radial, measure));
    const boxes = (R: number) =>
      ring.map(({ a }, i) =>
        shift(ls[i]!.box, Math.cos(a) * R, Math.sin(a) * R)
      );
    R = Math.max(
      R + 2 * Math.max(...ring.map(({ n }) => reach(n))) + 60,
      d === 1 ? 110 : 0
    );
    for (let k = 0; k < 500 && !clear(boxes(R), placed); k++) {
      R += 6;
    }
    ring.forEach(
      ({ n, a }, i) => (
        pos.set(n.id, { x: Math.cos(a) * R, y: Math.sin(a) * R }),
        labels.set(n.id, ls[i]!)
      )
    );
    placed.push(...boxes(R));
    ground.push({ kind: "ring", cx: 0, cy: 0, r: R });
  });
  return { pos, labels, ground };
}

/**
 * Where a shape puts a graph's nodes and their labels, what it draws under them, and the box they fill. A node pinned, dropped
 * there by hand, stays at its pin; metro's lines are drawn through where their stations end up.
 */
export function plan(
  shape: Shape,
  nodes: GNode[],
  measure: Measure = guess,
  pins?: ReadonlyMap<string, Pt>
): Plan {
  const { pos, labels, ground } = { metro, radial }[shape](nodes, measure);
  for (const [id, q] of pins ?? []) {
    if (pos.has(id)) {
      pos.set(id, { x: q.x, y: q.y });
    }
  }
  for (const g of ground) {
    if (g.kind === "line" || g.kind === "join") {
      g.d = track(g, (id) => pos.get(id));
    }
  }
  const boxes = [...pos].map(([id, q]) => shift(labels.get(id)!.box, q.x, q.y));
  for (const g of ground) {
    if (g.cx !== undefined) {
      boxes.push({
        x0: g.cx - g.r!,
        y0: g.cy! - g.r!,
        x1: g.cx + g.r!,
        y1: g.cy! + g.r!,
      });
    }
    if (g.x !== undefined) {
      boxes.push({ x0: g.x, y0: g.y!, x1: g.x + g.w!, y1: g.y! + g.h! });
    }
    if (g.lx !== undefined && g.label) {
      const w = measure(g.label, "label");
      boxes.push({ x0: g.lx, y0: g.ly! - 12, x1: g.lx + w, y1: g.ly! + 4 });
    }
  }
  const box = boxes.length
    ? {
        x0: Math.min(...boxes.map((b) => b.x0)) - 40,
        y0: Math.min(...boxes.map((b) => b.y0)) - 40,
        x1: Math.max(...boxes.map((b) => b.x1)) + 40,
        y1: Math.max(...boxes.map((b) => b.y1)) + 40,
      }
    : { x0: -200, y0: -200, x1: 200, y1: 200 };
  return { pos, labels, ground, box };
}
