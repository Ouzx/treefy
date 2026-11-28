/** A node of an atlas, a doc or a PR, as a shape places it. */
export interface GNode {
  id: string
  label: string
  /** A second line: a doc's path, a PR's author and branch. */
  sub?: string
  /** How its marker draws: a PR's state, a doc's part in a change. */
  state: string
  /** What it hangs from: a doc's parent in the root tree, the PR it's stacked on. */
  parent?: string
  /** The branch it merges into: a trunk, in metro and radial. */
  base?: string
  /** When it began, in ms; nodes with none keep their order. */
  time?: number
  /** When it merged or closed, in ms. */
  end?: number
  /** The row it rides in, in lanes. */
  lane: string
  /** The island it sits on, in islands. */
  group: string
  /** A doc drawn as a star, in radial and force: its disc's radius, and a dot for each node of its tree, with that node's part in a change. */
  r?: number
  dots?: (string | undefined)[]
}

/** A line between two nodes: what hangs from what, a stack, a mention, a link you drew, a cross-link. */
export interface GEdge {
  from: string
  to: string
  kind: 'tree' | 'stack' | 'mention' | 'link' | 'cross'
  /** On the way to a change. */
  lit?: boolean
}

export type Shape = 'radial' | 'metro' | 'lanes' | 'islands' | 'force'
export const SHAPES: { value: Shape; label: string }[] = [
  { value: 'radial', label: 'Radial' },
  { value: 'metro', label: 'Metro' },
  { value: 'lanes', label: 'Lanes' },
  { value: 'islands', label: 'Islands' },
  { value: 'force', label: 'Force' },
]

/** Something a shape draws under its nodes: a trunk or a line in metro, a lane, an island, a ring. */
export interface Ground {
  kind: 'trunk' | 'line' | 'join' | 'lane' | 'island' | 'ring'
  d?: string
  label?: string
  lx?: number
  ly?: number
  cx?: number
  cy?: number
  r?: number
  x?: number
  y?: number
  w?: number
  h?: number
  /** The state of the PR a line or join belongs to. */
  state?: string
  /** The station a join leads to, or a line starts at. */
  at?: string
}

type Pt = { x: number; y: number }
export interface Box {
  x0: number
  y0: number
  x1: number
  y1: number
}

/** Where a node's name and second line draw from its place, by `anchor`, cut to fit; and the box they and its marker fill around it. */
export interface Label {
  name: string
  sub: string
  anchor: 'start' | 'middle' | 'end'
  x: number
  /** The name's baseline, and the second line's. */
  y: number
  sy: number
  box: Box
}

export interface Plan {
  /** Each node's place: a marker's center, or a card's in lanes. */
  pos: Map<string, Pt>
  labels: Map<string, Label>
  ground: Ground[]
  box: Box
  /** A card's size, in lanes. */
  card: { w: number; h: number }
}

/** Which text a width is of: a node's name, its second line (mono), or a ground's label (small capitals). */
export type Font = 'name' | 'sub' | 'label'
/** How wide a text draws, in px. */
export type Measure = (text: string, font: Font) => number
/** A width guessed from the characters alone, where nothing can measure one: the tests. */
export const guess: Measure = (t, font) => t.length * (font === 'sub' ? 6.3 : font === 'label' ? 7.8 : 6.6)

/** A text cut to a width, an ellipsis at its end; whole when it fits. */
export function fit(text: string, w: number, font: Font, measure: Measure) {
  if (measure(text, font) <= w) return text
  let [lo, hi] = [0, text.length - 1]
  while (lo < hi) {
    const m = (lo + hi + 1) >> 1
    if (measure(`${text.slice(0, m).trimEnd()}…`, font) <= w) lo = m
    else hi = m - 1
  }
  return `${text.slice(0, lo).trimEnd()}…`
}

