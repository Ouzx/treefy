import { label, nodes, parse, textOf, type Diff, type Node, type Span, type Tree } from '../../../src'

/** A node with its id (root index, then child indexes joined by dots), its depth and its children. */
export interface Item {
  id: string
  node: Node
  depth: number
  kids: Item[]
}

export const item = (node: Node, id: string, depth: number): Item => ({
  id,
  node,
  depth,
  kids: node.children.map((c, i) => item(c, `${id}.${i}`, depth + 1)),
})

/** One drawn line: its rails, the node it belongs to, its siblings' leader width, and what it is. */
interface Line {
  rails: string
  it: Item
  pad: number
  note?: Span[]
  gap?: true
  diff?: Diff
}

/** The characters a span list draws: code without its backticks, a wikilink by its words. */
const drawn = (spans: Span[]): number =>
  spans.reduce((n, s) => n + ('spans' in s ? drawn(s.spans) : s.kind === 'wikilink' ? [...(s.display ?? s.doc)].length : [...s.text].length), 0)

/** How far a line's text runs before its leader dots. */
const reach = (spans: Span[]) => {
  const i = spans.findIndex((s) => s.kind === 'leader')
  return i < 0 ? 0 : drawn(spans.slice(0, i))
}

/** A line's spans with its leader dots padded so its siblings' descriptions line up, as Tidy pads them. */
export const lead = (spans: Span[], pad: number) =>
  spans.map((s): Span => (s.kind === 'leader' ? { kind: 'leader', text: ` ${'.'.repeat(Math.max(3, pad - reach(spans) + 3))} ` } : s))

/** The lines a tree draws, closed nodes folded, drawn as Tidy draws them (the mod's layout). */
function layout(roots: Item[], open: (it: Item) => boolean): Line[] {
  const out: Line[] = []
  const notes = (it: Item, rail: string) => {
    for (const n of it.node.notes) out.push({ rails: `${rail}     `, it, pad: 0, note: n.spans, diff: n.diff })
  }
  const walk = (kids: Item[], prefix: string) => {
    const pad = Math.max(0, ...kids.map((it) => reach(it.node.spans)))
    kids.forEach((it, i) => {
      const last = i === kids.length - 1
      if (it.node.gap) out.push({ rails: `${prefix}│`, it, pad, gap: true, diff: it.node.gap.diff })
      out.push({ rails: prefix + (last ? '└── ' : '├── '), it, pad, diff: it.node.diff })
      notes(it, prefix + (last ? ' ' : '│'))
      if (open(it)) walk(it.kids, prefix + (last ? '    ' : '│   '))
    })
  }
  roots.forEach((root, i) => {
    if (i) out.push({ rails: '', it: root, pad: 0, gap: true })
    const bare = !root.node.spans.length
    if (!bare) out.push({ rails: '', it: root, pad: 0, diff: root.node.diff })
    notes(root, root.kids.length && open(root) ? '│' : ' ')
    if (bare || open(root)) walk(root.kids, '')
  })
  return out
}

/** A row the UI draws. */
export interface Row {
  key: string
  id: string
  kind: 'node' | 'note' | 'gap'
  rails: string
  spans: Span[]
  diff?: Diff
  kids: boolean
  open: boolean
}

/** A tree's rows, with the nodes in `closed` folded. */
export function rows(tree: Tree, closed: ReadonlySet<string> = new Set()): Row[] {
  const roots = tree.roots.map((n, i) => item(n, `${i}`, 0))
  let n = 0
  return layout(roots, (it) => !closed.has(it.id)).map((l) => ({
    key: `${l.it.id}|${l.gap ? 'g' : l.note ? `n${n++}` : 'x'}`,
    id: l.it.id,
    kind: l.gap ? 'gap' : l.note ? 'note' : 'node',
    rails: l.rails,
    spans: l.note ?? lead(l.it.node.spans, l.pad),
    diff: l.diff,
    kids: l.it.kids.length > 0,
    open: !closed.has(l.it.id),
  }))
}

/** A node's name: its label, else its whole text. */
export const named = (n: Node) => label(n) || textOf(n.spans).trim()

/** A parsed tree with every node by id, and each node's name. */
export function model(src: string) {
  const tree = parse(src)
  const list = nodes(tree)
  return { tree, byId: new Map(list), names: new Map(list.map(([id, n]) => [id, named(n)])), order: list.map(([id]) => id) }
}
export type TreeModel = ReturnType<typeof model>

/** Whether a node's own line, a note or its gap changed. */
export const touched = (n: Node) => !!n.diff || n.notes.some((x) => !!x.diff) || !!n.gap?.diff

/** The ids above a node, the root first. */
export const ancestors = (id: string) => {
  const parts = id.split('.')
  return parts.slice(1).map((_, i) => parts.slice(0, i + 1).join('.'))
}

/** Every code place a node names: on its line and its notes. */
export function places(n: Node) {
  const out: { path: string; line?: number; symbol?: string; text: string }[] = []
  const walk = (list: Span[]) => {
    for (const s of list) {
      if ('spans' in s) walk(s.spans)
      else if ((s.kind === 'coderef' || s.kind === 'code') && s.path) out.push({ path: s.path, line: s.line, symbol: s.symbol, text: s.text })
    }
  }
  walk(n.spans)
  for (const note of n.notes) walk(note.spans)
  return out
}

/** Every wikilink a node's text holds, with what it opens. */
export function links(n: Node) {
  const out: { doc: string; node?: string; display?: string }[] = []
  const walk = (list: Span[]) => {
    for (const s of list) {
      if ('spans' in s) walk(s.spans)
      else if (s.kind === 'wikilink') out.push({ doc: s.doc, node: s.node, display: s.display })
    }
  }
  walk(n.spans)
  for (const note of n.notes) walk(note.spans)
  return out
}
