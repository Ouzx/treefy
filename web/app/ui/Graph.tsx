import type { GEdge, GNode, Plan, Shape } from '../lib/graph'
import type { PrGraph, PrLink } from '../types'
import type { OutlineRow } from './outline'

/**
 * The tree docs as a graph: each hangs from its parent in the root tree, cross-links between them; lanes and islands by the area of
 * the root tree each is in, the root's child it hangs under.
 */
export function docsGraph(rows: OutlineRow[], changed: ReadonlySet<string>, lit: ReadonlySet<string>, cross: { from: string; to: string }[]) {
  const up: string[] = []
  const titles = new Map(rows.map((r) => [r.path, r.title]))
  const nodes: GNode[] = rows.map((r) => {
    up[r.depth] = r.path
    up.length = r.depth + 1
    const area = titles.get(up[Math.min(1, r.depth)]!) ?? r.title
    return {
      id: r.path,
      label: r.title,
      sub: r.path,
      state: r.depth === 0 && !r.loose ? 'root' : r.loose ? 'loose' : changed.has(r.path) ? 'chg' : lit.has(r.path) ? 'lit' : 'plain',
      ...(r.depth > 0 && { parent: up[r.depth - 1] }),
      lane: area,
      group: area,
    }
  })
  const edges: GEdge[] = [...nodes.flatMap((n): GEdge[] => (n.parent ? [{ from: n.parent, to: n.id, kind: 'tree' }] : [])), ...cross.map((c): GEdge => ({ ...c, kind: 'cross' }))]
  return { nodes, edges }
}

/**
 * The PRs as a graph: each on the one it's stacked on, the PRs it names, the links you drew. Lanes: a stack's own, else its base's;
 * islands: the flow most of its files are in, so PRs on one flow sit together.
 */
export function prsGraph(g: PrGraph, links: PrLink[], flowOf: (file: string) => string | undefined) {
  const byId = new Map(g.prs.map((p) => [p.id, p]))
  const top = (id: string): string => {
    const up = byId.get(id)?.parent
    return up && byId.has(up) ? top(up) : id
  }
  const nodes: GNode[] = g.prs.map((p) => {
    const stacked = !!p.parent || g.prs.some((q) => q.parent === p.id)
    const tally = new Map<string, number>()
    for (const f of p.files) {
      const flow = flowOf(f)
      if (flow) tally.set(flow, (tally.get(flow) ?? 0) + 1)
    }
    const main = [...tally].sort((a, b) => b[1] - a[1])[0]?.[0]
    return {
      id: p.id,
      label: p.number ? `#${p.number} ${p.title}` : p.title,
      sub: [p.author, p.head].filter(Boolean).join(' · '),
      state: p.state,
      ...(p.parent ? { parent: p.parent } : { base: p.base }),
      time: Date.parse(p.created) || 0,
      ...(p.closed && { end: Date.parse(p.closed) }),
      lane: stacked ? `stack on ${byId.get(top(p.id))!.head}` : `into ${p.base}`,
      group: main ?? 'No flow',
    }
  })
  const edges: GEdge[] = [
    ...g.prs.flatMap((p): GEdge[] => (p.parent ? [{ from: p.parent, to: p.id, kind: 'stack' }] : [])),
    ...g.prs.flatMap((p) => p.mentions.filter((m) => byId.has(m)).map((m): GEdge => ({ from: p.id, to: m, kind: 'mention' }))),
    ...links.filter((l) => byId.has(l.from) && byId.has(l.to)).map((l): GEdge => ({ from: l.from, to: l.to, kind: 'link' })),
  ]
  return { nodes, edges }
}

const cut = (s: string, n: number) => (s.length > n ? `${s.slice(0, n - 1).trimEnd()}…` : s)

/** A bend between two points, away from the straight line, so lines that share ends don't hide each other. */
const arc = (a: { x: number; y: number }, b: { x: number; y: number }, bend = 0.18) => {
  const [mx, my] = [(a.x + b.x) / 2, (a.y + b.y) / 2]
  const [dx, dy] = [b.x - a.x, b.y - a.y]
  return `M ${a.x} ${a.y} Q ${mx - dy * bend} ${my + dx * bend} ${b.x} ${b.y}`
}

/** A node's marker: a PR's state as its shape and color, a doc's part in a change. */
function Marker({ state, docs }: { state: string; docs: boolean }) {
  if (docs) return <rect class="gm-doc" x={-6} y={-6} width={12} height={12} rx={3} />
  return (
    <>
      <circle class="gm-pr" r={7} />
      {state === 'merged' && <path class="gm-ink" d="M -3.2 0.2 L -0.9 2.6 L 3.4 -2.4" />}
      {state === 'closed' && <path class="gm-ink" d="M -2.8 -2.8 L 2.8 2.8 M 2.8 -2.8 L -2.8 2.8" />}
    </>
  )
}

/**
 * A graph as a shape lays it out: its ground (trunks and lines, lanes, islands, rings), the lines between nodes, and the nodes, as
 * markers with their names, or as cards in lanes. Pressing a node picks it; pressing it twice opens it.
 */