const CARD = { w: 236, h: 64 }
/** How wide a label may grow in each shape before it's cut. */
const WIDE = { radial: 180, metro: 220, islands: 160, force: 150 }
/** Whether two boxes come closer than a few px. */
const meets = (a: Box, b: Box, gap = 6) => a.x0 < b.x1 + gap && b.x0 < a.x1 + gap && a.y0 < b.y1 + gap && b.y0 < a.y1 + gap
const shift = (b: Box, x: number, y: number): Box => ({ x0: b.x0 + x, y0: b.y0 + y, x1: b.x1 + x, y1: b.y1 + y })
/** Whether boxes keep clear of each other and of the ones already placed. */
const clear = (boxes: Box[], placed: Box[]) => boxes.every((b, i) => !placed.some((o) => meets(b, o)) && !boxes.some((o, j) => j > i && meets(b, o)))
/** How far a node's marker reaches from its place: a star with its ring of dots, else a dot. */
const reach = (n: GNode) => (n.r ? n.r + 16 : 9)

/** A node's label: its name from (x, y) and its second line from (x, sy), by `anchor`, each cut to `w`; its box holds the marker too. */
function label(n: GNode, anchor: Label['anchor'], x: number, y: number, sy: number, w: number, measure: Measure): Label {
  const name = fit(n.label, w, 'name', measure)
  const sub = n.sub ? fit(n.sub, w, 'sub', measure) : ''
  // The text, and the halo it's drawn with
  const wide = Math.max(measure(name, 'name'), sub ? measure(sub, 'sub') : 0) + 3
  const x0 = anchor === 'start' ? x - 1.5 : anchor === 'end' ? x - wide + 1.5 : x - wide / 2
  const e = reach(n)
  return { name, sub, anchor, x, y, sy, box: { x0: Math.min(x0, -e), y0: Math.min(y - 11, sub ? sy - 10 : y, -e), x1: Math.max(x0 + wide, e), y1: Math.max(y + 4, sub ? sy + 4 : y, e) } }
}

/** A label away from a middle: beside the marker on the left and right, above or below it near the top and bottom. */
function outward(n: GNode, angle: number, w: number, measure: Measure) {
  const [c, s, e] = [Math.cos(angle), Math.sin(angle), reach(n)]
  if (Math.abs(c) < 0.34) return s < 0 ? label(n, 'middle', 0, n.sub ? -e - 19 : -e - 7, -e - 6, w, measure) : label(n, 'middle', 0, e + 15, e + 28, w, measure)
  return label(n, c < 0 ? 'end' : 'start', c < 0 ? -e - 6 : e + 6, n.sub ? -2 : 4, 11, w, measure)
}

const curve = (p: Pt, q: Pt) => {
  const mx = (p.x + q.x) / 2
  return `M ${p.x} ${p.y} C ${mx} ${p.y}, ${mx} ${q.y}, ${q.x} ${q.y}`
}

/** What hangs from each node, the nodes that hang from none, and an order: by time when every node has one, else as given. */
function shapeOf(nodes: GNode[]) {
  const ids = new Set(nodes.map((n) => n.id))
  const kids = new Map<string, GNode[]>()
  for (const n of nodes) if (n.parent && ids.has(n.parent)) kids.set(n.parent, [...(kids.get(n.parent) ?? []), n])
  const timed = nodes.length > 0 && nodes.every((n) => n.time !== undefined)
  const order = new Map(nodes.map((n, i) => [n.id, i]))
  const before = (a: GNode, b: GNode) => (timed ? a.time! - b.time! : order.get(a.id)! - order.get(b.id)!)
  for (const list of kids.values()) list.sort(before)
  return { kids, roots: nodes.filter((n) => !n.parent || !ids.has(n.parent)).sort(before), timed, order, before }
}

type Laid = Pick<Plan, 'pos' | 'labels' | 'ground'>

/**
 * Metro: each base a trunk; each node on it starts a line of its own, in time from left to right, the latest nearest the trunk, so a
 * line coming down from it passes the later stations before they start. What hangs from a node goes on along its line, the first of
 * it, and branches off below, the rest, again the latest nearest; a branch leaves where no label sits on the line. A merged PR's line
 * rejoins its trunk past the labels in its way, a closed one stops dead, an open one runs on to now. Without bases (docs), the roots
 * start the lines.
 */
