/** A node of an atlas, a doc or a PR, as a shape places it. */
export interface GNode {
  id: string
  label: string
  /** A second line: a doc's path, a PR's number and author. */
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
}

/** A line between two nodes: what hangs from what, a stack, a mention, a link you drew, a cross-link. */
export interface GEdge {
  from: string
  to: string
  kind: 'tree' | 'stack' | 'mention' | 'link' | 'cross'
}

export type Shape = 'radial' | 'metro' | 'lanes' | 'islands'
export const SHAPES: { value: Shape; label: string }[] = [
  { value: 'radial', label: 'Radial' },
  { value: 'metro', label: 'Metro' },
  { value: 'lanes', label: 'Lanes' },
  { value: 'islands', label: 'Islands' },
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
}

export interface Plan {
  /** Each node's place: a marker's center, or a card's left middle in lanes. */
  pos: Map<string, { x: number; y: number }>
  ground: Ground[]
  box: { x0: number; y0: number; x1: number; y1: number }
  /** A card's size, in lanes. */
  card: { w: number; h: number }
}

const CARD = { w: 236, h: 64 }
const curve = (p: { x: number; y: number }, q: { x: number; y: number }) => {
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

/**
 * Metro: each base a trunk; each node on it starts a line of its own, in time from left to right; what hangs from a node goes on
 * along its line, the first of it, and branches off below, the rest. A merged PR's line rejoins its trunk, a closed one stops dead,
 * an open one runs on to now. Without bases (docs), the roots start the lines.
 */
function metro(nodes: GNode[]): Omit<Plan, 'box' | 'card'> {
  const { kids, roots, timed, order } = shapeOf(nodes)
  const t0 = timed ? Math.min(...nodes.map((n) => n.time!)) : 0
  const t1 = timed ? Math.max(...nodes.flatMap((n) => [n.time!, n.end ?? n.time!])) : nodes.length
  const width = Math.max(640, nodes.length * 130)
  const X = (n: GNode) => (timed ? ((n.time! - t0) / Math.max(1, t1 - t0)) * width : order.get(n.id)! * 150)
  const LH = 58
  const pos = new Map<string, { x: number; y: number }>()
  const ground: Ground[] = []
  const last = new Map<number, number>()
  const lineOf = new Map<string, number>()
  // How far each line runs: on to where the last branch leaves it
  const reach = new Map<number, number>()
  let next = 0
  const place = (n: GNode, lane: number, from?: { x: number; y: number; lane?: number }) => {
    // Stations on one line keep a name's width apart
    const x = Math.max(X(n), (last.get(lane) ?? -Infinity) + 240, from ? from.x + 80 : -Infinity)
    const y = lane * LH
    last.set(lane, x)
    pos.set(n.id, { x, y })
    lineOf.set(n.id, lane)
    if (from) {
      // A branch leaves its parent's line just before it, not at the parent's station
      const start = from.lane === undefined ? from : { x: Math.max(from.x, x - 90), y: from.y }
      if (from.lane !== undefined) reach.set(from.lane, Math.max(reach.get(from.lane) ?? -Infinity, start.x))
      ground.push({ kind: 'join', d: curve(start, { x, y }), state: n.state })
    }
    ;(kids.get(n.id) ?? []).forEach((c, i) => (i ? place(c, next++, { x, y, lane }) : place(c, lane)))
  }
  const bases = [...new Set(roots.map((r) => r.base).filter((b): b is string => !!b))]
  const trunks = new Map<string, number>()
  if (bases.length)
    for (const b of bases) {
      const ty = next++ * LH
      trunks.set(b, ty)
      for (const r of roots.filter((x) => x.base === b)) place(r, next++, { x: X(r) - 70, y: ty })
    }
  for (const r of roots.filter((x) => !x.base)) place(r, next++)

  // Each line from its first station on: on to now while open, back into the trunk once merged, stopped once closed
  const xs = [...pos.values()].map((p) => p.x)
  const [xmin, xmax] = [Math.min(...xs, 0), Math.max(...xs, 0)]
  for (const lane of new Set(lineOf.values())) {
    const on = nodes.filter((n) => lineOf.get(n.id) === lane).sort((a, b) => pos.get(a.id)!.x - pos.get(b.id)!.x)
    const first = pos.get(on[0]!.id)!
    const end = on[on.length - 1]!
    const p = { x: Math.max(pos.get(end.id)!.x, reach.get(lane) ?? -Infinity), y: pos.get(end.id)!.y }
    const trunk = end.base !== undefined && !end.parent ? trunks.get(end.base) : undefined
    let d = `M ${first.x} ${first.y} H ${p.x}`
    if (end.state === 'merged' && trunk !== undefined) d += ` ${curve({ x: p.x + 30, y: p.y }, { x: p.x + 100, y: trunk }).replace(/^M [^C]+/, `H ${p.x + 30} `)}`
    else if (end.state === 'closed') d += ` h 26 m 0 -7 v 14`
    else if (timed) d += ` H ${xmax + 60}`
    ground.push({ kind: 'line', d, state: end.state })
  }
  for (const [label, ty] of trunks) ground.push({ kind: 'trunk', label, d: `M ${xmin - 110} ${ty} H ${xmax + 90}`, lx: xmin - 110, ly: ty - 10 })
  return { pos, ground }
}

/** Lanes: a row of cards for each lane, in time or in order, one card after another. */
function lanes(nodes: GNode[]): Omit<Plan, 'box' | 'card'> {
  const { before } = shapeOf(nodes)
  const pos = new Map<string, { x: number; y: number }>()
  const ground: Ground[] = []
  const LH = CARD.h + 48
  const LABEL = 132
  ;[...Map.groupBy(nodes, (n) => n.lane)].forEach(([label, list], i) => {
    const y = i * LH
    list.sort(before).forEach((n, j) => pos.set(n.id, { x: LABEL + j * (CARD.w + 28), y }))
    ground.push({ kind: 'lane', label, x: -16, y: y - CARD.h / 2 - 14, w: LABEL + list.length * (CARD.w + 28) + 4, h: CARD.h + 28, lx: 0, ly: y + 4 })
  })
  return { pos, ground }
}

/** Islands: each group an island, its size by how many it holds, its nodes around its middle; the islands in a grid. */
function islands(nodes: GNode[]): Omit<Plan, 'box' | 'card'> {
  const { before } = shapeOf(nodes)
  const pos = new Map<string, { x: number; y: number }>()
  const ground: Ground[] = []
  const groups = [...Map.groupBy(nodes, (n) => n.group)]
  const radius = (k: number) => 54 + 34 * Math.sqrt(k)
  const cell = 2 * Math.max(...groups.map(([, l]) => radius(l.length)), 0) + 110
  const cols = Math.ceil(Math.sqrt(groups.length))
  groups.forEach(([label, list], i) => {
    const [cx, cy, r] = [(i % cols) * cell, Math.floor(i / cols) * cell, radius(list.length)]
    ground.push({ kind: 'island', label, cx, cy, r })
    list.sort(before).forEach((n, j) => {
      const a = (j / list.length) * 2 * Math.PI - Math.PI / 2
      pos.set(n.id, list.length === 1 ? { x: cx, y: cy } : { x: cx + Math.cos(a) * (r - 30), y: cy + Math.sin(a) * (r - 30) })
    })
  })
  return { pos, ground }
}

/** Radial: one root in the middle, else the bases there and their roots on the first ring; what hangs from each further out, within its share of the circle. */
function radial(nodes: GNode[]): Omit<Plan, 'box' | 'card'> {
  const { kids, roots } = shapeOf(nodes)
  const pos = new Map<string, { x: number; y: number }>()
  const ground: Ground[] = []
  const R = 150
  const leaves = new Map<string, number>()
  const count = (n: GNode): number => leaves.get(n.id) ?? leaves.set(n.id, (kids.get(n.id) ?? []).reduce((s, c) => s + count(c), 0) || 1).get(n.id)!
  const place = (n: GNode, depth: number, from: number, span: number) => {
    const a = from + span / 2 - Math.PI / 2
    pos.set(n.id, { x: Math.cos(a) * depth * R, y: Math.sin(a) * depth * R })
    let at = from
    for (const c of kids.get(n.id) ?? []) {
      const s = (span * count(c)) / count(n)
      place(c, depth + 1, at, s)
      at += s
    }
  }
  if (roots.length === 1 && !roots[0]!.base) place(roots[0]!, 0, 0, 2 * Math.PI)
  else {
    const total = roots.reduce((s, r) => s + count(r), 0)
    let at = 0
    for (const r of roots) {
      const s = (2 * Math.PI * count(r)) / total
      place(r, 1, at, s)
      at += s
    }
    ground.push({ kind: 'ring', cx: 0, cy: 0, r: 26, label: [...new Set(roots.map((r) => r.base).filter(Boolean))].join(' · ') || undefined })
  }
  const depths = new Set([...pos.values()].map((p) => Math.round(Math.hypot(p.x, p.y) / R)).filter((d) => d > 0))
  for (const d of depths) ground.push({ kind: 'ring', cx: 0, cy: 0, r: d * R })
  return { pos, ground }
}

/** Where a shape puts a graph's nodes, what it draws under them, and the box they fill. */
export function plan(shape: Shape, nodes: GNode[], _edges: GEdge[]): Plan {
  const { pos, ground } = { metro, lanes, islands, radial }[shape](nodes)
  const pts = [...pos.values()]
  const xs = [...pts.map((p) => p.x), ...ground.flatMap((g) => (g.cx !== undefined ? [g.cx - g.r!, g.cx + g.r!] : g.x !== undefined ? [g.x, g.x + g.w!] : g.lx !== undefined ? [g.lx] : []))]
  const ys = [...pts.map((p) => p.y), ...ground.flatMap((g) => (g.cy !== undefined ? [g.cy - g.r!, g.cy + g.r!] : g.y !== undefined ? [g.y, g.y + g.h!] : g.ly !== undefined ? [g.ly] : []))]
  const wide = shape === 'lanes' ? CARD.w : 220
  return { pos, ground, card: CARD, box: { x0: Math.min(...xs, 0) - 60, y0: Math.min(...ys, 0) - 60, x1: Math.max(...xs, 0) + wide + 40, y1: Math.max(...ys, 0) + 80 } }
}
