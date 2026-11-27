import { describe, expect, test } from 'bun:test'
import { paint, tokens } from './highlight'

describe('tokens: code highlighted as a block, a line at a time', () => {
  test('each line is its tokens, their text the line, their color in both themes', () => {
    const lines = tokens('a.ts', 'const a = 1\n/* two\nlines */')
    expect(lines.map((l) => l.map((t) => t.text).join(''))).toEqual(['const a = 1', '/* two', 'lines */'])
    expect(lines[0]![0]!.style).toMatch(/^color:light-dark\(/)
    // A comment's second line is still a comment: the block is read whole
    expect(lines[2]![0]!.style).toBe(lines[1]![0]!.style)
  })

  test('a file no language fits is plain text', () => {
    expect(tokens('notes.unknown', 'a <b>')).toEqual([[{ text: 'a <b>' }]])
  })
})

describe('paint: a line of tokens as HTML, its changed words marked', () => {
  test('a mark inside a token cuts it', () => {
    expect(paint([{ text: 'const a = 1', style: 'color:x' }], [[6, 7]])).toBe('<span style="color:x">const </span><span style="color:x" class="wd">a</span><span style="color:x"> = 1</span>')
  })

  test('plain text is escaped, and marked without a style', () => {
    expect(paint([{ text: 'a <b>' }], [[2, 5]])).toBe('a <span class="wd">&lt;b&gt;</span>')
  })
})