function metro(nodes: GNode[], measure: Measure): Laid {
  const { kids, roots, timed, order } = shapeOf(nodes)
  const t0 = timed ? Math.min(...nodes.map((n) => n.time!)) : 0
  const t1 = timed ? Math.max(...nodes.flatMap((n) => [n.time!, n.end ?? n.time!])) : nodes.length
  const width = Math.max(640, nodes.length * 130)
  const X = (n: GNode) => (timed ? ((n.time! - t0) / Math.max(1, t1 - t0)) * width : order.get(n.id)! * 150)
  const LH = 58
  // A station's name sits above its line and its second line below, so the line runs between them
  const labels = new Map(nodes.map((n) => [n.id, label(n, 'start', -6, -13, 23, WIDE.metro, measure)]))
  const pos = new Map<string, Pt>()
  const ground: Ground[] = []
  const onLine = new Map<number, string[]>()
  // How far each line runs: on to where the last branch leaves it
  const runs = new Map<number, number>()
  const boxOf = (id: string) => shift(labels.get(id)!.box, pos.get(id)!.x, pos.get(id)!.y)
  // The first place at or after x on a line where a branch can leave it, down through no station's label: it keeps to the line's
  // band for its first 50 px
  const clearOn = (line: number, x: number) => {
    for (let moved = true; moved; ) {
      moved = false
      for (const b of (onLine.get(line) ?? []).map(boxOf)) if (x + 50 > b.x0 && x - 6 < b.x1) [x, moved] = [b.x1 + 6, true]
    }
    return x
  }
  let next = 0
  const place = (n: GNode, line: number, from?: Pt & { line?: number }) => {
    let x = Math.max(X(n), ...(onLine.get(line) ?? []).map((id) => boxOf(id).x1 + 24))
    const y = line * LH
    let start: Pt | undefined
    const up = from?.line
    if (from && up === undefined) start = { x: x - 70, y: from.y }
    else if (from && up !== undefined) {
      // A branch leaves its parent's line past the parent's label, and any other on its way
      start = { x: clearOn(up, Math.max(from.x, x - 90)), y: from.y }
      x = Math.max(x, start.x + 90)
      runs.set(up, Math.max(runs.get(up) ?? -Infinity, start.x))
    }
    pos.set(n.id, { x, y })
    onLine.set(line, [...(onLine.get(line) ?? []), n.id])
    if (start) ground.push({ kind: 'join', d: curve(start, { x, y }), state: n.state, at: n.id })
    const [first, ...rest] = kids.get(n.id) ?? []
    if (first) place(first, line)
    for (const c of rest.reverse()) place(c, next++, { x, y, line })
  }
  const bases = [...new Set(roots.map((r) => r.base).filter((b): b is string => !!b))]
  const trunks = new Map<string, number>()
  for (const b of bases) {
    const ty = next++ * LH
    trunks.set(b, ty)
    for (const r of roots.filter((x) => x.base === b).reverse()) place(r, next++, { x: X(r) - 70, y: ty })
  }
  for (const r of roots.filter((x) => !x.base)) place(r, next++)

  // Each line from its first station on: on to now while open, back into the trunk once merged, stopped once closed
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const xs = [...pos.values()].map((p) => p.x)
  const xmin = Math.min(...xs, 0)
  const xmax = Math.max(0, ...[...pos.keys()].map((id) => boxOf(id).x1))
  let far = xmax + 60
  for (const [line, ids] of onLine) {
    const on = ids.map((id) => byId.get(id)!).sort((a, b) => pos.get(a.id)!.x - pos.get(b.id)!.x)
    const first = pos.get(on[0]!.id)!
    const end = on[on.length - 1]!
    const to = Math.max(pos.get(end.id)!.x, runs.get(line) ?? -Infinity)
    const trunk = end.base !== undefined && !end.parent ? trunks.get(end.base) : undefined
    let d = `M ${first.x} ${first.y} H ${to}`
    if (end.state === 'merged' && trunk !== undefined) {
      // It rises past its own label, and past the labels on the lines between it and its trunk
      let rx = Math.max(to + 30, boxOf(end.id).x1 + 8)
      for (let moved = true; moved; ) {
        moved = false
        for (const [other, list] of onLine)
          if (other * LH > trunk && other * LH < first.y) for (const b of list.map(boxOf)) if (rx + 76 > b.x0 && rx - 6 < b.x1) [rx, moved] = [b.x1 + 8, true]
      }
      d += ` H ${rx} ${curve({ x: rx, y: first.y }, { x: rx + 70, y: trunk }).replace(/^M [^C]+/, '')}`
      far = Math.max(far, rx + 100)
    } else if (end.state === 'closed') d += ` h 26 m 0 -7 v 14`
    else if (timed) d += ` H ${xmax + 60}`
    ground.push({ kind: 'line', d, state: end.state, at: on[0]!.id })
  }
  for (const [name, ty] of trunks) {
    const x0 = xmin - 110
    ground.push({ kind: 'trunk', label: fit(name, 220, 'label', measure), d: `M ${x0} ${ty} H ${far + 30}`, lx: x0, ly: ty - 10, x: x0, y: ty, w: far + 140 - xmin, h: 0 })
  }
  return { pos, labels, ground }
}

