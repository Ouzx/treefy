import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { leads, resolveLink, type Catalog, type Review } from '../../../src'
import { plan, SHAPES, type Shape } from '../lib/graph'
import { links as linksOf, model, places, touched } from '../lib/tree'
import { fuzzy, plural, store as kept } from '../lib/util'
import { go, loadReview, name, patch, project, reviews, route, src, toast } from '../store'
import type { Pr, PrGraph, PrLink } from '../types'
import { Badge, EntryIcon } from './bits'
import { DocPanel } from './Docs'
import { ArrowDef, docsGraph, GraphDraw, prsGraph } from './Graph'
import { Fit, Minus, Plus, Search } from './icons'
import { outline } from './outline'
import { PrSide, shownStates } from './Prs'

interface Dot {
  x: number
  y: number
  tone?: 'add' | 'del' | 'flag'
  name: string
}
interface Star {
  path: string
  title: string
  x: number
  y: number
  r: number
  depth: number
  root: boolean
  loose: boolean
  nodes: number
  dots: Dot[]
  parent?: string
}
interface Edge {
  from: string
  to: string
  d: string
  cross?: boolean
}

const polar = (a: number, r: number): [number, number] => [Math.cos(a - Math.PI / 2) * r, Math.sin(a - Math.PI / 2) * r]

/** What a review does to each doc: whether it changed, and its nodes as dots with their change and flags. */
function lighting(r?: Review) {
  const docs = new Map<string, { status: string; nodes: { name: string; tone?: Dot['tone'] }[] }>()
  if (!r) return { docs, changed: new Set<string>() }
  for (const d of r.docs) {
    const m = model(d.tree)
    const flagged = new Set(r.flags.flatMap((f) => ('doc' in f && f.doc === d.path && 'node' in f ? [f.node] : [])))
    docs.set(d.path, {
      status: d.status,
      nodes: m.order.map((id) => {
        const n = m.byId.get(id)!
        return { name: m.names.get(id) ?? '', tone: flagged.has(id) ? 'flag' : n.diff === '+' ? 'add' : n.diff === '-' ? 'del' : touched(n) ? 'add' : undefined }
      }),
    })
  }
  return { docs, changed: new Set(r.docs.filter((d) => d.status !== 'unchanged').map((d) => d.path)) }
}

