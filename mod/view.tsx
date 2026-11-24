import type { ClientElements, ClientKeyEvent, RenderElement, TextProps } from 'claude-code'
import { count, parse, type Node, type Span } from '../src'
import type { View } from './state'

export const START: View = { depth: 2, flip: [] }

/** One tree block: its fence as written, the key its elements carry, and where code references resolve (terminal only). */
export type Block = { src: string; k: string; cwd?: string }
/** The elements a view draws with: a Client's own, or the hook's table on surfaces without one. */
type Els = Pick<ClientElements, 'Box' | 'Text' | 'Button' | 'Link'>
/** Changes the view's state: applied to the latest state, wherever it is kept. */
export type Act = (fn: (s: View) => View) => void

/** A node with its id (its path of child indexes) and depth. */
type Item = { id: string; node: Node; depth: number; kids: Item[] }
/** One drawn line: a node (its leader padded to `pad`), a note of it, or a gap before it, after its rails. */
type Line = { rails: string; it: Item; pad: number; note?: Span[]; gap?: true }

type Look = Pick<TextProps, 'color' | 'dimColor' | 'italic' | 'weight' | 'mono' | 'underline'>
/** A stretch of a line in one look; a code reference carries where it opens. */
type Run = { text: string; look: Look; href?: string }

/** How each mark looks, in theme keys so it follows the host's theme. */
const LOOK: { [K in Span['kind']]?: Look } = {
  step: { weight: 'bold', mono: true },
  label: { mono: true },
  leader: { dimColor: true, mono: true },
  arrow: { dimColor: true },
  outcome: { color: 'claude' },
  xref: { italic: true },
  aside: { dimColor: true },
  code: { color: 'permission', mono: true },
  coderef: { color: 'ide', underline: true },
  quote: { color: 'planMode' },
  alt: { color: 'claude', weight: 'bold' },
  ref: { mono: true },
}
/** Marker badges ① to ⑳, colored in turn. */
const BADGES = ['ide', 'merged', 'planMode', 'warning', 'claude', 'permission']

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

/** A line's spans as runs of one look each; code references link to their file when `cwd` is known. */
const runs = (spans: Span[], cwd?: string, look: Look = {}): Run[] =>
  spans.flatMap((s): Run[] => {
    const badge = s.kind === 'marker' && { color: BADGES[(s.text.codePointAt(0)! - 0x2460) % BADGES.length], weight: 'bold' as const }
    const l = { ...look, ...LOOK[s.kind], ...badge }
    if ('spans' in s) return runs(s.spans, cwd, l)
    const href = cwd && 'path' in s && s.path ? `file://${s.path.startsWith('/') ? '' : `${cwd}/`}${s.path}` : undefined
    return [{ text: s.text, look: l, ...(href && { href }) }]
  })
const width = (spans: Span[]) => [...runs(spans).map((r) => r.text).join('')].length
/** How far a line's text runs before its leader dots. */
const reach = (spans: Span[]) => {
  const i = spans.findIndex((s) => s.kind === 'leader')
  return i < 0 ? 0 : width(spans.slice(0, i))
}
/** A line's runs split at its code references: groups of text at even places, a link at each odd one. */
const split = (list: Run[]) => {
  const parts: Run[][] = [[]]
  for (const r of list) {
    if (r.href) parts.push([r], [])
    else parts.at(-1)!.push(r)
  }
  return parts
}

/** A line's spans with its leader dots padded so its siblings' descriptions line up, as Tidy pads them. */
const lead = (spans: Span[], pad: number) =>
  spans.map((s): Span => (s.kind === 'leader' ? { kind: 'leader', text: ` ${'.'.repeat(Math.max(3, pad - reach(spans) + 3))} ` } : s))

/** A line's words for the path: code without backticks, leader dots as an ellipsis, cut at a word near 44 characters. */
const short = (spans: Span[]) => {
  const text = runs(spans.map((s) => (s.kind === 'leader' ? { kind: 'text', text: ' … ' } : s))).map((r) => r.text).join('')
  return text.length > 44 ? `${text.slice(0, 44).replace(/\s+\S*$/, '')}…` : text
}

/** The lines a tree shows with its closed lines folded, drawn as Tidy draws them. */
function layout(roots: Item[], open: (it: Item) => boolean): Line[] {
  const out: Line[] = []
  const notes = (it: Item, rail: string) => {
    for (const n of it.node.notes) out.push({ rails: `${rail}     `, it, pad: 0, note: n.spans })
  }
  const walk = (its: Item[], prefix: string) => {
    const pad = Math.max(0, ...its.map((it) => reach(it.node.spans)))
    its.forEach((it, i) => {
      const last = i === its.length - 1
      if (it.node.gap) out.push({ rails: `${prefix}│`, it, pad, gap: true })
      out.push({ rails: prefix + (last ? '└── ' : '├── '), it, pad })
      notes(it, prefix + (last ? ' ' : '│'))
      if (open(it)) walk(it.kids, prefix + (last ? '    ' : '│   '))
    })
  }
  roots.forEach((root, i) => {
    if (i) out.push({ rails: '', it: root, pad: 0, gap: true })
    const bare = !root.node.spans.length
    if (!bare) out.push({ rails: '', it: root, pad: 0 })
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

/** A tree block as an interactive view. */
export function view(els: Els, { src, k, cwd }: Block, s: View, act: Act): RenderElement {
  const { Box, Text, Button, Link } = els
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
  const texts = (list: Run[], look: Look = {}) => list.map((r) => <Text {...r.look} {...look}>{r.text}</Text>)
  const link = (r: Run) => <Link href={r.href!} label={r.text} />

  const row = ({ rails, it, pad, note, gap }: Line) => {
    if (gap) return <Text dimColor mono>{rails || ' '}</Text>
    if (note) {
      return (
        <Box flexDirection="row">
          <Text dimColor mono>{rails}</Text>
          {split(runs(note, cwd)).map((part, i) => (i % 2 ? link(part[0]!) : part.length > 0 && <Text>{texts(part)}</Text>))}
        </Box>
      )
    }
    const kids = it.kids.length > 0
    const closed = kids && !open(it)
    const press = () => act((v) => (kids ? flip({ ...v, sel: it.id }, it.id) : { ...v, sel: it.id }))
    // A line's text between its code references is buttons that select and fold it; the references are links.
    const parts = split(runs(lead(it.node.spans, pad), cwd))
    return (
      <Box flexDirection="row">
        {/* The caret takes the rail's last two columns, so a line's text starts where its siblings' do. */}
        <Text dimColor mono>{kids && rails ? rails.slice(0, -2) : rails}</Text>
        {parts.map((part, i) => {
          const last = i === parts.length - 1
          if (i % 2) return link(part[0]!)
          if (i > 0 && !part.length && !(last && closed)) return null
          return (
            <Button key={i ? `${k}/n:${it.id}:${i}` : `${k}/n:${it.id}`} plain onPress={press}>
              <Text inverse={it === sel}>
                {i === 0 && kids && <Text mono>{closed ? '▸ ' : '▾ '}</Text>}
                {texts(part)}
                {last && closed && <Text dimColor> +{count(it.node)}</Text>}
              </Text>
            </Button>
          )
        })}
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