/** Lanes: a row of cards for each lane, in time or in order, one card after another; a card's name and second line cut to it. */
function lanes(nodes: GNode[], measure: Measure): Laid {
  const { before } = shapeOf(nodes)
  const { w, h } = CARD
  const pos = new Map<string, Pt>()
  const labels = new Map<string, Label>()
  const ground: Ground[] = []
  const LH = h + 48
  const LABEL = 132
  ;[...Map.groupBy(nodes, (n) => n.lane)].forEach(([name, list], i) => {
    const y = i * LH
    list.sort(before).forEach((n, j) => {
      pos.set(n.id, { x: LABEL + j * (w + 28) + w / 2, y })
      // After its marker, both lines within the card
      labels.set(n.id, { ...label(n, 'start', -w / 2 + 30, -h / 2 + 25, -h / 2 + 45, w - 42, measure), box: { x0: -w / 2, y0: -h / 2, x1: w / 2, y1: h / 2 } })
    })
    ground.push({ kind: 'lane', label: fit(name, LABEL - 30, 'label', measure), x: -16, y: y - h / 2 - 14, w: LABEL + list.length * (w + 28) + 4, h: h + 28, lx: 0, ly: y + 4 })
  })
  return { pos, labels, ground }
}

/**
 * Islands: each group an island, its nodes around its middle, each label away from it, as close in as the labels allow; its name
 * above them all. The islands in rows, each as wide as what it holds.
 */