/** The tree docs as a radial tree around the root: attached docs ring by ring, the ones the root can't reach outside. */
function layout(cat: Catalog, lit: ReturnType<typeof lighting>) {
  const flows = new Map(cat.flows.map((f) => [f.path, f]))
  for (const path of lit.docs.keys()) if (!flows.has(path)) flows.set(path, { path, title: path, tree: '', attach: [], variants: [] })
  const attach = new Map([...flows].map(([p, f]) => [p, [...new Set(f.attach.map((a) => a.doc))].filter((d) => flows.has(d))]))
  const kids = new Map<string, string[]>()
  const seen = new Set<string>()
  const order: string[] = []
  if (cat.root && flows.has(cat.root)) {
    seen.add(cat.root)
    const queue = [cat.root]
    while (queue.length) {
      const p = queue.shift()!
      order.push(p)
      const list = (attach.get(p) ?? []).filter((d) => !seen.has(d))
      list.forEach((d) => seen.add(d))
      kids.set(p, list)
      queue.push(...list)
    }
  }
  const leaves = new Map<string, number>()
  const count = (p: string): number => {
    const k = kids.get(p) ?? []
    const n = k.length ? k.reduce((s, c) => s + count(c), 0) : 1
    leaves.set(p, n)
    return n
  }
  const stars = new Map<string, Star>()
  const nodesOf = (path: string) => {
    const l = lit.docs.get(path)
    if (l) return l.nodes
    const f = flows.get(path)
    if (!f?.tree) return []
    const m = model(f.tree)
    return m.order.map((id) => ({ name: m.names.get(id) ?? '', tone: undefined }))
  }
  const RING = [0, 210, 370, 510, 640]
  const radiusAt = (depth: number) => RING[depth] ?? RING[RING.length - 1]! + (depth - RING.length + 1) * 130
  const place = (path: string, depth: number, angle: number, parent?: string) => {
    const nodes = nodesOf(path)
    const r = depth === 0 ? 30 : 15 + Math.min(13, Math.sqrt(nodes.length) * 2.1)
    const [x, y] = polar(angle, radiusAt(depth))
    const dots: Dot[] = nodes.slice(0, 96).map((n, i, all) => {
      const ring = all.length > 40 ? (i % 2 ? r + 14 : r + 8) : r + 8
      const a = (i / all.length) * Math.PI * 2
      const [dx, dy] = polar(a, ring)
      return { x: x + dx, y: y + dy, tone: n.tone, name: n.name }
    })
    stars.set(path, { path, title: flows.get(path)?.title ?? path, x, y, r, depth, root: depth === 0 && path === cat.root, loose: false, nodes: nodes.length, dots, parent })
  }
  const walk = (p: string, depth: number, from: number, to: number, parent?: string) => {
    place(p, depth, (from + to) / 2, parent)
    const k = kids.get(p) ?? []
    const total = k.reduce((s, c) => s + (leaves.get(c) ?? 1), 0)
    let at = from
    for (const c of k) {
      const span = ((to - from) * (leaves.get(c) ?? 1)) / (total || 1)
      walk(c, depth + 1, at, at + span, p)
      at += span
    }
  }
  if (cat.root && flows.has(cat.root)) {
    count(cat.root)
    walk(cat.root, 0, 0, Math.PI * 2)
  }
  const deepest = Math.max(0, ...[...stars.values()].map((s) => s.depth))
  const rest = [...flows.keys()].filter((p) => !stars.has(p)).sort()
  // Docs the root can't reach: an outer ring of their own (all of them when there is no root)
  rest.forEach((p, i) => {
    const angle = rest.length === 1 ? Math.PI * 0.82 : Math.PI * 0.6 + (i / Math.max(1, rest.length - 1)) * Math.PI * 0.8
    const radius = (stars.size ? radiusAt(deepest) + 150 : 220) + (i % 2) * 22
    const nodes = nodesOf(p)
    const r = 15 + Math.min(13, Math.sqrt(nodes.length) * 2.1)
    const [x, y] = polar(stars.size ? angle : (i / rest.length) * Math.PI * 2, radius)
    const dots = nodes.slice(0, 96).map((n, j, all) => {
      const [dx, dy] = polar((j / all.length) * Math.PI * 2, r + 8)
      return { x: x + dx, y: y + dy, tone: n.tone, name: n.name }
    })
    stars.set(p, { path: p, title: flows.get(p)?.title ?? p, x, y, r, depth: deepest + 1, root: false, loose: !!cat.root, nodes: nodes.length, dots })
  })
  const edges: Edge[] = []
  for (const s of stars.values()) {
    if (!s.parent) continue
    const a = stars.get(s.parent)!
    const [mx, my] = [(a.x + s.x) / 2, (a.y + s.y) / 2]
    const pull = a.root ? 0.18 : 0.35
    edges.push({ from: a.path, to: s.path, d: `M${a.x},${a.y} Q${mx * (1 - pull) + a.x * pull * 0},${my * (1 - pull)} ${s.x},${s.y}` })
  }
  // Cross-links: wikilinks a node writes after ←, or attaches beyond the spanning tree
  const docs = [...flows.keys()]
  const pairs = new Set(edges.map((e) => `${e.from}>${e.to}`))
  for (const [p, f] of flows) {
    if (!f.tree) continue
    const m = model(f.tree)
    for (const n of m.byId.values())
      for (const l of linksOf(n)) {
        const to = resolveLink(docs, l.doc, p)
        if (!to || to === p || pairs.has(`${p}>${to}`) || pairs.has(`${to}>${p}`)) continue
        pairs.add(`${p}>${to}`)
        const a = stars.get(p)
        const b = stars.get(to)
        if (a && b) edges.push({ from: p, to, cross: true, d: `M${a.x},${a.y} Q${(a.x + b.x) * 0.3},${(a.y + b.y) * 0.3} ${b.x},${b.y}` })
      }
  }
  const all = [...stars.values()]
  const pad = 90
  const box = all.length
    ? { x0: Math.min(...all.map((s) => s.x - s.r)) - pad, y0: Math.min(...all.map((s) => s.y - s.r)) - pad, x1: Math.max(...all.map((s) => s.x + s.r)) + pad, y1: Math.max(...all.map((s) => s.y + s.r)) + pad + 30 }
    : { x0: -200, y0: -200, x1: 200, y1: 200 }
  return { stars, edges, box, attach }
}

