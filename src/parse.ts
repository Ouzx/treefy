import { spans, type Span } from './spans'

export interface Tree { legend: Record<string, string>; roots: Node[] }
export interface Node { spans: Span[]; notes: Note[]; children: Node[]; gap?: Gap; diff?: Diff }
export interface Note { spans: Span[]; diff?: Diff }
/** A blank or rails-only line before a node. */
export interface Gap { diff?: Diff }
/** In a diff tree: an added or a removed line. Unchanged lines have none. */
export type Diff = '+' | '-'

/** A version of the tree: '+' after the change (skips removed lines), '-' before it (skips added ones). */
type View = Diff
type Open = { col: number; text: number; node: Node }

const BRANCH = /^([ │]*)(├──|└──) ?/
const LEGEND = /^Legend:\s*(?=[①-⑳])/

const node = (text: string, diff?: Diff): Node => ({ spans: spans(text, true), notes: [], children: [], ...(diff && { diff }) })

/** Whether a block's text holds a tree: a branch after only │ and spaces, past any diff mark. */
export const isTree = (text: string) => /^[-+ ]?[ │]*[├└]──/m.test(text)

export function parse(src: string): Tree {
  const tree: Tree = { legend: {}, roots: [] }
  const open: Record<View, Open[]> = { '+': [], '-': [] } // per version: its root at column -1, then each open node
  const gaps: { [v in View]?: Gap } = {}
  let fence: string | undefined
  const start = (n: Node, views: View[]) => {
    tree.roots.push(n)
    for (const v of views) open[v] = [{ col: -1, text: 0, node: n }]
  }

  for (const raw of src.split(/\r\n?|\n/)) {
    const fenceLine = /^\s*```\s*(\S*)/.exec(raw)
    if (fenceLine) { fence = fence === undefined ? fenceLine[1] : undefined; continue }
    const mark = fence === 'diff' && /^[-+ ]/.test(raw) ? raw[0]! : ''
    const diff = mark === '+' || mark === '-' ? mark : undefined
    const views: View[] = diff ? [diff] : ['+', '-']
    const view = views[0]! // the version a line finds its parent in
    const line = raw.slice(mark.length).replace(/\t/g, '    ').replace(/ /g, ' ').trimEnd()
    const lead = /^[ │]*/.exec(line)![0]
    const rest = line.slice(lead.length)
    if (!rest) { if (lead || tree.roots.length) gaps[view] = diff ? { diff } : {}; continue }

    const branch = BRANCH.exec(line)
    if (!lead && !branch) {
      const legend = LEGEND.exec(rest)
      if (!legend) {
        start(node(rest, diff), views)
        for (const v of views) delete gaps[v]
        continue
      }
      for (const part of rest.slice(legend[0].length).split(/(?=[①-⑳])/)) {
        const entry = part.replace(/[\s·;,|]+$/, '')
        tree.legend[entry[0]!] = entry.slice(1).trim()
      }
      continue
    }
    const bare = views.filter((v) => !open[v].length)
    if (bare.length) start(node(''), bare)
    const gap = views.map((v) => gaps[v]).find(Boolean)
    for (const v of views) delete gaps[v]
    if (branch) {
      const col = branch[1]!.length
      for (const v of views) while (open[v].at(-1)!.col >= col) open[v].pop()
      const n = node(line.slice(branch[0].length).trim(), diff)
      if (gap) n.gap = gap
      open[view].at(-1)!.node.children.push(n)
      for (const v of views) open[v].push({ col, text: branch[0].length, node: n })
    } else {
      open[view].findLast((o) => o.text <= lead.length)!.node.notes.push({ spans: spans(rest), ...(diff && { diff }) })
    }
  }
  return tree
}
