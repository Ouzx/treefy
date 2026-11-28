import { describe, expect, test } from 'bun:test'
import { fit, guess, plan, settled, step, type Body, type Box, type GEdge, type GNode, type Plan, type Sim } from './graph'

const day = (d: number) => Date.parse(`2026-11-${String(d).padStart(2, '0')}T10:00:00Z`)
// Two PRs on main, the second with a PR stacked on it, and one more on that; and a PR into another branch
const prs: GNode[] = [
  { id: 'a', label: 'A', state: 'merged', base: 'main', time: day(1), end: day(3), lane: 'main', group: 'billing' },
  { id: 'b', label: 'B', state: 'open', base: 'main', time: day(2), lane: 'b', group: 'jobs' },
  { id: 'c', label: 'C', state: 'draft', base: 'b', parent: 'b', time: day(4), lane: 'b', group: 'jobs' },
  { id: 'd', label: 'D', state: 'open', base: 'b', parent: 'b', time: day(5), lane: 'b', group: 'jobs' },
  { id: 'e', label: 'E', state: 'open', base: 'dev', time: day(6), lane: 'dev', group: 'billing' },
]
const edges: GEdge[] = [
  { from: 'b', to: 'c', kind: 'stack' },
  { from: 'b', to: 'd', kind: 'stack' },
  { from: 'e', to: 'a', kind: 'mention' },
]
const at = (p: ReturnType<typeof plan>, id: string) => p.pos.get(id)!

// Seven PRs into main within two days, with long names and branches, as the atlas drew them on top of each other
const titles = [
  'Retry a declined card twice before the order waits',
  'Cart totals round half to even',
  'Sessions expire after a week of no use',
  'The nightly export writes one file a day',
  'Rate-limit the login form per address',
  'Refunds reverse the charge and email the buyer',
  'Search index rebuilds in the background',
]
const hour = 3_600_000
const seven: GNode[] = titles.map((t, i) => ({
  id: `p${i}`,
  label: `#${11 + i} ${t}`,
  sub: `someone · feat/${t.toLowerCase().replace(/\W+/g, '-').slice(0, 28)}`,
  state: i === 1 || i === 6 ? 'merged' : i === 4 ? 'closed' : 'open',
  base: 'main',
  time: day(1) + i * 3 * hour,
  ...((i === 1 || i === 6 || i === 4) && { end: day(1) + (i * 3 + 20) * hour }),
  lane: 'into main',
  group: ['billing', 'jobs', 'auth'][i % 3]!,
}))
// The same, with a stack on the fourth: one PR going on along its line, one branching off; and a PR into a second base
const stacked: GNode[] = [
  ...seven,
  { id: 's1', label: '#18 Export the cleanup report beside the orders', sub: 'someone · feat/export-cleanup-report', state: 'open', base: 'x', parent: 'p3', time: day(2) + 2 * hour, lane: 'stack', group: 'jobs' },
  { id: 's2', label: '#20 Export the refunds report in the same run', sub: 'someone · feat/export-refunds-report', state: 'draft', base: 'x', parent: 'p3', time: day(2) + 4 * hour, lane: 'stack', group: 'jobs' },
  { id: 'v', label: '#19 Tax rules for the new region', sub: 'someone · feat/tax-rules-region', state: 'open', base: 'release/2.0', time: day(1) + 20 * hour, lane: 'into release', group: 'billing' },
]

/** A node's label and marker, where the plan puts them. */
const boxOf = (p: Plan, id: string): Box => {
  const q = p.pos.get(id)!
  const b = p.labels.get(id)!.box
  return { x0: q.x + b.x0, y0: q.y + b.y0, x1: q.x + b.x1, y1: q.y + b.y1 }
}
const meets = (a: Box, b: Box) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1
/** The pairs of nodes whose labels or markers overlap. */
const clashes = (p: Plan) => {
  const ids = [...p.pos.keys()]
  return ids.flatMap((a, i) => ids.slice(i + 1).flatMap((b) => (meets(boxOf(p, a), boxOf(p, b)) ? [`${a}×${b}`] : [])))
}

