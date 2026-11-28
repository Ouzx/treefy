import { describe, expect, test } from 'bun:test'
import type { Pr } from '../types'
import { stackOf } from './prs'

const pr = (id: string, more: Partial<Pr> = {}): Pr => ({ id, title: id, state: 'open', base: 'main', head: id, created: '2026-11-20T10:00:00Z', additions: 1, deletions: 0, files: [], mentions: [], entry: `branch:${id}`, ...more })

describe('stackOf: the stack a branch here sits in, from the bottom up', () => {
  // main ← a ← b ← c, and d also on b, opened later; e alone
  const prs = [
    pr('a'),
    pr('b', { base: 'a', parent: 'a' }),
    pr('c', { base: 'b', parent: 'b', created: '2026-11-21T10:00:00Z' }),
    pr('d', { base: 'b', parent: 'b', created: '2026-11-22T10:00:00Z' }),
    pr('e'),
  ]
  const ids = (entry: string) => stackOf(prs, entry)?.map((p) => p.id)

  test('the ones under it, it, then up the one stacked on it, the first opened when two are', () => {
    expect(ids('branch:a')).toEqual(['a', 'b', 'c'])
    expect(ids('branch:b')).toEqual(['a', 'b', 'c'])
    expect(ids('branch:c')).toEqual(['a', 'b', 'c'])
    expect(ids('branch:d')).toEqual(['a', 'b', 'd'])
  })

  test('none for a branch alone, or one the graph has no PR or branch for', () => {
    expect(ids('branch:e')).toBeUndefined()
    expect(ids('branch:nope')).toBeUndefined()
    expect(ids('worktree:/x')).toBeUndefined()
  })

  test('one still open goes on before one merged or closed', () => {
    const list = [pr('a'), pr('b', { base: 'a', parent: 'a', state: 'closed' }), pr('c', { base: 'a', parent: 'a', created: '2026-11-23T10:00:00Z' })]
    expect(stackOf(list, 'branch:a')?.map((p) => p.id)).toEqual(['a', 'c'])
  })
})
