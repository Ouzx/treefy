import { describe, expect, test } from 'bun:test'
import { cycle, outlineOf, read, remember, type Recent } from './box'

describe('the box reads a query by its prefix', () => {
  test('> commands, @ symbols in the open file, # symbols anywhere, : a line, ? the prefixes, a number a PR, else everything', () => {
    expect(read('')).toEqual({ scope: 'all', text: '' })
    expect(read('review')).toEqual({ scope: 'all', text: 'review' })
    expect(read('>theme')).toEqual({ scope: 'commands', text: 'theme' })
    expect(read(' > theme ')).toEqual({ scope: 'commands', text: 'theme' })
    expect(read('@run')).toEqual({ scope: 'file', text: 'run' })
    expect(read('#symbolLines')).toEqual({ scope: 'symbols', text: 'symbolLines' })
    expect(read(':42')).toEqual({ scope: 'line', text: '42' })
    expect(read('?')).toEqual({ scope: 'help', text: '' })
    expect(read('128')).toEqual({ scope: 'pr', text: '128' })
    expect(read(' 7 ')).toEqual({ scope: 'pr', text: '7' })
    expect(read('12a')).toEqual({ scope: 'all', text: '12a' })
  })

  test('Tab cycles the scope and Shift+Tab goes back, keeping what was typed', () => {
    expect(['run', '>run', '@run', '#run', ':run'].map((q) => cycle(q))).toEqual(['>run', '@run', '#run', ':run', 'run'])
    expect(cycle('run', true)).toBe(':run')
    expect(cycle('>', true)).toBe('')
    expect(cycle('42')).toBe('>42')
    expect(cycle('?')).toBe('>')
  })

  test('recents: the newest first, each once, at most eight', () => {
    const at = (label: string): Recent => ({ group: 'Files', label })
    let list: Recent[] = []
    for (const l of ['a', 'b', 'c', 'a']) list = remember(list, at(l))
    expect(list.map((r) => r.label)).toEqual(['a', 'c', 'b'])
    for (let i = 0; i < 10; i++) list = remember(list, at(`f${i}`))
    expect(list.map((r) => r.label)).toEqual(['f9', 'f8', 'f7', 'f6', 'f5', 'f4', 'f3', 'f2'])
    expect(remember([{ group: 'Commands', label: 'a' }], at('a'))).toHaveLength(2)
  })
})

describe("a file's outline", () => {
  test("code: the core's symbols; Markdown: its headings, each to the next of its level or above, none inside a fence", () => {
    expect(outlineOf('src/job.ts', 'export function send() {\n  return 1\n}\n').map((s) => [s.path, s.line, s.end, s.kind])).toEqual([['send', 1, 3, 'function']])
    const md = ['# Tool', '', 'Intro.', '## Install', 'run it', '```sh', '# not a heading', '```', '### Linux', 'apt', '## Use', 'go'].join('\n')
    expect(outlineOf('README.md', md).map((s) => [s.name, s.line, s.end, s.depth])).toEqual([['Tool', 1, 12, 0], ['Install', 4, 10, 1], ['Linux', 9, 10, 2], ['Use', 11, 12, 1]])
  })
})