function islands(nodes: GNode[], measure: Measure): Laid {
  const { before } = shapeOf(nodes)
  const pos = new Map<string, Pt>()
  const labels = new Map<string, Label>()
  const ground: Ground[] = []
  const isles = [...Map.groupBy(nodes, (n) => n.group)].map(([name, list]) => {
    list.sort(before)
    const angle = (j: number) => (list.length === 1 ? Math.PI / 2 : (j / list.length) * 2 * Math.PI - Math.PI / 2)
    const ls = list.map((n, j) => outward(n, angle(j), WIDE.islands, measure))
    const boxes = (r: number) => list.map((_, j) => shift(ls[j]!.box, Math.cos(angle(j)) * r, Math.sin(angle(j)) * r))
    let ring = list.length === 1 ? 0 : 36
    for (let k = 0; ring && k < 500 && !clear(boxes(ring), []); k++) ring += 6
    const r = ring + 28
    const bs = boxes(ring)
    const title = fit(name, 240, 'label', measure)
    const top = Math.min(-r, ...bs.map((b) => b.y0)) - 10
    const half = measure(title, 'label') / 2
    const ext = { x0: Math.min(-r, -half, ...bs.map((b) => b.x0)), y0: top - 12, x1: Math.max(r, half, ...bs.map((b) => b.x1)), y1: Math.max(r, ...bs.map((b) => b.y1)) }
    return { title, list, ls, ring, r, angle, top, ext }
  })
  const width = Math.max(560, Math.sqrt(isles.reduce((s, i) => s + (i.ext.x1 - i.ext.x0) * (i.ext.y1 - i.ext.y0), 0)) * 1.5)
  let [x, y, row] = [0, 0, 0]
  for (const i of isles) {
    const [w, h] = [i.ext.x1 - i.ext.x0, i.ext.y1 - i.ext.y0]
    if (x > 0 && x + w > width) [x, y, row] = [0, y + row + 48, 0]
    const [cx, cy] = [x - i.ext.x0, y - i.ext.y0]
    ground.push({ kind: 'island', label: i.title, cx, cy, r: i.r, lx: cx, ly: cy + i.top })
    i.list.forEach((n, j) => {
      pos.set(n.id, { x: cx + Math.cos(i.angle(j)) * i.ring, y: cy + Math.sin(i.angle(j)) * i.ring })
      labels.set(n.id, i.ls[j]!)
    })
    ;[x, row] = [x + w + 56, Math.max(row, h)]
  }
  return { pos, labels, ground }
}

/**
 * Radial: the one root that holds the rest in the middle, the roots it can't reach on a ring of their own outside; else the bases in
 * the middle, named, and their roots on the first ring. What hangs from each further out, within its share of the circle. Each label
 * points away from the middle, and each ring sits as close in as its labels allow, clear of each other and of all inside it.
 */
function radial(nodes: GNode[], measure: Measure): Laid {
  const { kids, roots } = shapeOf(nodes)
  const pos = new Map<string, Pt>()
  const labels = new Map<string, Label>()
  const ground: Ground[] = []
  const leaves = new Map<string, number>()
  const count = (n: GNode): number => leaves.get(n.id) ?? leaves.set(n.id, (kids.get(n.id) ?? []).reduce((s, c) => s + count(c), 0) || 1).get(n.id)!
  const rings: { n: GNode; a: number }[][] = []
  const spread = (list: GNode[], depth: number, from: number, span: number) => {
    const total = list.reduce((s, n) => s + count(n), 0)
    for (const n of list) {
      const s = (span * count(n)) / total
      ;(rings[depth] ??= []).push({ n, a: from + s / 2 - Math.PI / 2 })
      spread(kids.get(n.id) ?? [], depth + 1, from, s)
      from += s
    }
  }
  // What the first ring keeps clear of: the root in the middle, or the core
  const placed: Box[] = []
  const [hub, ...rest] = roots
  if (hub && !hub.base && (kids.has(hub.id) || !rest.length)) {
    const l = label(hub, 'middle', 0, reach(hub) + 15, reach(hub) + 28, WIDE.radial, measure)
    pos.set(hub.id, { x: 0, y: 0 })
    labels.set(hub.id, l)
    placed.push(l.box)
    spread(kids.get(hub.id) ?? [], 1, 0, 2 * Math.PI)
    if (rest.length) spread(rest, rings.length || 1, 0, 2 * Math.PI)
  } else {
    const bases = [...new Set(roots.map((r) => r.base).filter((b): b is string => !!b))].join(' · ')
    const name = bases && fit(bases, 180, 'label', measure)
    const r = Math.max(26, (name ? measure(name, 'label') : 0) / 2 + 12)
    ground.push({ kind: 'ring', cx: 0, cy: 0, r, ...(name && { label: name }) })
    placed.push({ x0: -r - 4, y0: -r - 4, x1: r + 4, y1: r + 4 })
    spread(roots, 1, 0, 2 * Math.PI)
  }
  let R = 0
  rings.forEach((ring, d) => {
    const ls = ring.map(({ n, a }) => outward(n, a, WIDE.radial, measure))
    const boxes = (R: number) => ring.map(({ a }, i) => shift(ls[i]!.box, Math.cos(a) * R, Math.sin(a) * R))
    R = Math.max(R + 2 * Math.max(...ring.map(({ n }) => reach(n))) + 60, d === 1 ? 110 : 0)
    for (let k = 0; k < 500 && !clear(boxes(R), placed); k++) R += 6
    ring.forEach(({ n, a }, i) => (pos.set(n.id, { x: Math.cos(a) * R, y: Math.sin(a) * R }), labels.set(n.id, ls[i]!)))
    placed.push(...boxes(R))
    ground.push({ kind: 'ring', cx: 0, cy: 0, r: R })
  })
  return { pos, labels, ground }
}

