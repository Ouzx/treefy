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
  /** The branch it merges into: a trunk, in metro and radial. */
  base?: string;
  /** When it began, in ms; nodes with none keep their order. */
  time?: number;
  /** The row it rides in, in lanes. */
  lane: string;
  /** The island it sits on, in islands. */
  group: string;
  /** A doc drawn as a star, in radial and force: its disc's radius, and a dot for each node of its tree, with that node's part in a change. */
  r?: number;
  dots?: (string | undefined)[];
  /** A PR's line color, one of `LINES`: its ring, its lines and its card's edge (`hues`). */
  hue?: number;
  /** What a PR's marker carries beside its state: its checks, a conflict, a parent that moved on. A PR's name is measured bold. */
  marks?: {
    checks?: "pass" | "fail" | "pending";
    clash?: boolean;
    restack?: boolean;
  };
}

/** A line between two nodes: what hangs from what, a stack, a mention, a link you drew, a cross-link, a PR into its branch's hub. */
export interface GEdge {
  from: string;
  to: string;
  kind: "tree" | "stack" | "mention" | "link" | "cross" | "base";
  /** On the way to a change. */
  lit?: boolean;
}

export type Shape = "radial" | "metro" | "lanes" | "islands" | "force";
export const SHAPES: { value: Shape; label: string }[] = [
  { value: "radial", label: "Radial" },
  { value: "metro", label: "Metro" },
  { value: "lanes", label: "Lanes" },
  { value: "islands", label: "Islands" },
  { value: "force", label: "Force" },
];

/** Something a shape draws under its nodes: a trunk or a line in metro, a lane, an island, a ring. */
export interface Ground {
  kind: "trunk" | "line" | "join" | "lane" | "island" | "ring";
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
  /** Each node's place: a marker's center, or a card's in lanes. */
  pos: Map<string, Pt>;
  labels: Map<string, Label>;
  ground: Ground[];
  box: Box;
  /** A card's size, in lanes. */
  card: { w: number; h: number };
}

/** Which text a width is of: a node's name, a PR's (bold), its second line (mono), a ground's label (small capitals), a hub's (mono). */
export type Font = "name" | "strong" | "sub" | "label" | "hub";
/** How wide a text draws, in px. */
export type Measure = (text: string, font: Font) => number;
/** A width guessed from the characters alone, where nothing can measure one: the tests. */
export const guess: Measure = (t, font) =>
  t.length * { name: 6.6, strong: 7, sub: 6.3, label: 7.8, hub: 7.3 }[font];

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

/**
 * The branches PRs merge into as nodes of their own, in radial, force and islands: a hub for each base, and a line from it to each
 * PR on it not stacked on another shown, which hangs from it; in islands each island its own. Metro's trunks are those branches
 * already, and lanes have none.
 */
