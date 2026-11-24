import { describe, expect, test } from 'bun:test'
import { readdirSync, readFileSync } from 'node:fs'
import { parse, tidy, type Tree } from '../src'
import { t } from './shape'

const samples = `${import.meta.dir}/../samples`

/** The tree with each leader's dots left out: re-padding them is all Tidy may change in a line. */
const words = (tree: Tree) => JSON.parse(JSON.stringify(tree, (_, v) => (v?.kind === 'leader' ? { kind: 'leader' } : v)))

test('Tidy writes the canonical form', () => {
  const messy = t(
    '```text', 'Legend: ① first, ② later', 'Root', '   about the root', '│', '├──  1. fast ... DONE', '│        a note of fast',
    '│   └── child', '└── 2. a_longer_label ...... log line only', '\t└── grandchild', '          its note', '```', '', '', 'Second', '└──',
  )
  expect(tidy(parse(messy))).toBe(t(
    'Legend: ① first · ② later',
    'Root',
    '│     about the root',
    '│',
    '├── 1. fast ............. DONE',
    '│     a note of fast',
    '│   └── child',
    '└── 2. a_longer_label ... log line only',
    '    └── grandchild',
    '          its note',
    '',
    'Second',
    '└──',
    '',
  ))
})

test('a bare root writes no line of its own', () => {
  expect(tidy(parse(t('   a note', '├── a', '└── b')))).toBe(t('│     a note', '├── a', '└── b', ''))
})

describe('gate: parse → Tidy → parse is stable on every sample tree', () => {
  for (const file of readdirSync(samples).filter((f) => f.endsWith('.txt'))) {
    test(file, () => {
      const first = parse(readFileSync(`${samples}/${file}`, 'utf8'))
      const tidied = tidy(first)
      expect(words(parse(tidied))).toEqual(words(first))
      expect(tidy(parse(tidied))).toBe(tidied)
    })
  }
})