/** The atlas drawing: stars (docs), their node dots, the attach tree and cross-links, lit along the paths to a review's changes. */
function Sky({ cat, review, focus, hover, onHover, onOpen, mini }: { cat: Catalog; review?: Review; focus?: string; hover?: string; onHover?: (p?: string, e?: MouseEvent) => void; onOpen?: (p: string) => void; mini?: boolean }) {
  const lit = useMemo(() => lighting(review), [review])
  const { stars, edges, attach } = useMemo(() => layout(cat, lit), [cat, lit])
  const path = useMemo(() => {
    if (!lit.changed.size) return new Set<string>()
    return new Set([...leads(attach, lit.changed), ...lit.changed])
  }, [attach, lit])
  const near = useMemo(() => {
    const at = hover ?? focus
    if (!at) return undefined
    const set = new Set([at])
    for (let s = stars.get(at); s?.parent; s = stars.get(s.parent)) set.add(s.parent)
    const down = (p: string) => {
      for (const st of stars.values()) if (st.parent === p && !set.has(st.path)) (set.add(st.path), down(st.path))
    }
    down(at)
    return set
  }, [hover, focus, stars])
  return (
    <g>
      {edges.map((e) => (
        <path key={`${e.from}>${e.to}`} class={`a-edge ${e.cross ? 'cross' : ''} ${!e.cross && path.has(e.to) && path.has(e.from) ? 'lit' : ''}`} d={e.d} style={near && !(near.has(e.from) && near.has(e.to)) ? { opacity: 0.25 } : undefined} />
      ))}
      {[...stars.values()].map((s) => {
        const changed = lit.changed.has(s.path)
        return (
          <g
            key={s.path}
            data-at={JSON.stringify({ doc: s.path })}
            class={`a-doc ${s.root ? 'root' : ''} ${changed ? 'changed' : ''} ${s.loose ? 'orphan' : ''} ${near && !near.has(s.path) ? 'dim' : ''} ${focus === s.path ? 'focus' : ''}`}
            onMouseEnter={(e) => onHover?.(s.path, e as unknown as MouseEvent)}
            onMouseMove={(e) => onHover?.(s.path, e as unknown as MouseEvent)}
            onMouseLeave={() => onHover?.(undefined)}
            onClick={(e) => (e.stopPropagation(), onOpen?.(s.path))}
          >
            {changed && !mini && <circle class="a-pulse" cx={s.x} cy={s.y} r={s.r + 4} />}
            {s.dots.map((d, i) => (
              <circle key={i} class={`a-dot ${d.tone ?? ''}`} cx={d.x} cy={d.y} r={mini ? 1.6 : 2.2} />
            ))}
            <circle class="disc" cx={s.x} cy={s.y} r={s.r} />
            <g class="glyph" transform={`translate(${s.x - 7},${s.y - 7})`}>
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round">
                <path d="M5 4v16M5 9h7M5 16h7" />
                <circle cx="15" cy="9" r="2.2" />
                <circle cx="15" cy="16" r="2.2" />
              </svg>
            </g>
            {!mini && (
              <>
                <text class="name" x={s.x} y={s.y + s.r + 26} text-anchor="middle">
                  {s.title.length > 34 ? `${s.title.slice(0, 33)}…` : s.title}
                </text>
                <text class="path" x={s.x} y={s.y + s.r + 40} text-anchor="middle">
                  {s.path}
                </text>
              </>
            )}
          </g>
        )
      })}
    </g>
  )
}

/** The atlas, small and still, for the overview. */
export function MiniAtlas({ cat, review }: { cat: Catalog; review?: Review }) {
  const lit = useMemo(() => lighting(review), [review])
  const { box } = useMemo(() => layout(cat, lit), [cat, lit])
  return (
    <svg viewBox={`${box.x0} ${box.y0} ${box.x1 - box.x0} ${box.y1 - box.y0}`} style={{ width: '100%', height: '220px', display: 'block' }} aria-label="The tree docs as an atlas">
      <Sky cat={cat} review={review} mini />
    </svg>
  )
}