export function GraphDraw({
  shape,
  plan: p,
  nodes,
  edges,
  docs,
  sel,
  near,
  onPick,
  onOpen,
}: {
  shape: Shape
  plan: Plan
  nodes: GNode[]
  edges: GEdge[]
  docs: boolean
  sel?: string
  /** The nodes to keep bright, the rest dimmed: what a pick or a filter leaves. */
  near?: ReadonlySet<string>
  onPick: (id: string) => void
  onOpen: (id: string) => void
}) {
  const at = (id: string) => {
    const q = p.pos.get(id)
    return q && shape === 'lanes' ? { x: q.x + p.card.w / 2, y: q.y } : q
  }
  // In metro, a stack and what hangs from what are the lines themselves
  const drawn = edges.filter((e) => !(shape === 'metro' && (e.kind === 'stack' || e.kind === 'tree')))
  const dim = (id: string) => (near && !near.has(id) ? 'dim' : '')
  // What a node is, for the review session to mention
  const at$ = (id: string) => JSON.stringify(docs ? { doc: id } : { pr: id })
  return (
    <g class={`graph ${shape}`}>
      {p.ground.map((g, i) => {
        if (g.kind === 'lane')
          return (
            <g key={i}>
              <rect class="g-lane" x={g.x} y={g.y} width={g.w} height={g.h} rx={14} />
              <text class="g-label" x={g.lx} y={g.ly}>
                {cut(g.label ?? '', 18)}
              </text>
            </g>
          )
        if (g.kind === 'island')
          return (
            <g key={i}>
              <circle class="g-island" cx={g.cx} cy={g.cy} r={g.r} />
              <text class="g-label" x={g.cx} y={g.cy! - g.r! - 10} text-anchor="middle">
                {cut(g.label ?? '', 32)}
              </text>
            </g>
          )
        if (g.kind === 'ring')
          return (
            <g key={i}>
              <circle class={`g-ring ${g.label ? 'core' : ''}`} cx={g.cx} cy={g.cy} r={g.r} />
              {g.label && (
                <text class="g-label" x={0} y={4} text-anchor="middle">
                  {cut(g.label, 14)}
                </text>
              )}
            </g>
          )
        return (
          <g key={i}>
            <path class={`g-${g.kind} ${g.state ?? ''}`} d={g.d} />
            {g.kind === 'trunk' && (
              <text class="g-label" x={g.lx} y={g.ly}>
                {g.label}
              </text>
            )}
          </g>
        )
      })}
      {drawn.map((e) => {
        const [a, b] = [at(e.from), at(e.to)]
        if (!a || !b) return null
        const straight = (e.kind === 'stack' || e.kind === 'tree') && shape !== 'islands'
        const d = shape === 'lanes' && straight && Math.abs(a.y - b.y) < 1 ? `M ${a.x + p.card.w / 2} ${a.y} L ${b.x - p.card.w / 2} ${b.y}` : straight ? `M ${a.x} ${a.y} L ${b.x} ${b.y}` : arc(a, b)
        return <path key={`${e.kind}:${e.from}>${e.to}`} class={`g-edge ${e.kind} ${near && !(near.has(e.from) && near.has(e.to)) ? 'dim' : ''}`} d={d} marker-end={e.kind === 'stack' || e.kind === 'link' ? 'url(#g-arrow)' : undefined} />
      })}
      {nodes.map((n) => {
        const q = p.pos.get(n.id)
        if (!q) return null
        const cls = `a-doc g-node ${docs ? 'doc' : 'pr'} ${n.state} ${sel === n.id ? 'sel' : ''} ${dim(n.id)}`
        const tip = `${n.label}${n.sub ? `\n${n.sub}` : ''}`
        if (shape === 'lanes')
          return (
            <g key={n.id} class={`${cls} card`} data-at={at$(n.id)} transform={`translate(${q.x} ${q.y - p.card.h / 2})`} onClick={() => onPick(n.id)} onDblClick={() => onOpen(n.id)}>
              <title>{tip}</title>
              <rect class="g-card" width={p.card.w} height={p.card.h} rx={10} />
              <g transform="translate(16 20)">
                <Marker state={n.state} docs={docs} />
              </g>
              <text class="g-name" x={30} y={24}>
                {cut(n.label, 30)}
              </text>
              <text class="g-sub" x={16} y={46}>
                {cut(n.sub ?? '', 36)}
              </text>
            </g>
          )
        return (
          <g key={n.id} class={cls} data-at={at$(n.id)} transform={`translate(${q.x} ${q.y})`} onClick={() => onPick(n.id)} onDblClick={() => onOpen(n.id)}>
            <title>{tip}</title>
            <circle class="g-hit" r={14} />
            <Marker state={n.state} docs={docs} />
            {/* On a metro line the name sits above it and the rest below, so the line runs between them */}
            <text class="g-name" x={shape === 'metro' ? -6 : 13} y={shape === 'metro' ? -13 : 4}>
              {cut(n.label, 34)}
            </text>
            {n.sub && (
              <text class="g-sub" x={shape === 'metro' ? -6 : 13} y={shape === 'metro' ? 23 : 17}>
                {cut(n.sub, 40)}
              </text>
            )}
          </g>
        )
      })}
    </g>
  )
}

/** The arrowhead a stack and a link end in. */
export const ArrowDef = () => (
  <defs>
    <marker id="g-arrow" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse">
      <path d="M 0 0 L 10 5 L 0 10 z" class="g-arrowhead" />
    </marker>
  </defs>
)
