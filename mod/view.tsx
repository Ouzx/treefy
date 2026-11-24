import type { ClientElements, ClientKeyEvent, RenderElement } from 'claude-code'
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
const items = (src: string) => parse(src).roots.map((r, i) => item(r, `${i}`, 0))

/** The ids of the lines above one, root first. */
const above = (id: string) => {
  const parts = id.split('.')
  return parts.slice(1).map((_, i) => parts.slice(0, i + 1).join('.'))
}

const isOpen = (s: View, id: string) => (id.split('.').length - 1 < s.depth) !== s.flip.includes(id)
const flip = (s: View, id: string): View => ({ ...s, flip: s.flip.includes(id) ? s.flip.filter((x) => x !== id) : [...s.flip, id] })
/** Selects a line and opens every line above it. */
const jump = (s: View, id: string) => above(id).reduce<View>((v, a) => (isOpen(v, a) ? v : flip(v, a)), { ...s, sel: id })

/** A line's words for the path: code without backticks, leader dots as an ellipsis, cut at a word near 44 characters. */
const short = (spans: Span[]): string => {
  const text = spans.map((s) => (s.kind === 'leader' ? ' … ' : 'spans' in s ? short(s.spans) : s.text)).join('')
  return text.length > 44 ? `${text.slice(0, 44).replace(/\s+\S*$/, '')}…` : text
}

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

/** What a key does to the view, where a Client passes keys: ↑ ↓ Home End move, ← → fold, Enter opens or closes. */
export function keys(src: string, s: View, key: ClientKeyEvent): View {
  const list = layout(items(src), (it) => isOpen(s, it.id)).flatMap((l) => (l.note || l.gap ? [] : [l.it]))
  const cur = list.findIndex((it) => it.id === s.sel)
  const it = list[cur]
  const go = (i: number) => ({ ...s, sel: list[Math.max(0, Math.min(list.length - 1, i))]?.id })
  switch (key.key) {
    case 'down':
      return go(cur + 1)
    case 'up':
      return go(cur - 1)
    case 'home':
      return go(0)
    case 'end':
      return go(list.length - 1)
    case 'right':
      return !it ? go(0) : !it.kids.length ? s : isOpen(s, it.id) ? go(cur + 1) : flip(s, it.id)
    case 'left': {
      if (it?.kids.length && isOpen(s, it.id)) return flip(s, it.id)
      const up = it && list.find((x) => x.id === above(it.id).at(-1))
      return up ? { ...s, sel: up.id } : s
    }
    case 'return':
      return it?.kids.length ? flip(s, it.id) : s
  }
  return s
}

/** A tree block as an interactive view; `k` keys its elements apart from other blocks'. */
export function view(els: Els, src: string, s: View, act: Act, k: string): RenderElement {
  const { Box, Text, Button } = els
  const roots = items(src)
  const byId = new Map<string, Item>()
  const index = (it: Item): void => {
    byId.set(it.id, it)
    it.kids.forEach(index)
  }
  roots.forEach(index)
  const open = (it: Item) => isOpen(s, it.id)
  const sel = s.sel === undefined ? undefined : byId.get(s.sel)
  const path = sel ? [...above(sel.id), sel.id].map((id) => byId.get(id)!).filter((it) => it.node.spans.length) : []

  const row = ({ rails, it, note, gap }: Line) => {
    if (gap) return <Text dimColor>{rails || ' '}</Text>
    const kids = it.kids.length > 0
    return (
      <Box flexDirection="row">
        <Text dimColor>{rails}</Text>
        {note ? (
          <Text>{textOf(note)}</Text>
        ) : (
          <Button key={`${k}/n:${it.id}`} plain onPress={() => act((v) => (kids ? flip({ ...v, sel: it.id }, it.id) : { ...v, sel: it.id }))}>
            <Text inverse={it === sel}>
              {kids && <Text dimColor>{open(it) ? '▾ ' : '▸ '}</Text>}
              {textOf(it.node.spans)}
              {kids && !open(it) && <Text dimColor> +{count(it.node)}</Text>}
            </Text>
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
      {path.length > 0 && (
        <Box flexDirection="row" flexWrap="wrap">
          {path.map((it, i) => [
            i > 0 && <Text dimColor> › </Text>,
            <Button key={`${k}/p:${it.id}`} plain onPress={() => act((v) => jump(v, it.id))}>
              <Text weight={it.id === s.sel ? 'bold' : undefined}>{short(it.node.spans)}</Text>
            </Button>,
          ])}
        </Box>
      )}
      {layout(roots, open).map(row)}
    </Box>
  )
}