/** Points along a path the shapes draw: M, L, H, C, and the closed line's h, m and v. */
function points(d: string) {
  const tok = d.match(/[A-Za-z]|-?\d+(?:\.\d+)?(?:e-?\d+)?/g)!
  const out: { x: number; y: number }[] = []
  let [x, y, i, cmd] = [0, 0, 0, '']
  const num = () => Number(tok[i++])
  const line = (nx: number, ny: number) => {
    for (let t = 0; t <= 1; t += 0.02) out.push({ x: x + (nx - x) * t, y: y + (ny - y) * t })
    ;[x, y] = [nx, ny]
  }
  while (i < tok.length) {
    if (/[A-Za-z]/.test(tok[i]!)) cmd = tok[i++]!
    if (cmd === 'M') (([x, y] = [num(), num()]), out.push({ x, y }))
    else if (cmd === 'm') [x, y] = [x + num(), y + num()]
    else if (cmd === 'L') line(num(), num())
    else if (cmd === 'H') line(num(), y)
    else if (cmd === 'h') line(x + num(), y)
    else if (cmd === 'v') line(x, y + num())
    else if (cmd === 'C') {
      const [x1, y1, x2, y2, x3, y3] = [num(), num(), num(), num(), num(), num()]
      for (let t = 0; t <= 1; t += 0.01) {
        const u = 1 - t
        out.push({ x: u * u * u * x + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3, y: u * u * u * y + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3 })
      }
      ;[x, y] = [x3, y3]
    } else throw new Error(`no ${cmd} in ${d}`)
  }
  return out
}

describe('plan: where each shape puts a graph', () => {
  test('metro: each base a trunk, each PR on it a line of its own in time, a stack going on along its line, a second one branching off', () => {
    const p = plan('metro', prs, edges)
    expect(p.ground.filter((x) => x.kind === 'trunk').map((x) => x.label)).toEqual(['main', 'dev'])
    expect(at(p, 'a').x).toBeLessThan(at(p, 'b').x)
    expect(at(p, 'a').y).not.toBe(at(p, 'b').y)
    // The first PR stacked on b goes on along b's line, later; the next one branches off below
    expect(at(p, 'c').y).toBe(at(p, 'b').y)
    expect(at(p, 'c').x).toBeGreaterThan(at(p, 'b').x)
    expect(at(p, 'd').y).toBeGreaterThan(at(p, 'c').y)
    // dev's trunk lies below everything on main's
    expect(at(p, 'e').y).toBeGreaterThan(at(p, 'd').y)
  })

  test('lanes: a row of cards for each lane, in time, none overlapping', () => {
    const p = plan('lanes', prs, edges)
    expect(p.ground.filter((x) => x.kind === 'lane').map((x) => x.label)).toEqual(['main', 'b', 'dev'])
    expect([at(p, 'b').y, at(p, 'c').y, at(p, 'd').y]).toEqual([at(p, 'b').y, at(p, 'b').y, at(p, 'b').y])
    expect(at(p, 'c').x - at(p, 'b').x).toBeGreaterThanOrEqual(p.card.w)
    expect(at(p, 'd').x - at(p, 'c').x).toBeGreaterThanOrEqual(p.card.w)
  })

  test('islands: each group an island, its nodes inside it', () => {
    const p = plan('islands', prs, edges)
    const isles = p.ground.filter((x) => x.kind === 'island')
    expect(isles.map((x) => x.label)).toEqual(['billing', 'jobs'])
    for (const [id, i] of [['a', 0], ['e', 0], ['b', 1], ['c', 1], ['d', 1]] as const) {
      const { cx, cy, r } = isles[i]!
      expect(Math.hypot(at(p, id).x - cx!, at(p, id).y - cy!)).toBeLessThan(r!)
    }
  })

  test('radial: the roots on the first ring around the center, what hangs from them further out', () => {
    const p = plan('radial', prs, edges)
    const r = (id: string) => Math.round(Math.hypot(at(p, id).x, at(p, id).y))
    expect(new Set(['a', 'b', 'e'].map(r)).size).toBe(1)
    expect(r('c')).toBeGreaterThan(r('b'))
    expect(r('d')).toBe(r('c'))
  })

  test('force: every node placed, the same graph in the same places each time', () => {
    const p = plan('force', stacked, edges)
    expect([...p.pos.keys()].sort()).toEqual(stacked.map((n) => n.id).sort())
    expect(plan('force', stacked, edges).pos).toEqual(p.pos)
  })
})

