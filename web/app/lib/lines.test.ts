import { describe, expect, test } from 'bun:test'
import { pin, positions } from './lines'

describe('positions: where each line of a hunk sits after the change', () => {
  test('a line on both sides or added is its own line; a removed one is the line it was removed before', () => {
    expect(positions([' a', '-b', '+B', ' c', '-d'], 5)).toEqual([5, 6, 6, 7, 8])
  })

  test('a hunk that only removes sits after the line before it, and never before line 1', () => {
    expect(positions(['-a', '-b'], 4)).toEqual([4, 4])
    expect(positions(['-a'], 0)).toEqual([1])
  })
})

describe('pin: the places the next note points at, after lines of a file are picked', () => {
  test('a drag or a click is a place of its own, first to last whichever way it went', () => {
    expect(pin([], 'src/a.ts', 9, 4, false)).toEqual([{ file: 'src/a.ts', lines: [4, 9] }])
    expect(pin([{ doc: 'docs/a.md' }], 'src/a.ts', 3, 3, false)).toEqual([{ doc: 'docs/a.md' }, { file: 'src/a.ts', lines: [3, 3] }])
  })

  test('the same lines picked twice are one place', () => {
    expect(pin([{ file: 'src/a.ts', lines: [4, 9] }], 'src/a.ts', 9, 4, false)).toEqual([{ file: 'src/a.ts', lines: [4, 9] }])
  })

  test("shift takes the lines from the place picked last in that file to these, the way GitHub's shift-click does", () => {
    expect(pin([{ file: 'src/a.ts', lines: [4, 4] }], 'src/a.ts', 12, 12, true)).toEqual([{ file: 'src/a.ts', lines: [4, 12] }])
    expect(pin([{ file: 'src/a.ts', lines: [4, 6] }], 'src/a.ts', 2, 2, true)).toEqual([{ file: 'src/a.ts', lines: [2, 4] }])
  })

  test('shift with no lines of that file picked last starts a place, as does a place that quotes words', () => {
    expect(pin([{ file: 'src/b.ts', lines: [4, 4] }], 'src/a.ts', 7, 7, true)).toEqual([{ file: 'src/b.ts', lines: [4, 4] }, { file: 'src/a.ts', lines: [7, 7] }])
    expect(pin([{ file: 'src/a.ts', lines: [4, 4], quote: 'x' }], 'src/a.ts', 7, 7, true)).toEqual([{ file: 'src/a.ts', lines: [4, 4], quote: 'x' }, { file: 'src/a.ts', lines: [7, 7] }])
  })
})