export function hubbed(
  shape: Shape,
  nodes: GNode[],
  edges: GEdge[]
): { nodes: GNode[]; edges: GEdge[] } {
  if (shape === "metro" || shape === "lanes") {
    return { nodes, edges };
  }
  const ids = new Set(nodes.map((n) => n.id));
  const hubs = new Map<string, GNode>();
  const spokes: GEdge[] = [];
  const out = nodes.map((n) => {
    if (n.base === undefined || (n.parent !== undefined && ids.has(n.parent))) {
      return n;
    }
    const id =
      shape === "islands" ? `hub:${n.base}@${n.group}` : `hub:${n.base}`;
    const h = hubs.get(id);
    // First among its PRs, so the order by time holds
    if (!h) {
      hubs.set(id, {
        id,
        label: n.base,
        state: "hub",
        lane: n.lane,
        group: n.group,
        ...(n.time !== undefined && { time: n.time }),
      });
    } else if (h.time !== undefined && n.time !== undefined) {
      h.time = Math.min(h.time, n.time);
    }
    spokes.push({ from: id, to: n.id, kind: "base" });
    return { ...n, parent: id };
  });
  return { nodes: [...hubs.values(), ...out], edges: [...spokes, ...edges] };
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

const CARD = { w: 236, h: 64 };
/** How wide a label may grow in each shape before it's cut. */
const WIDE = { radial: 180, metro: 220, islands: 160, force: 150 };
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
/** How far a node's marker reaches from its place: a hub's pill about, a star with its ring of dots, a PR's ring with its marks, else a dot. */
const reach = (n: GNode) =>
  n.state === "hub" ? 22 : n.r ? n.r + 16 : n.marks ? 12 : 9;

/** A hub's label: its branch's name inside its pill, which is its box. */
function pill(n: GNode, measure: Measure): Label {
  const name = fit(n.label, 160, "hub", measure);
  const w = measure(name, "hub") + 22;
  return {
    name,
    sub: "",
    anchor: "middle",
    x: 0,
    y: 4,
    sy: 4,
    box: { x0: -w / 2, y0: -12, x1: w / 2, y1: 12 },
  };
}

/**
 * A node's label: its name from (x, y) and its second line from (x, sy), by `anchor`, each cut to `w`; its box holds the marker too.
 * A PR's name is measured bold, so it fits when it's news; a hub's is its pill.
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
  if (n.state === "hub") {
    return pill(n, measure);
  }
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

/** Lanes: a row of cards for each lane, in time or in order, one card after another; a card's name and second line cut to it. */
function lanes(nodes: GNode[], measure: Measure): Laid {
  const { before } = shapeOf(nodes);
  const { w, h } = CARD;
  const pos = new Map<string, Pt>();
  const labels = new Map<string, Label>();
  const ground: Ground[] = [];
  const LH = h + 48;
  const LABEL = 132;
  [...Map.groupBy(nodes, (n) => n.lane)].forEach(([name, list], i) => {
    const y = i * LH;
    list.sort(before).forEach((n, j) => {
      pos.set(n.id, { x: LABEL + j * (w + 28) + w / 2, y });
      // After its marker, both lines within the card
      labels.set(n.id, {
        ...label(
          n,
          "start",
          -w / 2 + 34,
          -h / 2 + 25,
          -h / 2 + 45,
          w - 42,
          measure
        ),
        box: { x0: -w / 2, y0: -h / 2, x1: w / 2, y1: h / 2 },
      });
    });
    ground.push({
      kind: "lane",
      label: fit(name, LABEL - 30, "label", measure),
      x: -16,
      y: y - h / 2 - 14,
      w: LABEL + list.length * (w + 28) + 4,
      h: h + 28,
      lx: 0,
      ly: y + 4,
    });
  });
  return { pos, labels, ground };
}

/**
 * Islands: each group an island, its nodes around its middle, each label away from it, as close in as the labels allow; its name
 * above them all; its hubs side by side in its middle, inside the ring. The islands in rows, each as wide as what it holds.
 */
function islands(nodes: GNode[], measure: Measure): Laid {
  const { before } = shapeOf(nodes);
  const pos = new Map<string, Pt>();
  const labels = new Map<string, Label>();
  const ground: Ground[] = [];
  const isles = [...Map.groupBy(nodes, (n) => n.group)].map(([name, all]) => {
    const hubs = all.filter((n) => n.state === "hub");
    const list = all.filter((n) => n.state !== "hub").sort(before);
    const hls = hubs.map((h) => pill(h, measure));
    const span = hls.reduce((s, l) => s + l.box.x1 - l.box.x0 + 14, -14);
    let hx = -span / 2;
    const at = hls.map((l) => {
      const x = hx - l.box.x0;
      hx += l.box.x1 - l.box.x0 + 14;
      return { x, y: 0 };
    });
    const placed = hls.map((l, j) => shift(l.box, at[j]!.x, 0));
    const angle = (j: number) =>
      list.length === 1
        ? Math.PI / 2
        : (j / list.length) * 2 * Math.PI - Math.PI / 2;
    const ls = list.map((n, j) => outward(n, angle(j), WIDE.islands, measure));
    const boxes = (r: number) =>
      list.map((_, j) =>
        shift(ls[j]!.box, Math.cos(angle(j)) * r, Math.sin(angle(j)) * r)
      );
    let ring = list.length === 1 && !hubs.length ? 0 : 36;
    for (let k = 0; ring && k < 500 && !clear(boxes(ring), placed); k++) {
      ring += 6;
    }
    const r = Math.max(ring + 28, span / 2 + 16);
    const bs = [...boxes(ring), ...placed];
    const title = fit(name, 240, "label", measure);
    const top = Math.min(-r, ...bs.map((b) => b.y0)) - 10;
    const half = measure(title, "label") / 2;
    const ext = {
      x0: Math.min(-r, -half, ...bs.map((b) => b.x0)),
      y0: top - 12,
      x1: Math.max(r, half, ...bs.map((b) => b.x1)),
      y1: Math.max(r, ...bs.map((b) => b.y1)),
    };
    return { title, list, ls, ring, r, angle, top, ext, hubs, hls, at };
  });
  const width = Math.max(
    560,
    Math.sqrt(
      isles.reduce(
        (s, i) => s + (i.ext.x1 - i.ext.x0) * (i.ext.y1 - i.ext.y0),
        0
      )
    ) * 1.5
  );
  let [x, y, row] = [0, 0, 0];
  for (const i of isles) {
    const [w, h] = [i.ext.x1 - i.ext.x0, i.ext.y1 - i.ext.y0];
    if (x > 0 && x + w > width) {
      [x, y, row] = [0, y + row + 48, 0];
    }
    const [cx, cy] = [x - i.ext.x0, y - i.ext.y0];
    ground.push({
      kind: "island",
      label: i.title,
      cx,
      cy,
      r: i.r,
      lx: cx,
      ly: cy + i.top,
    });
    i.list.forEach((n, j) => {
      pos.set(n.id, {
        x: cx + Math.cos(i.angle(j)) * i.ring,
        y: cy + Math.sin(i.angle(j)) * i.ring,
      });
      labels.set(n.id, i.ls[j]!);
    });
    i.hubs.forEach(
      (h, j) => (
        pos.set(h.id, { x: cx + i.at[j]!.x, y: cy }),
        labels.set(h.id, i.hls[j]!)
      )
    );
    [x, row] = [x + w + 56, Math.max(row, h)];
  }
  return { pos, labels, ground };
}

/**
 * Radial: the one root that holds the rest in the middle, the roots it can't reach on a ring of their own outside; a lone hub in the
 * middle, several on the first ring; else the bases in the middle, named, and their roots on the first ring. What hangs from each
 * further out, within its share of the circle. Each label points away from the middle, and each ring sits as close in as its labels
 * allow, clear of each other and of all inside it.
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
  // What the first ring keeps clear of: the root in the middle, or the core
  const placed: Box[] = [];
  const [hub, ...rest] = roots;
  if (
    hub &&
    !hub.base &&
    (!rest.length || (hub.state !== "hub" && kids.has(hub.id)))
  ) {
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
    // The hubs name their branches themselves: no core
    if (!roots.every((r) => r.state === "hub")) {
      const bases = [
        ...new Set(roots.map((r) => r.base).filter((b): b is string => !!b)),
      ].join(" · ");
      const name = bases && fit(bases, 180, "label", measure);
      const r = Math.max(26, (name ? measure(name, "label") : 0) / 2 + 12);
      ground.push({
        kind: "ring",
        cx: 0,
        cy: 0,
        r,
        ...(name && { label: name }),
      });
      placed.push({ x0: -r - 4, y0: -r - 4, x1: r + 4, y1: r + 4 });
    }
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

/** A node of the force shape: where it is, how fast it moves, where it's held if it is, the box it keeps clear, and how hard it pushes. */
export interface Body extends Pt {
  vx: number;
  vy: number;
  fx?: number;
  fy?: number;
  box: Box;
  /** A hub pushes harder, so hubs part and each gathers its own PRs: 1 when not said. */
  k?: number;
}
/**
 * The force shape running: its bodies, its links (two bodies, a strength and a length), and its heat, cooling toward `target`; the
 * room boxes keep between them, a few px unless said.
 */
export interface Sim {
  bodies: Body[];
  links: [number, number, number, number][];
  alpha: number;
  target: number;
  gap?: number;
}
const F = {
  length: 110,
  charge: 300,
  center: 0.1,
  friction: 0.4,
  decay: 0.035,
  floor: 0.005,
  gap: 4,
};

/** One tick of the force shape: links pull toward their length, every pair pushes apart and out of each other's boxes, the middle pulls. */
export function step(s: Sim) {
  const { bodies: b, alpha } = s;
  const gap = s.gap ?? F.gap;
  for (const [i, j, k, length] of s.links) {
    const p = b[i]!;
    const q = b[j]!;
    const dx = q.x + q.vx - p.x - p.vx;
    const dy = q.y + q.vy - p.y - p.vy;
    const d = Math.hypot(dx, dy) || 1;
    const f = ((d - length) / d) * alpha * k * 0.5;
    q.vx -= dx * f;
    q.vy -= dy * f;
    p.vx += dx * f;
    p.vy += dy * f;
  }
  // Plain loops and sums: this runs for every pair, every frame
  for (let i = 0; i < b.length; i++) {
    const p = b[i]!;
    for (let j = i + 1; j < b.length; j++) {
      const q = b[j]!;
      let dx = q.x - p.x;
      let dy = q.y - p.y;
      // Two on one spot part along a direction of their own
      if (!dx && !dy) {
        ((dx = ((i * 7 + j * 13) % 11) - 5 || 1),
          (dy = ((i * 11 + j * 3) % 7) - 3 || 1));
      }
      const w =
        (F.charge * alpha * (p.k ?? 1) * (q.k ?? 1)) /
        Math.max(dx * dx + dy * dy, 400);
      p.vx -= dx * w;
      p.vy -= dy * w;
      q.vx += dx * w;
      q.vy += dy * w;
      // Boxes kept a few px apart, so two that rest against each other don't touch
      const ox =
        Math.min(p.x + p.box.x1, q.x + q.box.x1) -
        Math.max(p.x + p.box.x0, q.x + q.box.x0) +
        gap;
      if (ox <= 0) {
        continue;
      }
      const oy =
        Math.min(p.y + p.box.y1, q.y + q.box.y1) -
        Math.max(p.y + p.box.y0, q.y + q.box.y0) +
        gap;
      if (oy <= 0) {
        continue;
      }
      if (ox < oy) {
        const m = ox * 0.25 * (dx < 0 ? -1 : 1);
        p.vx -= m;
        q.vx += m;
      } else {
        const m = oy * 0.25 * (dy < 0 ? -1 : 1);
        p.vy -= m;
        q.vy += m;
      }
    }
  }
  for (const p of b) {
    if (p.fx !== undefined) {
      p.x = p.fx;
      p.y = p.fy!;
      p.vx = p.vy = 0;
      continue;
    }
    p.vx = (p.vx - p.x * F.center * alpha) * (1 - F.friction);
    p.vy = (p.vy - p.y * F.center * alpha) * (1 - F.friction);
    p.x += p.vx;
    p.y += p.vy;
  }
  s.alpha += (s.target - s.alpha) * F.decay;
}

/** Whether any two bodies' boxes meet. */
function tangled(b: Body[]) {
  for (let i = 0; i < b.length; i++) {
    for (let j = i + 1; j < b.length; j++) {
      const [p, q] = [b[i]!, b[j]!];
      if (
        p.x + p.box.x0 < q.x + q.box.x1 &&
        q.x + q.box.x0 < p.x + p.box.x1 &&
        p.y + p.box.y0 < q.y + q.box.y1 &&
        q.y + q.box.y0 < p.y + p.box.y1
      ) {
        return true;
      }
    }
  }
  return false;
}

/** Whether the force shape has cooled, and nothing keeps it warm: it stops. */
export const settled = (s: Sim) => s.alpha < F.floor && s.target < F.floor;

/** The force shape over a graph's nodes where `at` has them, each keeping its label's box clear; a hub's links each pull less. */
export function simulate(
  nodes: GNode[],
  edges: GEdge[],
  at: Map<string, Pt>,
  labels: Map<string, Label>,
  alpha = 0
): Sim {
  const index = new Map(nodes.map((n, i) => [n.id, i]));
  const pairs = new Map<string, [number, number]>();
  const degree = nodes.map(() => 0);
  for (const e of edges) {
    const [a, b] = [index.get(e.from), index.get(e.to)];
    if (
      a === undefined ||
      b === undefined ||
      a === b ||
      pairs.has(`${Math.min(a, b)} ${Math.max(a, b)}`)
    ) {
      continue;
    }
    pairs.set(`${Math.min(a, b)} ${Math.max(a, b)}`, [a, b]);
    degree[a]!++;
    degree[b]!++;
  }
  return {
    bodies: nodes.map((n) => ({
      ...at.get(n.id)!,
      vx: 0,
      vy: 0,
      box: labels.get(n.id)!.box,
      ...(n.state === "hub" && { k: 4 }),
    })),
    // Big markers, stars, keep their links longer, by how far each reaches past a dot
    links: [...pairs.values()].map(([a, b]) => [
      a,
      b,
      1 / Math.min(degree[a]!, degree[b]!),
      F.length + reach(nodes[a]!) + reach(nodes[b]!) - 18,
    ]),
    alpha,
    target: 0,
  };
}

/**
 * Force: from a sunflower, every node its own place, to where the links, the pushing and the pull to the middle settle; a node
 * pinned held at its pin the while, so the rest settle around it.
 */
function force(
  nodes: GNode[],
  edges: GEdge[],
  measure: Measure,
  pins?: ReadonlyMap<string, Pt>
): Laid {
  const labels = new Map(
    nodes.map((n) => [
      n.id,
      label(n, "middle", 0, reach(n) + 15, reach(n) + 28, WIDE.force, measure),
    ])
  );
  const seed = new Map(
    nodes.map((n, i) => [
      n.id,
      pins?.get(n.id) ?? {
        x: 30 * Math.sqrt(i + 0.5) * Math.cos(i * 2.39996),
        y: 30 * Math.sqrt(i + 0.5) * Math.sin(i * 2.39996),
      },
    ])
  );
  const s = simulate(nodes, edges, seed, labels, 1);
  nodes.forEach((n, i) => {
    const q = pins?.get(n.id);
    if (q) {
      Object.assign(s.bodies[i]!, { fx: q.x, fy: q.y });
    }
  });
  while (!settled(s)) {
    step(s);
  }
  // Cooled, a crowd round a busy hub can still hold names over each other: the boxes alone push on, every pull off, asking more room
  // than they keep, so the crowd spreads, until none meet
  Object.assign(s, { alpha: 0, gap: 12 });
  for (let k = 0; k < 600 && tangled(s.bodies); k += 20) {
    for (let i = 0; i < 20; i++) {
      step(s);
    }
  }
  return {
    pos: new Map(
      nodes.map((n, i) => [n.id, { x: s.bodies[i]!.x, y: s.bodies[i]!.y }])
    ),
    labels,
    ground: [],
  };
}

/**
 * Where a shape puts a graph's nodes and their labels, what it draws under them, and the box they fill. A node pinned, dropped
 * there by hand, stays at its pin; metro's lines are drawn through where their stations end up.
 */
export function plan(
  shape: Shape,
  nodes: GNode[],
  edges: GEdge[],
  measure: Measure = guess,
  pins?: ReadonlyMap<string, Pt>
): Plan {
  const { pos, labels, ground } =
    shape === "force"
      ? force(nodes, edges, measure, pins)
      : { metro, lanes, islands, radial }[shape](nodes, measure);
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
      const x0 = g.kind === "island" ? g.lx - w / 2 : g.lx;
      boxes.push({ x0, y0: g.ly! - 12, x1: x0 + w, y1: g.ly! + 4 });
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
  return { pos, labels, ground, box, card: CARD };
}
