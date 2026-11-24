import type { ClientElements, RenderElement } from 'claude-code'
import { count, parse, textOf, type Node, type Span } from '../src'
import type { View } from './state'

export const START: View = { depth: 2, flip: [] }

/** The elements a view draws with: a Client's own, or the hook's table on surfaces without one. */
type Els = Pick<ClientElements, 'Box' | 'Text' | 'Button'>
/** Changes the view's state: applied to the latest state, wherever it is kept. */
export type Act = (fn: (s: View) => View) => void

/** A node with its id (its path of child indexes) and depth. */
type Item = { id: string; node: Node; depth: number; kids: Item[] }
/** One drawn line: a node, a note of it, or a gap before it, after the rails that lead to it. */
type Line = { rails: string; it: Item; note?: Span[]; gap?: true }

const DEPTHS = [['1', 1], ['2', 2], ['3', 3], ['All', 99]] as const

const item = (node: Node, id: string, depth: number): Item => ({
  id,
  node,
  depth,
  kids: node.children.map((c, i) => item(c, `${id}.${i}`, depth + 1)),
})

/** The lines a tree shows with its closed lines folded, drawn as Tidy draws them. */
function layout(roots: Item[], open: (it: Item) => boolean): Line[] {
  const out: Line[] = []
  const notes = (it: Item, rail: string) => {
    for (const n of it.node.notes) out.push({ rails: `${rail}     `, it, note: n.spans })
  }
  const walk = (its: Item[], prefix: string) =>
    its.forEach((it, i) => {
      const last = i === its.length - 1
      if (it.node.gap) out.push({ rails: `${prefix}│`, it, gap: true })
      out.push({ rails: prefix + (last ? '└── ' : '├── '), it })
      notes(it, prefix + (last ? ' ' : '│'))
      if (open(it)) walk(it.kids, prefix + (last ? '    ' : '│   '))
    })
  roots.forEach((root, i) => {
    if (i) out.push({ rails: '', it: root, gap: true })
    const bare = !root.node.spans.length
    if (!bare) out.push({ rails: '', it: root })
    notes(root, root.kids.length && open(root) ? '│' : ' ')
    if (bare || open(root)) walk(root.kids, '')
  })
  return out
}

/** A tree block as an interactive view; `k` keys its elements apart from other blocks'. */
export function view(els: Els, src: string, s: View, act: Act, k: string): RenderElement {
  const { Box, Text, Button } = els
  const roots = parse(src).roots.map((r, i) => item(r, `${i}`, 0))
  const open = (it: Item) => (it.depth < s.depth) !== s.flip.includes(it.id)
  const toggle = (id: string) => act((v) => ({ ...v, flip: v.flip.includes(id) ? v.flip.filter((x) => x !== id) : [...v.flip, id] }))

  const row = ({ rails, it, note, gap }: Line) => {
    if (gap) return <Text dimColor>{rails || ' '}</Text>
    const kids = it.kids.length > 0
    return (
      <Box flexDirection="row">
        <Text dimColor>{rails}</Text>
        {note ? (
          <Text>{textOf(note)}</Text>
        ) : (
          <Button key={`${k}/n:${it.id}`} plain onPress={() => toggle(it.id)}>
            {kids && <Text dimColor>{open(it) ? '▾ ' : '▸ '}</Text>}
            {textOf(it.node.spans)}
            {kids && !open(it) && <Text dimColor> +{count(it.node)}</Text>}
          </Button>
        )}
      </Box>
    )
  }

  return (
    <Box flexDirection="column">
      <Box flexDirection="row" gap={1}>
        <Text dimColor>Open to</Text>
        {DEPTHS.map(([label, depth]) => (
          <Button key={`${k}/open:${label}`} plain onPress={() => act((v) => ({ ...v, depth, flip: [] }))}>
            <Text weight={s.depth === depth ? 'bold' : undefined}>{label}</Text>
          </Button>
        ))}
      </Box>
      {layout(roots, open).map(row)}
    </Box>
  )
}