/** The atlas page: the whole app's tree docs, panned and zoomed, lit by a change. */
/** An atlas page: the tree docs' (a doc picked is read in its side), or the PRs'; drawn in the shape picked for it. */
export function Atlas({ kind }: { kind: 'docs' | 'prs' }) {
  const p = project.value!
  const cat = p.catalog
  const r = route.value
  const entry = r.entry
  const review = entry ? reviews.value.get(entry) : undefined
  useEffect(() => {
    if (entry) loadReview(entry).catch(() => {})
  }, [entry])
  const stage = useRef<HTMLDivElement>(null)
  const [view, setView] = useState({ k: 1, x: 0, y: 0 })
  const [size, setSize] = useState({ w: 800, h: 600 })
  const [hover, setHover] = useState<{ path: string; x: number; y: number } | undefined>()
  const [focus, setFocus] = useState<string | undefined>()
  const [q, setQ] = useState('')
  const lit = useMemo(() => lighting(review), [review])
  const geo = useMemo(() => layout(cat, lit), [cat, lit])
  const rows = useMemo(() => outline(cat), [cat])

  // Which atlas, the docs' or the PRs', and the shape each is drawn in, kept in this browser
  const which = kind
  const [shapes, setShapes] = useState(() => ({ docs: kept.get<Shape>('treefy:shape:docs', 'radial'), prs: kept.get<Shape>('treefy:shape:prs', 'metro') }))
  const shape = shapes[which]
  const pickShape = (to: Shape) => (setShapes((x) => ({ ...x, [which]: to })), kept.set(`treefy:shape:${which}`, to))
  // The PRs, read once the PR atlas opens, and again when asked
  const [prs, setPrs] = useState<PrGraph>()
  const [links, setLinks] = useState<PrLink[]>([])
  const [states, setStates] = useState(shownStates)
  const [connecting, setConnecting] = useState<string>()
  const loadPrs = (again = false) =>
    void Promise.all([src.value.prs(name.value, again, setPrs), src.value.links(name.value)]).then(
      ([g, l]) => (setPrs(g), setLinks(l)),
      (e: unknown) => toast(`The PRs weren't read: ${e instanceof Error ? e.message : String(e)}`),
    )
  useEffect(() => {
    if (which === 'prs') loadPrs()
  }, [which])
  // Each file's flows, from the code their nodes name: where a PR's files sit
  const flowsByFile = useMemo(() => {
    const out = new Map<string, { path: string; title: string }[]>()
    for (const f of cat.flows)
      for (const [, n] of model(f.tree).byId)
        for (const pl of places(n)) {
          const list = out.get(pl.path) ?? []
          if (!list.some((x) => x.path === f.path)) out.set(pl.path, [...list, { path: f.path, title: f.title }])
        }
    return out
  }, [cat])
  const flowsOf = (pr: Pr) => [...new Map(pr.files.flatMap((f) => flowsByFile.get(f) ?? []).map((x) => [x.path, x])).values()]
  const lead = useMemo(() => new Set([...leads(geo.attach, lit.changed), ...lit.changed]), [geo, lit])
  const graph = useMemo(
    () =>
      which === 'prs'
        ? prsGraph({ base: prs?.base ?? '', source: prs?.source ?? 'local', prs: (prs?.prs ?? []).filter((x) => states.has(x.state)) }, links, (f) => flowsByFile.get(f)?.[0]?.title)
        : docsGraph(rows, lit.changed, lead, geo.edges.filter((e) => e.cross)),
    [which, prs, links, states, flowsByFile, rows, lit, lead, geo],
  )
  const sky = which === 'docs' && shape === 'radial'
  const gp = useMemo(() => plan(shape, graph.nodes, graph.edges), [shape, graph])
  const box = sky ? geo.box : gp.box
  // A PR picked keeps its stack, what it names and what names it, and its links bright
  const near = useMemo(() => {
    if (which !== 'prs' || !r.pr) return undefined
    const keep = new Set([r.pr])
    for (const e of graph.edges) if (e.from === r.pr || e.to === r.pr) keep.add(e.from).add(e.to)
    return keep
  }, [which, r.pr, graph])
  const pickNode = (id: string) => {
    if (which === 'docs') return (center(id), patch({ doc: id, node: undefined }))
    if (connecting && connecting !== id)
      return void src.value
        .saveLink(name.value, { from: connecting, to: id })
        .then(() => (setConnecting(undefined), loadPrs()))
        .catch((e: unknown) => toast(e instanceof Error ? e.message : String(e)))
    patch({ pr: id })
  }
  const openNode = (id: string) => {
    if (which === 'docs') return openDoc(id)
    const x = prs?.prs.find((y) => y.id === id)
    if (x?.entry) go({ view: 'review', entry: x.entry })
    else if (x?.url) window.open(x.url, '_blank', 'noopener')
  }

  const fit = () => {
    const k = Math.min(size.w / (box.x1 - box.x0), size.h / (box.y1 - box.y0), 1.6)
    setView({ k, x: size.w / 2 - ((box.x0 + box.x1) / 2) * k, y: size.h / 2 - ((box.y0 + box.y1) / 2) * k })
  }
  useLayoutEffect(() => {
    const el = stage.current
    if (!el) return
    const ro = new ResizeObserver(() => setSize({ w: el.clientWidth, h: el.clientHeight }))
    ro.observe(el)
    setSize({ w: el.clientWidth, h: el.clientHeight })
    return () => ro.disconnect()
  }, [])
  useEffect(fit, [box, size.w, size.h])

  const center = (path: string) => {
    const at = sky ? geo.stars.get(path) : gp.pos.get(path)
    const s = at && !sky && shape === 'lanes' ? { x: at.x + gp.card.w / 2, y: at.y } : at
    if (!s) return
    const k = Math.max(view.k, 1)
    setView({ k, x: size.w / 2 - s.x * k, y: size.h / 2 - s.y * k })
    setFocus(path)
  }
  const zoom = (f: number, cx = size.w / 2, cy = size.h / 2) =>
    setView((v) => {
      const k = Math.min(4, Math.max(0.25, v.k * f))
      return { k, x: cx - ((cx - v.x) / v.k) * k, y: cy - ((cy - v.y) / v.k) * k }
    })
  const drag = useRef<{ x: number; y: number; vx: number; vy: number; moved: boolean } | null>(null)
  const openDoc = (path: string) => {
    if (review && lit.docs.has(path)) go({ view: 'review', entry, doc: path })
    else patch({ doc: path, node: undefined })
  }
  const shownRows = q.trim() ? rows.filter((x) => fuzzy(q, `${x.title} ${x.path}`)) : rows
  const changed = [...lit.changed]

  return (
    <div class={`atlas-wrap ${which === 'docs' && r.doc ? 'reading' : ''}`}>
      <div
        ref={stage}
        class={`atlas-stage ${drag.current?.moved ? 'dragging' : ''}`}
        onWheel={(e) => {
          e.preventDefault()
          const box = stage.current!.getBoundingClientRect()
          zoom(Math.exp(-e.deltaY * 0.0016), e.clientX - box.left, e.clientY - box.top)
        }}
        onPointerDown={(e) => {
          // A press on a node or a control is theirs: only the background pans
          if ((e.target as Element).closest('.a-doc, .atlas-float, .atlas-tools, button, input, select')) return
          ;(e.currentTarget as HTMLElement).setPointerCapture(e.pointerId)
          drag.current = { x: e.clientX, y: e.clientY, vx: view.x, vy: view.y, moved: false }
        }}
        onPointerMove={(e) => {
          const d = drag.current
          if (!d) return
          if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 3) d.moved = true
          setView((v) => ({ ...v, x: d.vx + e.clientX - d.x, y: d.vy + e.clientY - d.y }))
        }}
        onPointerUp={() => {
          if (drag.current && !drag.current.moved) setFocus(undefined)
          drag.current = null
        }}
      >
        <svg role="img" aria-label={which === 'prs' ? 'The PRs of this project' : 'The tree docs of this project'}>
          <ArrowDef />
          <g transform={`translate(${view.x},${view.y}) scale(${view.k})`}>
            {!sky && <GraphDraw shape={shape} plan={gp} nodes={graph.nodes} edges={graph.edges} docs={which === 'docs'} sel={which === 'prs' ? r.pr : focus} near={near} onPick={pickNode} onOpen={openNode} />}
            {sky && <Sky
              cat={cat}
              review={review}
              focus={focus}
              hover={hover?.path}
              onHover={(path, e) => {
                if (!path || !e) return setHover(undefined)
                const box = stage.current!.getBoundingClientRect()
                setHover({ path, x: e.clientX - box.left, y: e.clientY - box.top })
              }}
              onOpen={openDoc}
            />}
          </g>
        </svg>

        {hover && <Tip path={hover.path} x={hover.x} y={hover.y} w={size.w} cat={cat} lit={lit} review={review} />}
        <div class="atlas-tools">
          <button type="button" class="btn small" onClick={() => zoom(1.25)} aria-label="Zoom in">
            <Plus size={14} />
          </button>
          <button type="button" class="btn small" onClick={() => zoom(0.8)} aria-label="Zoom out">
            <Minus size={14} />
          </button>
          <button type="button" class="btn small" onClick={fit}>
            <Fit size={14} /> Fit
          </button>
        </div>
        <div class="atlas-float">
        <ShapePicker value={shape} onChange={pickShape} />
        {!sky && <GraphLegend prs={which === 'prs'} />}
        {sky && <div class="legend" aria-label="Legend">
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
            <span class="dot green" /> added <span class="dot red" /> removed <span class="dot amber" /> flagged
          </span>
          <span>
            <svg width="14" height="14" aria-hidden="true">
              <circle cx="7" cy="7" r="5.5" fill="none" stroke="var(--red)" stroke-dasharray="3 3" />
            </svg>
            the root can't reach it
          </span>
        </div>}
        </div>
      </div>
      {which === 'docs' && r.doc ? (
        <aside class="atlas-side">
          <DocPanel path={r.doc} node={r.node} onBack={() => patch({ doc: undefined, node: undefined })} />
        </aside>
      ) : which === 'prs' ? (
        <aside class="atlas-side">
          <PrSide g={prs} links={links} sel={r.pr} states={states} setStates={setStates} flowsOf={flowsOf} connecting={connecting} setConnecting={setConnecting} reload={loadPrs} />
        </aside>
      ) : (
      <aside class="atlas-side">
        <div class="head">
          <div>
            <div style={{ fontWeight: 600, letterSpacing: '-0.02em' }}>Atlas</div>
            <div class="muted" style={{ fontSize: '13px' }}>
              {plural(cat.flows.length, 'tree doc')} around {cat.root ? <span class="mono">{cat.root}</span> : 'no root tree'}
            </div>
          </div>
          <label class="muted" style={{ fontSize: '12px', display: 'grid', gap: '6px' }}>
            Light up a change
            <select class="input" value={entry ?? ''} onChange={(e) => patch({ entry: e.currentTarget.value || undefined })}>
              <option value="">No change</option>
              {p.entries.map((e) => (
                <option key={e.id} value={e.id}>
                  {e.label}
                  {e.subject ? ` · ${e.subject.slice(0, 48)}` : ''}
                </option>
              ))}
            </select>
          </label>
          {review && (
            <div style={{ display: 'flex', gap: '6px', flexWrap: 'wrap' }}>
              <Badge tone="amber">{plural(changed.length, 'flow')} changed</Badge>
              {review.flags.length ? <Badge tone="red">{plural(review.flags.length, 'flag')}</Badge> : <Badge tone="green">no flags</Badge>}
              <button type="button" class="btn small" onClick={() => go({ view: 'review', entry })}>
                <EntryIcon entry={p.entries.find((x) => x.id === entry)} /> Review it
              </button>
            </div>
          )}
          <div style={{ position: 'relative' }}>
            <span style={{ position: 'absolute', left: '10px', top: '9px', color: 'var(--fg-3)' }}>
              <Search size={15} />
            </span>
            <input class="input" style={{ paddingLeft: '32px' }} placeholder="Find a flow" value={q} onInput={(e) => setQ(e.currentTarget.value)} aria-label="Find a flow" />
          </div>
        </div>
        <div class="scroll" style={{ flex: 1, minHeight: 0 }}>
          <div class="flowlist">
            {shownRows.map((x) => (
              <button
                type="button"
                key={x.path}
                data-at={JSON.stringify({ doc: x.path })}
                class={`flowitem ${focus === x.path ? 'focus' : ''}`}
                onMouseEnter={() => setFocus(x.path)}
                onClick={() => (center(x.path), patch({ doc: x.path, node: undefined }))}
                style={{ paddingLeft: `${8 + x.depth * 14}px` }}
              >
                <span class={`dot ${lit.changed.has(x.path) ? 'amber' : x.loose ? 'red' : ''}`} />
                <span style={{ minWidth: 0 }}>
                  <span class="nm" style={{ display: 'block' }}>
                    {x.title}
                  </span>
                  <span class="pth" style={{ display: 'block' }}>
                    {x.path}
                  </span>
                </span>
                <span class="faint num" style={{ fontSize: '12px' }}>
                  {geo.stars.get(x.path)?.nodes ?? 0}
                </span>
              </button>
            ))}
          </div>
        </div>
      </aside>
      )}
    </div>
  )
}