describe('labels: where names go, none over another', () => {
  test('fit: a text that fits stays whole; a longer one is cut to the width, an ellipsis at its end', () => {
    expect(fit('Billing', 200, 'name', guess)).toBe('Billing')
    const cut = fit(titles[0]!, 120, 'name', guess)
    expect(cut.endsWith('…')).toBe(true)
    expect(guess(cut, 'name')).toBeLessThanOrEqual(120)
    // As much of it as fits
    expect(titles[0]!.startsWith(cut.slice(0, -1))).toBe(true)
    expect(guess(cut, 'name')).toBeGreaterThan(120 - 14)
  })

  test('radial: seven PRs on one ring: no two labels overlap, none runs over the core, each anchored away from the middle', () => {
    const p = plan('radial', seven, [])
    expect(clashes(p)).toEqual([])
    const core = p.ground.find((g) => g.kind === 'ring' && g.label)!
    for (const n of seven) {
      const b = boxOf(p, n.id)
      const near = { x: Math.max(b.x0, Math.min(0, b.x1)), y: Math.max(b.y0, Math.min(0, b.y1)) }
      expect(Math.hypot(near.x, near.y)).toBeGreaterThan(core.r!)
      const q = at(p, n.id)
      const l = p.labels.get(n.id)!
      // Left of the middle a name ends at its node, right of it a name starts there; near the top and bottom it is centered
      expect(l.anchor).toBe(Math.abs(q.x) < Math.hypot(q.x, q.y) * 0.34 ? 'middle' : q.x < 0 ? 'end' : 'start')
    }
  })

  test("radial: the root that holds the rest in the middle, a doc it can't reach on a ring of its own outside", () => {
    const docs: GNode[] = [
      { id: 'root', label: 'The shop', sub: 'docs/index.md', state: 'root', lane: 'x', group: 'x' },
      { id: 'a', label: 'Billing', sub: 'docs/billing.md', state: 'plain', parent: 'root', lane: 'x', group: 'x' },
      { id: 'b', label: 'Jobs', sub: 'docs/jobs.md', state: 'plain', parent: 'root', lane: 'x', group: 'x' },
      { id: 'a1', label: 'Refunds', sub: 'docs/refunds.md', state: 'plain', parent: 'a', lane: 'x', group: 'x' },
      { id: 'lost', label: 'Old notes', sub: 'docs/old.md', state: 'loose', lane: 'x', group: 'x' },
    ]
    const p = plan('radial', docs, [])
    const r = (id: string) => Math.round(Math.hypot(at(p, id).x, at(p, id).y))
    expect(r('root')).toBe(0)
    expect(r('a')).toBe(r('b'))
    expect(r('a1')).toBeGreaterThan(r('a'))
    expect(r('lost')).toBeGreaterThan(r('a1'))
    expect(clashes(p)).toEqual([])
  })

  test('radial: the core grows to hold its bases; a stack further out clears the ring inside it', () => {
    const p = plan('radial', stacked, [])
    expect(clashes(p)).toEqual([])
    const core = p.ground.find((g) => g.kind === 'ring' && g.label)!
    expect(core.label).toBe('main · release/2.0')
    expect(core.r! * 2).toBeGreaterThan(guess(core.label!, 'label') + 8)
  })

  test('metro: stations at nearby times: no two labels overlap, and no line or join runs through a label', () => {
    const p = plan('metro', stacked, [])
    expect(clashes(p)).toEqual([])
    const tracks = p.ground.filter((g) => g.kind === 'line' || g.kind === 'join')
    expect(tracks.length).toBeGreaterThan(stacked.length)
    for (const g of tracks)
      for (const n of stacked) {
        // A line runs between the names and second lines of the stations on it, and a join ends at its station
        if (g.kind === 'line' ? Math.abs(at(p, n.id).y - points(g.d!)[0]!.y) < 1 : g.at === n.id) continue
        const b = boxOf(p, n.id)
        const hit = points(g.d!).find((q) => q.x > b.x0 + 1 && q.x < b.x1 - 1 && q.y > b.y0 + 1 && q.y < b.y1 - 1)
        expect(hit ? `${g.kind} to ${g.at} through ${n.id}` : '').toBe('')
      }
  })

  test("lanes: a card's name and second line fit inside it", () => {
    const p = plan('lanes', stacked, [])
    for (const n of stacked) {
      const l = p.labels.get(n.id)!
      expect(l.anchor).toBe('start')
      expect(l.x + guess(l.name, 'name')).toBeLessThanOrEqual(p.card.w / 2 - 8)
      expect(l.x + guess(l.sub, 'sub')).toBeLessThanOrEqual(p.card.w / 2 - 8)
    }
    expect(p.labels.get('p0')!.name.endsWith('…')).toBe(true)
    // A lane's name fits before its first card
    for (const g of p.ground.filter((x) => x.kind === 'lane')) expect(g.lx! + guess(g.label!, 'label')).toBeLessThan(Math.min(...stacked.map((n) => at(p, n.id).x - p.card.w / 2)))
  })

  test("islands: no label over another, within an island or across them; an island's name above its nodes", () => {
    const p = plan('islands', stacked, [])
    expect(clashes(p)).toEqual([])
    for (const g of p.ground.filter((x) => x.kind === 'island'))
      for (const n of stacked.filter((x) => x.group === g.label)) expect(boxOf(p, n.id).y0).toBeGreaterThan(g.ly!)
  })

  test('force: settled, no label or marker over another', () => {
    expect(clashes(plan('force', stacked, [{ from: 'p3', to: 's1', kind: 'stack' }, { from: 'p3', to: 's2', kind: 'stack' }, { from: 'p0', to: 'p5', kind: 'mention' }]))).toEqual([])
  })
})

