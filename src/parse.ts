import { spans, textOf, type Span } from './spans'

export interface Tree { legend: Record<string, string>; roots: Node[] }
export interface Node { spans: Span[]; notes: Note[]; children: Node[]; gap?: Gap; diff?: Diff }
export interface Note { spans: Span[]; diff?: Diff }
/** A blank or rails-only line before a node. */
export interface Gap { diff?: Diff }
/** In a diff tree: an added or a removed line. Unchanged lines have none. */
export type Diff = '+' | '-'

/** A source line as written: what it is, its diff mark, what comes before its text, and the text as spans. */
export interface Line {
  kind: 'root' | 'node' | 'note' | 'gap' | 'legend' | 'fence'
  diff?: Diff
  /** Rails, branch and spaces before the text (tabs read as 4 spaces). */
  rails: string
  spans: Span[]
}

/** A version of the tree: '+' after the change (skips removed lines), '-' before it (skips added ones). */
type View = Diff
type Open = { col: number; text: number; node: Node }

const BRANCH = /^([ │]*)(├──|└──) ?/
const LEGEND = /^Legend:\s*(?=[①-⑳])/

/** Whether a block's text holds a tree: a branch after only │ and spaces, past any diff mark. */
export const isTree = (text: string) => /^[-+ ]?[ │]*[├└]──/m.test(text)

/** Every source line of a block, classified. */
export function lines(src: string): Line[] {
  const out: Line[] = []
  let fence: string | undefined
  for (const raw of src.split(/\r\n?|\n/)) {
    const fenceLine = /^\s*```\s*(\S*)/.exec(raw)
    if (fenceLine) {
      fence = fence === undefined ? fenceLine[1] : undefined
      out.push({ kind: 'fence', rails: '', spans: [{ kind: 'text', text: raw }] })
      continue
    }
    const mark = fence === 'diff' && /^[-+ ]/.test(raw) ? raw[0]! : ''
    const diff = mark === '+' || mark === '-' ? { diff: mark as Diff } : {}
    const line = raw.slice(mark.length).replace(/\t/g, '    ').replace(/ /g, ' ').trimEnd()
    const lead = /^[ │]*/.exec(line)![0]
    const rest = line.slice(lead.length)
    const branch = BRANCH.exec(line)
    const text = branch ? line.slice(branch[0].length).trim() : rest
    if (!rest) out.push({ kind: 'gap', ...diff, rails: line, spans: [] })
    else if (branch) out.push({ kind: 'node', ...diff, rails: line.slice(0, line.length - text.length), spans: spans(text, true) })
    else if (lead) out.push({ kind: 'note', ...diff, rails: lead, spans: spans(text) })
    else out.push({ kind: LEGEND.test(text) ? 'legend' : 'root', ...diff, rails: '', spans: spans(text, true) })
  }
  return out
}

const node = (list: Span[], diff?: Diff): Node => ({ spans: list, notes: [], children: [], ...(diff && { diff }) })

export function parse(src: string): Tree {
  const tree: Tree = { legend: {}, roots: [] }
  const open: Record<View, Open[]> = { '+': [], '-': [] } // per version: its root at column -1, then each open node
  const gaps: { [v in View]?: Gap } = {}
  const start = (n: Node, views: View[]) => {
    tree.roots.push(n)
    for (const v of views) open[v] = [{ col: -1, text: 0, node: n }]
  }

  for (const { kind, diff, rails, spans: list } of lines(src)) {
    const views: View[] = diff ? [diff] : ['+', '-']
    const view = views[0]! // the version a line finds its parent in
    if (kind === 'fence') continue
    if (kind === 'gap') { if (rails || tree.roots.length) gaps[view] = diff ? { diff } : {}; continue }
    if (kind === 'legend') {
      for (const part of textOf(list).replace(LEGEND, '').split(/(?=[①-⑳])/)) {
        const entry = part.replace(/[\s·;,|]+$/, '')
        tree.legend[entry[0]!] = entry.slice(1).trim()
      }
      continue
    }
    if (kind === 'root') {
      start(node(list, diff), views)
      for (const v of views) delete gaps[v]
      continue
    }
    const bare = views.filter((v) => !open[v].length)
    if (bare.length) start(node([]), bare)
    const gap = views.map((v) => gaps[v]).find(Boolean)
    for (const v of views) delete gaps[v]
    if (kind === 'node') {
      const col = rails.search(/[├└]/)
      for (const v of views) while (open[v].at(-1)!.col >= col) open[v].pop()
      const n = node(list, diff)
      if (gap) n.gap = gap
      open[view].at(-1)!.node.children.push(n)
      for (const v of views) open[v].push({ col, text: Math.min(rails.length, col + 4), node: n })
    } else {
      open[view].findLast((o) => o.text <= rails.length)!.node.notes.push({ spans: list, ...(diff && { diff }) })
    }
  }
  return tree
}
