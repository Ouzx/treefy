import { execFileSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'
import { diff, isTree, parse, tidy } from '../src'

const [command, ...args] = process.argv.slice(2)
const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: Infinity })

/** The trees a file holds, tidied: each fenced block that holds one, or the whole file when it has no fence. */
const trees = (path: string) => {
  const text = existsSync(path) ? readFileSync(path, 'utf8') : git('show', path) // a path, or <rev>:<path>

  return (text.match(/^ *```[^\n]*\n[\s\S]*?^ *```[^\n]*$/gm) ?? [text]).filter(isTree).map((block) => tidy(parse(block)))
}

/** A diff block for each tree that changed: trees both versions hold are left out, the rest pair up in order. */
function compare(before: string[], after: string[]) {
  const left = before.filter((tree) => !after.includes(tree))
  const right = after.filter((tree) => !before.includes(tree))
  return Array.from({ length: Math.max(left.length, right.length) }, (_, i) => diff(parse(left[i] ?? ''), parse(right[i] ?? ''))).join('\n')
}

if (command === 'diff' && args.length === 2) process.stdout.write(compare(trees(args[0]!), trees(args[1]!)))
else {
  console.error('usage: treefy diff <before> <after>')
  process.exit(2)
}