describe('step: the force shape, a tick at a time', () => {
  const box = { x0: -9, y0: -9, x1: 9, y1: 9 }
  const body = (x: number, y = 0): Body => ({ x, y, vx: 0, vy: 0, box })
  const sim = (bodies: Body[], links: [number, number][] = []): Sim => ({ bodies, links: links.map(([a, b]) => [a, b, 1, 110]), alpha: 1, target: 0 })

  test('a link pulls its ends toward its length; nodes with none push each other apart', () => {
    const far = sim([body(0), body(600)], [[0, 1]])
    step(far)
    expect(far.bodies[1]!.x - far.bodies[0]!.x).toBeLessThan(600)
    const near = sim([body(0), body(30)])
    step(near)
    expect(near.bodies[1]!.x - near.bodies[0]!.x).toBeGreaterThan(30)
  })

  test('a held node stays where it is held, and what it links to follows it', () => {
    const s = sim([{ ...body(0), fx: 400, fy: 300 }, body(20)], [[0, 1]])
    s.target = 0.3
    for (let i = 0; i < 200; i++) step(s)
    expect(s.bodies[0]).toMatchObject({ x: 400, y: 300 })
    expect(Math.hypot(s.bodies[1]!.x - 400, s.bodies[1]!.y - 300)).toBeLessThan(250)
  })

  test('it settles: alpha decays below its floor in a few hundred steps, markers apart, around the middle', () => {
    const s = sim(
      Array.from({ length: 40 }, (_, i) => body((i % 7) * 3, Math.floor(i / 7) * 3)),
      Array.from({ length: 30 }, (_, i): [number, number] => [i, (i * 7 + 3) % 40]),
    )
    let n = 0
    for (; !settled(s) && n < 1000; n++) step(s)
    expect(n).toBeLessThan(400)
    const b = s.bodies
    for (let i = 0; i < b.length; i++) for (let j = i + 1; j < b.length; j++) expect(Math.hypot(b[i]!.x - b[j]!.x, b[i]!.y - b[j]!.y)).toBeGreaterThan(18)
    expect(Math.abs(b.reduce((t, q) => t + q.x, 0) / b.length)).toBeLessThan(40)
    expect(Math.abs(b.reduce((t, q) => t + q.y, 0) / b.length)).toBeLessThan(40)
  })
})