const SHAPE_ICONS: Record<Shape, preact.JSX.Element> = {
  radial: <><circle cx="12" cy="12" r="2.4" /><circle cx="12" cy="12" r="8.5" /><circle cx="12" cy="3.5" r="1.6" fill="currentColor" /><circle cx="19.4" cy="16.2" r="1.6" fill="currentColor" /><circle cx="4.6" cy="16.2" r="1.6" fill="currentColor" /></>,
  metro: <><path d="M3 8h18M8 8c3.5 0 3.5 8 7 8h6" /><circle cx="15" cy="16" r="1.6" fill="currentColor" /></>,
  lanes: <><rect x="3" y="4.5" width="7.5" height="5.5" rx="1.6" /><rect x="13.5" y="4.5" width="7.5" height="5.5" rx="1.6" /><rect x="3" y="14" width="7.5" height="5.5" rx="1.6" /></>,
  islands: <><circle cx="8" cy="9" r="5" /><circle cx="16.5" cy="15.5" r="4.5" /></>,
}

/** The shapes an atlas can take, as icons beside its legend. */
function ShapePicker({ value, onChange }: { value: Shape; onChange: (s: Shape) => void }) {
  return (
    <div class="shapes" role="radiogroup" aria-label="The atlas's shape">
      {SHAPES.map((s) => (
        <button type="button" key={s.value} role="radio" aria-checked={value === s.value} class={value === s.value ? 'on' : ''} title={s.label} aria-label={s.label} onClick={() => onChange(s.value)}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true">
            {SHAPE_ICONS[s.value]}
          </svg>
        </button>
      ))}
    </div>
  )
}

