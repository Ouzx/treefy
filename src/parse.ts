import { spans, type Span } from './spans'

export interface Tree { legend: Record<string, string>; roots: Node[] }
export interface Node { spans: Span[]; notes: Note[]; children: Node[]; gap?: Gap }
export interface Note { spans: Span[] }
/** A blank or rails-only line before a node. */
export interface Gap {}

type Open = { col: number; text: number; node: Node }

const BRANCH = /^([ │]*)(├──|└──) ?/
const LEGEND = /^Legend:\s*(?=[①-⑳])/

const node = (text: string): Node => ({ spans: spans(text, true), notes: [], children: [] })

export function parse(src: string): Tree {
  const tree: Tree = { legend: {}, roots: [] }
  let open: Open[] = [] // the root first, at column -1, then each open node
  let gap: Gap | undefined
  const root = (n: Node) => { tree.roots.push(n); open = [{ col: -1, text: 0, node: n }] }

  for (const raw of src.split(/\r\n?|\n/)) {
    if (/^\s*```/.test(raw)) continue
    const line = raw.replace(/\t/g, '    ').replace(/ /g, ' ').trimEnd()
    const lead = /^[ │]*/.exec(line)![0]
    const rest = line.slice(lead.length)
    if (!rest) { if (lead || tree.roots.length) gap = {}; continue }

    const branch = BRANCH.exec(line)
    if (branch) {
      if (!open.length) root(node(''))
      const col = branch[1].length
      while (open.at(-1)!.col >= col) open.pop()
      const n = node(line.slice(branch[0].length).trim())
      if (gap) n.gap = gap
      gap = undefined
      open.at(-1)!.node.children.push(n)
      open.push({ col, text: branch[0].length, node: n })
      continue
    }
    if (!lead) {
      const legend = LEGEND.exec(rest)
      if (!legend) { root(node(rest)); gap = undefined; continue }
      for (const part of rest.slice(legend[0].length).split(/(?=[①-⑳])/)) {
        const entry = part.replace(/[\s·;,|]+$/, '')
        tree.legend[entry[0]!] = entry.slice(1).trim()
      }
      continue
    }
    if (!open.length) root(node(''))
    open.findLast((o) => o.text <= lead.length)!.node.notes.push({ spans: spans(rest) })
    gap = undefined
  }
  return tree
}
