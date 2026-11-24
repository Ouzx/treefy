import type { Node } from './parse'
import type { Span } from './spans'

export type Wikilink = Extract<Span, { kind: 'wikilink' }>

/** The wikilinks in spans; `xref` false leaves out the ones in a cross-link (after ←). */
const find = (list: Span[], xref: boolean): Wikilink[] =>
  list.flatMap((s) => (s.kind === 'wikilink' ? [s] : !('spans' in s) || (s.kind === 'xref' && !xref) ? [] : find(s.spans, xref)))

/** Every wikilink on a node's line and its notes. */
export const wikilinks = (n: Node) => [n.spans, ...n.notes.map((x) => x.spans)].flatMap((list) => find(list, true))

/** The wikilinks a node attaches: on its line and its notes, except in a cross-link, after ←, where a link stays a plain link. */
export const attached = (n: Node) => [n.spans, ...n.notes.map((x) => x.spans)].flatMap((list) => find(list, false))

/**
 * The tree doc a link names among these paths: its path from the linking doc's repo (`base`, a submodule's path with a slash)
 * or from the top, with or without `.md`; else the one doc whose path ends with it.
 */
export function resolveLink(docs: readonly string[], link: string, base = ''): string | undefined {
  const p = link.replace(/^\.?\//, '').replace(/\.md$/i, '')
  const exact = [`${base}${p}.md`, `${p}.md`].find((x) => docs.includes(x))
  if (exact) return exact
  const ends = docs.filter((d) => d.endsWith(`/${p}.md`))
  return ends.length === 1 ? ends[0] : undefined
}

/**
 * The root tree doc, the top the whole app is navigated from, given each doc's links and the ones that attach. A link to a doc
 * from one it reaches itself is a link back (`← see [[docs/index]]`, or one written without the ←): it neither attaches nor enters.
 * 1. `keep` (the root before a change) while no other doc attaches it;
 * 2. else `index.md`, then `docs/index.md`, while no other doc attaches it;
 * 3. else, among the docs no other doc attaches (every doc when each is attached): one no other tree links into first; then the one
 *    whose attaching links reach the most docs; then the one most docs link back to; then one no other doc links to; then the
 *    shallowest, then by path.
 */
export function rootOf(links: ReadonlyMap<string, readonly string[]>, attach: ReadonlyMap<string, readonly string[]> = links, keep?: string): string | undefined {
  const down = new Map<string, Set<string>>()
  const below = (d: string) => down.get(d) ?? down.set(d, reach(d, attach)).get(d)!
  const around = new Map<string, Set<string>>()
  const near = (d: string) => around.get(d) ?? around.set(d, reach(d, links)).get(d)!
  /** The docs that link to `d` from elsewhere, and the ones that link back to it, from docs it reaches itself. */
  const into = (g: ReadonlyMap<string, readonly string[]>, d: string, own: Set<string>) =>
    [...g].filter(([from, to]) => from !== d && to.includes(d)).map(([from]) => [from, own.has(from)] as const)
  const attached = (d: string) => into(attach, d, below(d)).some(([, back]) => !back)
  const top = (d?: string): d is string => d !== undefined && links.has(d) && !attached(d)
  if (top(keep)) return keep
  const named = ['index.md', 'docs/index.md'].find(top)
  if (named) return named
  const tops = [...links.keys()].filter(top)
  const ranked = (tops.length ? tops : [...links.keys()]).map((d) => {
    const linkers = into(links, d, near(d))
    const entered = linkers.some(([, back]) => !back)
    return [[entered ? 1 : 0, -below(d).size, -linkers.filter(([, back]) => back).length, linkers.length ? 1 : 0, d.split('/').length], d] as const
  })
  ranked.sort(([a, x], [b, y]) => a.map((v, i) => v - b[i]!).find((v) => v !== 0) ?? (x < y ? -1 : 1))
  return ranked[0]?.[1]
}

/** The docs a root reaches through the trees its nodes attach, root first; a doc already reached isn't walked again, so loops end. */
export function reach(root: string | undefined, attach: ReadonlyMap<string, readonly string[]>): Set<string> {
  const seen = new Set<string>()
  const todo = root ? [root] : []
  while (todo.length) {
    const d = todo.shift()!
    if (seen.has(d)) continue
    seen.add(d)
    todo.push(...(attach.get(d) ?? []))
  }
  return seen
}

/** The docs that changed, and every doc whose nodes attach one of them at any depth: where a review's paths light up. */
export function leads(attach: ReadonlyMap<string, readonly string[]>, changed: ReadonlySet<string>): Set<string> {
  const out = new Set(changed)
  for (let grew = true; grew; ) {
    grew = false
    for (const [d, to] of attach) if (!out.has(d) && to.some((x) => out.has(x))) (out.add(d), (grew = true))
  }
  return out
}
