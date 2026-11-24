import { describe, expect, test } from 'bun:test'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { docDiff, label, nodes, parse, treeDoc } from '../src'
import { spans } from '../src/spans'
import { t } from './shape'

const FLOW = t('```text', 'Upload job', '├── 1. pick the batch → `nextBatch()`', '└── 2. send it ... one upload', '    └── ② failed → alert ← see [[retry]]', '```')

describe('a tree doc: a title, then a tree, then a section for each node that needs more words', () => {
  test('the first block after the title is the tree; each ## heading after it opens a section', () => {
    const doc = treeDoc(t('# Uploads', '', FLOW, '', '## pick the batch', '', 'The fast pool first.', '', '## send it', 'Up to 5 at once.', ''))
    expect(doc).toEqual({
      title: 'Uploads',
      tree: FLOW,
      sections: [
        { heading: 'pick the batch', body: 'The fast pool first.' },
        { heading: 'send it', body: 'Up to 5 at once.' },
      ],
    })
  })

  test('a deeper heading, and a ## line inside a fence, stay in the section', () => {
    const body = t('### Why', 'Slots run out.', '', '```md', '## not a section', '```')
    expect(treeDoc(t('# Uploads', FLOW, '## send it ##', body))?.sections).toEqual([{ heading: 'send it', body }])
  })

  test('words between the tree and the first section belong to the root, as a section with no heading', () => {
    expect(treeDoc(t('# Uploads', FLOW, '', 'Runs every night.', '', '## send it', 'b'))?.sections).toEqual([
      { heading: '', body: 'Runs every night.' },
      { heading: 'send it', body: 'b' },
    ])
  })

  test('no title, words before the tree, or a first block that is not a tree: not a tree doc', () => {
    expect(treeDoc(FLOW)).toBeUndefined()
    expect(treeDoc(t('# Uploads', 'How uploads work.', FLOW))).toBeUndefined()
    expect(treeDoc(t('# Uploads', '```ts', 'const a = 1', '```', FLOW))).toBeUndefined()
    expect(treeDoc(t('## Uploads', FLOW))).toBeUndefined()
    expect(treeDoc('')).toBeUndefined()
  })

  test('CRLF reads as LF', () => {
    expect(treeDoc(t('# Uploads', FLOW, '## send it', 'b').replace(/\n/g, '\r\n'))?.sections).toEqual([{ heading: 'send it', body: 'b' }])
  })
})

describe("a node's label, which its section's heading gives", () => {
  const all = nodes(parse(t('Root ① (an aside)', '├── 1. pick  the `batch` → fast pool ← see 2.', '├── ② slow_tier ...... when full', '└── → landed')))
  test('its words before leader dots, an arrow or a cross-link; no step number, markers or asides, spaces collapsed', () => {
    expect(all.map(([, n]) => label(n))).toEqual(['Root', 'pick the `batch`', 'slow_tier', ''])
  })

  test('nodes walk top to bottom, each with its id: the root index, then child indexes', () => {
    expect(all.map(([id]) => id)).toEqual(['0', '0.0', '0.1', '0.2'])
  })
})

describe('wikilinks: [[doc]] or [[doc#node label]] links another tree doc', () => {
  test('a wikilink is its own span, and nothing marks inside it', () => {
    expect(spans('retry ← see [[retry rules]]')).toEqual([
      { kind: 'text', text: 'retry' },
      { kind: 'xref', spans: [{ kind: 'arrow', text: ' ← ' }, { kind: 'text', text: 'see ' }, { kind: 'wikilink', text: '[[retry rules]]', doc: 'retry rules' }] },
    ])
    expect(spans('[[backup#send it → now]] and `[[code]]`')).toEqual([
      { kind: 'wikilink', text: '[[backup#send it → now]]', doc: 'backup', node: 'send it → now' },
      { kind: 'text', text: ' and ' },
      { kind: 'code', text: '[[code]]' },
    ])
  })
})

describe('docDiff: the tree diff, and each section added, removed or changed, tied to its node', () => {
  const tree = (...kids: string[]) => t('```text', 'Upload job', ...kids, '```')
  const send = ['├── 2. send it ... one upload', '│   └── ② failed → alert ← see [[retry]]']
  const before = treeDoc(t('# Uploads', tree('├── 1. pick the batch → `nextBatch()`', ...send, '└── old step'),
    '', 'Nightly.', '## pick the batch', 'Fast pool.', '## send it', 'One upload.', 'Then wait.', '## old step', 'Gone.'))!
  const after = treeDoc(t('# Uploads', tree(...send, '└── 3. log it'),
    '', 'Nightly.', '## send it', 'One upload.', 'Then log.', '## log it', 'A line per batch.', '## pick the batch', 'Fast pool.'))!

  test('the tree as Diff draws it; sections in order, each with its node in the diff tree and its lines marked', () => {
    const d = docDiff(before, after)
    expect(d.tree).toBe(t(
      '```diff', ' Upload job', '-├── 1. pick the batch → `nextBatch()`', ' ├── 2. send it ... one upload', ' │   └── ② failed → alert ← see [[retry]]',
      '-└── old step', '+└── 3. log it', '```', '',
    ))
    expect(d.sections).toEqual([
      { heading: '', node: '0', lines: [' Nightly.'] },
      { heading: 'pick the batch', node: '0.0', change: '-', lines: ['-Fast pool.'] },
      { heading: 'send it', node: '0.1', change: '~', lines: [' One upload.', '-Then wait.', '+Then log.'] },
      { heading: 'old step', node: '0.2', change: '-', lines: ['-Gone.'] },
      { heading: 'log it', node: '0.3', change: '+', lines: ['+A line per batch.'] },
      // Its node was removed: an added section finds its node among the lines after the change
      { heading: 'pick the batch', change: '+', lines: ['+Fast pool.'] },
    ])
  })

  test('a doc added or deleted: every section added or removed', () => {
    expect(docDiff(undefined, before).sections.map((s) => [s.change, s.node])).toEqual([['+', '0'], ['+', '0.0'], ['+', '0.1'], ['+', '0.2']])
    expect(docDiff(before, undefined).sections.map((s) => [s.change, s.node])).toEqual([['-', '0'], ['-', '0.0'], ['-', '0.1'], ['-', '0.2']])
  })
})

test("treefy's own flows are tree docs: every section names a node, and every code reference names a file", () => {
  const dir = `${import.meta.dir}/../docs`
  const files = readdirSync(dir).filter((f) => f.endsWith('.md'))
  expect(files.length).toBeGreaterThan(0)
  for (const file of files) {
    const doc = treeDoc(readFileSync(`${dir}/${file}`, 'utf8'))
    expect({ file, doc: !!doc }).toEqual({ file, doc: true })
    const labels = nodes(parse(doc!.tree)).map(([, n]) => label(n))
    for (const s of doc!.sections) expect({ file, heading: s.heading, named: s.heading === '' || labels.includes(s.heading) }).toEqual({ file, heading: s.heading, named: true })
    const paths = [...readFileSync(`${dir}/${file}`, 'utf8').matchAll(/`?([\w./-]+\.[a-z]+)[#:][\w.$]+`?/g)].map((m) => m[1]!)
    for (const path of paths) expect({ file, path, exists: existsSync(`${import.meta.dir}/../${path}`) }).toEqual({ file, path, exists: true })
  }
})
