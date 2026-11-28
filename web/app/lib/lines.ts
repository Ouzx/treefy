import type { Anchor } from '../types'

/** Where each line of a hunk's body sits after the change: its own line, or for a removed one, the line it was removed before. */
export function positions(lines: readonly string[], start: number): number[] {
  let n = start
  return lines.map((l) => (l[0] === '-' ? Math.max(1, n) : n++))
}

/**
 * The places the next note points at, once lines a to b of a file are picked: a place of its own, unless it's there already; with
 * `more` (shift), the last place, when it is lines of that file, stretched from its first line to these, as GitHub's shift-click.
 */
export function pin(refs: readonly Anchor[], file: string, a: number, b: number, more: boolean): Anchor[] {
  const last = refs[refs.length - 1]
  if (more && last?.file === file && last.lines && !last.doc && !last.quote) {
    const from = last.lines[0]
    return [...refs.slice(0, -1), { ...last, lines: [Math.min(from, a, b), Math.max(from, a, b)] }]
  }
  const lines: [number, number] = [Math.min(a, b), Math.max(a, b)]
  return refs.some((r) => r.file === file && !r.doc && !r.quote && r.lines?.[0] === lines[0] && r.lines[1] === lines[1]) ? [...refs] : [...refs, { file, lines }]
}
