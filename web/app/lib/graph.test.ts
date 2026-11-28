import { describe, expect, test } from 'bun:test'
import { plan, type GEdge, type GNode } from './graph'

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

  test("islands: each group an island, its nodes inside it", () => {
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
})