/** What the generic shapes' markers and lines mean: a PR's state, or a doc's part in a change; then the lines. */
function GraphLegend({ prs }: { prs: boolean }) {
  const dot = (state: string) => (
    <svg width="16" height="16" aria-hidden="true">
      <g transform="translate(8 8)" class={`g-node ${prs ? 'pr' : 'doc'} ${state}`}>
        {prs ? <circle class="gm-pr" r={6} /> : <rect class="gm-doc" x={-5} y={-5} width={10} height={10} rx={2.5} />}
      </g>
    </svg>
  )
  const line = (kind: string) => (
    <svg width="22" height="10" aria-hidden="true">
      <path d="M1 5h20" class={`g-edge ${kind}`} />
    </svg>
  )
  return (
    <div class="legend" aria-label="Legend">
      {prs ? (
        <span>
          {dot('open')} open {dot('draft')} draft {dot('local')} branch {dot('merged')} merged {dot('closed')} closed
        </span>
      ) : (
        <span>
          {dot('root')} root {dot('chg')} changed {dot('lit')} on the way {dot('plain')} untouched
        </span>
      )}
      <span>
        {prs ? (
          <>
            {line('stack')} stacked {line('mention')} names {line('link')} your link
          </>
        ) : (
          <>
            {line('tree')} attached {line('cross')} cross-link
          </>
        )}
      </span>
    </div>
  )
}

