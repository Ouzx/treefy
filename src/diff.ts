import type { Tree } from './parse'
import { rows } from './tidy'

/**
 * Two versions of a plain tree as one diff tree, in a diff fence: the tidied tree after
 * the change, with each removed line where it was. Lines are compared by what they say and
 * how deep they sit, so re-drawn rails and re-padded leader dots are not changes.
 */
export function diff(before: Tree, after: Tree): string {
  const a = rows(before)
  const b = rows(after)
  const same = (i: number, j: number) => a[i]!.key === b[j]!.key
  // shared[i * w + j]: how many lines a[i..] and b[j..] have in common, in order
  const w = b.length + 1
  const shared = new Uint32Array((a.length + 1) * w)
  const at = (i: number, j: number) => shared[i * w + j]!
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--) shared[i * w + j] = same(i, j) ? at(i + 1, j + 1) + 1 : Math.max(at(i + 1, j), at(i, j + 1))
  const out: string[] = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && same(i, j)) { out.push(` ${b[j]!.text}`); i++; j++ }
    else if (j === b.length || (i < a.length && at(i + 1, j) >= at(i, j + 1))) out.push(`-${a[i++]!.text}`)
    else out.push(`+${b[j++]!.text}`)
  }
  return `\`\`\`diff\n${out.map((l) => `${l.trimEnd()}\n`).join('')}\`\`\`\n`
}
