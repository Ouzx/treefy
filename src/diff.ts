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
  // shared[i][j]: how many lines a[i..] and b[j..] have in common, in order
  const shared = Array.from({ length: a.length + 1 }, () => new Array<number>(b.length + 1).fill(0))
  for (let i = a.length - 1; i >= 0; i--)
    for (let j = b.length - 1; j >= 0; j--)
      shared[i][j] = a[i].key === b[j].key ? shared[i + 1][j + 1] + 1 : Math.max(shared[i + 1][j], shared[i][j + 1])
  const out: string[] = []
  let i = 0
  let j = 0
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && a[i].key === b[j].key) { out.push(` ${b[j].text}`); i++; j++ }
    else if (j === b.length || (i < a.length && shared[i + 1][j] >= shared[i][j + 1])) out.push(`-${a[i++].text}`)
    else out.push(`+${b[j++].text}`)
  }
  return `\`\`\`diff\n${out.map((l) => `${l.trimEnd()}\n`).join('')}\`\`\`\n`
}