function Tip({ path, x, y, w, cat, lit, review }: { path: string; x: number; y: number; w: number; cat: Catalog; lit: ReturnType<typeof lighting>; review?: Review }) {
  const f = cat.flows.find((x) => x.path === path)
  const l = lit.docs.get(path)
  const tones = { add: 0, del: 0, flag: 0 }
  for (const n of l?.nodes ?? []) if (n.tone) tones[n.tone]++
  const nodes = l?.nodes.length ?? (f?.tree ? model(f.tree).order.length : 0)
  const left = x + 260 > w ? x - 250 : x + 16
  return (
    <div class="tip" style={{ left: `${left}px`, top: `${y + 14}px` }}>
      <div class="t">{f?.title ?? path}</div>
      <div class="p">{path}</div>
      <div class="row">
        <Badge>{plural(nodes, 'node')}</Badge>
        {f?.attach.length ? <Badge tone="purple">attaches {f.attach.length}</Badge> : null}
        {l && l.status !== 'unchanged' && <Badge tone="amber">{l.status}</Badge>}
        {tones.add ? <Badge tone="green">+{tones.add}</Badge> : null}
        {tones.del ? <Badge tone="red">−{tones.del}</Badge> : null}
        {tones.flag ? <Badge tone="amber">{plural(tones.flag, 'flag')}</Badge> : null}
      </div>
      <div class="faint" style={{ marginTop: '8px', fontSize: '12px' }}>
        {review && l ? 'Click to review this flow' : 'Click to read it'}
      </div>
    </div>
  )
}
