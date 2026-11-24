import type { Node } from './parse'
import type { Span } from './spans'

/** What every viewer computes the same way: counts, markers, search and changes. */

const own = (n: Node) => [n.spans, ...n.notes.map((x) => x.spans)]
const plain = (list: Span[]): string => list.map((s) => ('spans' in s ? plain(s.spans) : s.text)).join('')
const found = (list: Span[]): string[] => list.flatMap((s) => ('spans' in s ? found(s.spans) : s.kind === 'marker' ? [s.text] : []))

/** How many lines a closed line holds: every node under it. */
export const count = (n: Node): number => n.children.reduce((sum, c) => sum + 1 + count(c), 0)

/** The markers on a node's line and its notes, each once. */
export const markers = (n: Node) => [...new Set(own(n).flatMap(found))]

/** Whether a search query is on a node's line or one of its notes: code without backticks, any case. */
export const matches = (n: Node, query: string) => own(n).map(plain).join('\n').toLowerCase().includes(query.toLowerCase())

/** In a diff tree: whether a line inside the node, below its own line, was added or removed. */
export const changed = (n: Node): boolean =>
  n.notes.some((x) => x.diff) || n.children.some((c) => !!c.diff || !!c.gap?.diff || changed(c))