/** A node of the force shape: where it is, how fast it moves, where it's held if it is, and the box it keeps clear. */
export interface Body extends Pt {
  vx: number
  vy: number
  fx?: number
  fy?: number
  box: Box
}
/** The force shape running: its bodies, its links (two bodies, a strength and a length), and its heat, cooling toward `target`. */
export interface Sim {
  bodies: Body[]
  links: [number, number, number, number][]
  alpha: number
  target: number
}
const F = { length: 110, charge: 300, center: 0.1, friction: 0.4, decay: 0.035, floor: 0.005, gap: 4 }

/** One tick of the force shape: links pull toward their length, every pair pushes apart and out of each other's boxes, the middle pulls. */
export function step(s: Sim) {
  const { bodies: b, alpha } = s
  for (const [i, j, k, length] of s.links) {
    const p = b[i]!
    const q = b[j]!
    const dx = q.x + q.vx - p.x - p.vx
    const dy = q.y + q.vy - p.y - p.vy
    const d = Math.hypot(dx, dy) || 1
    const f = ((d - length) / d) * alpha * k * 0.5
    q.vx -= dx * f
    q.vy -= dy * f
    p.vx += dx * f
    p.vy += dy * f
  }
  // Plain loops and sums: this runs for every pair, every frame
  for (let i = 0; i < b.length; i++) {
    const p = b[i]!
    for (let j = i + 1; j < b.length; j++) {
      const q = b[j]!
      let dx = q.x - p.x
      let dy = q.y - p.y
      // Two on one spot part along a direction of their own
      if (!dx && !dy) (dx = ((i * 7 + j * 13) % 11) - 5 || 1), (dy = ((i * 11 + j * 3) % 7) - 3 || 1)
      const w = (F.charge * alpha) / Math.max(dx * dx + dy * dy, 400)
      p.vx -= dx * w
      p.vy -= dy * w
      q.vx += dx * w
      q.vy += dy * w
      // Boxes kept a few px apart, so two that rest against each other don't touch
      const ox = Math.min(p.x + p.box.x1, q.x + q.box.x1) - Math.max(p.x + p.box.x0, q.x + q.box.x0) + F.gap
      if (ox <= 0) continue
      const oy = Math.min(p.y + p.box.y1, q.y + q.box.y1) - Math.max(p.y + p.box.y0, q.y + q.box.y0) + F.gap
      if (oy <= 0) continue
      if (ox < oy) {
        const m = ox * 0.25 * (dx < 0 ? -1 : 1)
        p.vx -= m
        q.vx += m
      } else {
        const m = oy * 0.25 * (dy < 0 ? -1 : 1)
        p.vy -= m
        q.vy += m
      }
    }
  }
  for (const p of b) {
    if (p.fx !== undefined) {
      p.x = p.fx
      p.y = p.fy!
      p.vx = p.vy = 0
      continue
    }
    p.vx = (p.vx - p.x * F.center * alpha) * (1 - F.friction)
    p.vy = (p.vy - p.y * F.center * alpha) * (1 - F.friction)
    p.x += p.vx
    p.y += p.vy
  }
  s.alpha += (s.target - s.alpha) * F.decay
}

/** Whether the force shape has cooled, and nothing keeps it warm: it stops. */
export const settled = (s: Sim) => s.alpha < F.floor && s.target < F.floor

/** The force shape over a graph's nodes where `at` has them, each keeping its label's box clear; a hub's links each pull less. */
export function simulate(nodes: GNode[], edges: GEdge[], at: Map<string, Pt>, labels: Map<string, Label>, alpha = 0): Sim {
  const index = new Map(nodes.map((n, i) => [n.id, i]))
  const pairs = new Map<string, [number, number]>()
  const degree = nodes.map(() => 0)
  for (const e of edges) {
    const [a, b] = [index.get(e.from), index.get(e.to)]
    if (a === undefined || b === undefined || a === b || pairs.has(`${Math.min(a, b)} ${Math.max(a, b)}`)) continue
    pairs.set(`${Math.min(a, b)} ${Math.max(a, b)}`, [a, b])
    degree[a]!++
    degree[b]!++
  }
  return {
    bodies: nodes.map((n) => ({ ...at.get(n.id)!, vx: 0, vy: 0, box: labels.get(n.id)!.box })),
    // Big markers, stars, keep their links longer, by how far each reaches past a dot
    links: [...pairs.values()].map(([a, b]) => [a, b, 1 / Math.min(degree[a]!, degree[b]!), F.length + reach(nodes[a]!) + reach(nodes[b]!) - 18]),
    alpha,
    target: 0,
  }
}

/** Force: from a sunflower, every node its own place, to where the links, the pushing and the pull to the middle settle. */
function force(nodes: GNode[], edges: GEdge[], measure: Measure): Laid {
  const labels = new Map(nodes.map((n) => [n.id, label(n, 'middle', 0, reach(n) + 15, reach(n) + 28, WIDE.force, measure)]))
  const seed = new Map(nodes.map((n, i) => [n.id, { x: 30 * Math.sqrt(i + 0.5) * Math.cos(i * 2.39996), y: 30 * Math.sqrt(i + 0.5) * Math.sin(i * 2.39996) }]))
  const s = simulate(nodes, edges, seed, labels, 1)
  while (!settled(s)) step(s)
  return { pos: new Map(nodes.map((n, i) => [n.id, { x: s.bodies[i]!.x, y: s.bodies[i]!.y }])), labels, ground: [] }
}

/** Where a shape puts a graph's nodes and their labels, what it draws under them, and the box they fill. */
export function plan(shape: Shape, nodes: GNode[], edges: GEdge[], measure: Measure = guess): Plan {
  const { pos, labels, ground } = shape === 'force' ? force(nodes, edges, measure) : { metro, lanes, islands, radial }[shape](nodes, measure)
  const boxes = [...pos].map(([id, q]) => shift(labels.get(id)!.box, q.x, q.y))
  for (const g of ground) {
    if (g.cx !== undefined) boxes.push({ x0: g.cx - g.r!, y0: g.cy! - g.r!, x1: g.cx + g.r!, y1: g.cy! + g.r! })
    if (g.x !== undefined) boxes.push({ x0: g.x, y0: g.y!, x1: g.x + g.w!, y1: g.y! + g.h! })
    if (g.lx !== undefined && g.label) {
      const w = measure(g.label, 'label')
      const x0 = g.kind === 'island' ? g.lx - w / 2 : g.lx
      boxes.push({ x0, y0: g.ly! - 12, x1: x0 + w, y1: g.ly! + 4 })
    }
  }
  const box = boxes.length
    ? { x0: Math.min(...boxes.map((b) => b.x0)) - 40, y0: Math.min(...boxes.map((b) => b.y0)) - 40, x1: Math.max(...boxes.map((b) => b.x1)) + 40, y1: Math.max(...boxes.map((b) => b.y1)) + 40 }
    : { x0: -200, y0: -200, x1: 200, y1: 200 }
  return { pos, labels, ground, box, card: CARD }
}
