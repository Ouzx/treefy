import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, resolve } from 'node:path'
import { blocks, catalog, diff, isTree, label, nodes, parse, review, targetOf, tidy, type Hunk, type Review } from '../src'
import { io } from './io'

const [command, ...args] = process.argv.slice(2)
const git = (...args: string[]) => execFileSync('git', args, { encoding: 'utf8', maxBuffer: Infinity })

/** The trees a file holds, tidied: each fenced block that holds one, as CommonMark cuts them, or the whole file when it has no fence. */
const trees = (path: string) => {
  const text = existsSync(path) ? readFileSync(path, 'utf8') : git('show', path) // a path, or <rev>:<path>
  const fenced = blocks(text).flatMap((block) => (block.code === undefined ? [] : [block.code]))
  return (fenced.length ? fenced : [text]).filter(isTree).map((block) => tidy(parse(block)))
}

/**
 * A diff block for each tree that changed, in the order of the version after: trees both versions hold
 * are left out, the rest pair up by their root line, then in order; what is left was added or removed.
 */
function compare(before: string[], after: string[]) {
  const left = before.filter((tree) => !after.includes(tree))
  const right = after.filter((tree) => !before.includes(tree))
  const root = (tree: string) => tree.split('\n').find((line) => !line.startsWith('Legend:'))
  const pairs = right.map((tree): [string | undefined, string] => {
    const i = left.findIndex((old) => root(old) === root(tree))
    return [i < 0 ? undefined : left.splice(i, 1)[0], tree]
  })
  for (const pair of pairs) pair[0] ??= left.shift()
  return [...pairs, ...left.map((old) => [old, ''])].map(([a, b]) => diff(parse(a ?? ''), parse(b ?? ''))).join('\n')
}

/**
 * The files changed since the branch left <base>, as a tree in a <pre> block: the lines each adds and removes,
 * its name linking to its first hunk on the diff page at <url> (GitHub anchors a file at diff-<sha256 of its path>).
 */
function files(base: string, url: string) {
  const changes = (...opts: string[]) => git('-c', 'core.quotePath=false', 'diff-tree', '-r', '--merge-base', ...opts, base, 'HEAD')
  const first = new Map<string, string>() // where each file's first hunk starts: R<new line>, or L<old line> if it only removes
  let path = ''
  for (const line of changes('-p', '-U0').split('\n')) {
    const file = /^(?:---|\+\+\+) ("?)[ab]\/(.*?)\1\t?$/.exec(line) // Git quotes a path that holds " or \\
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line)
    if (file) path = file[1] ? JSON.parse(`"${file[2]}"`) : file[2]!
    else if (hunk && !first.has(path)) first.set(path, hunk[3] === '0' ? `L${hunk[1]}` : `R${hunk[2]}`)
  }
  const list = changes('--numstat', '-z').split('\0').filter(Boolean).map((entry) => {
    const [, add, del, path] = /^(\S+)\t(\S+)\t(.*)$/s.exec(entry) as unknown as [string, string, string, string] // binary files count as - -
    return { add, del, path }
  })
  const sum = (key: 'add' | 'del') => list.reduce((n, f) => n + (Number(f[key]) || 0), 0)
  // Each directory, then its files; Tidy draws the rails and lines up the dots
  const rows: { text: string; path?: string }[] = [{ text: `Changed files ... +${sum('add')} −${sum('del')}` }]
  for (const [dir, group] of Map.groupBy(list, (f) => dirname(f.path))) {
    if (dir !== '.') rows.push({ text: `├── ${dir}` })
    for (const { add, del, path } of group)
      rows.push({ text: `${dir === '.' ? '' : '    '}├── ${basename(path)} ... ${add === '-' ? 'binary' : `+${add} −${del}`}`, path })
  }
  const html = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
  const lines = tidy(parse(rows.map((r) => r.text).join('\n'))).trimEnd().split('\n').map((line, i) => {
    const path = rows[i]!.path
    if (!path) return html(line)
    const name = html(basename(path))
    const anchor = `diff-${createHash('sha256').update(path).digest('hex')}${first.get(path) ?? ''}`
    return html(line).replace(`── ${name}`, () => `── <a href="${html(url)}#${anchor}">${name}</a>`)
  })
  return `<pre>\n${lines.join('\n')}\n</pre>\n`
}

/** Puts the tree under a PR body's `## Changed files` heading, so the lines that close the body stay last. */
function into(body: string, tree: string) {
  const text = readFileSync(body, 'utf8')
  const out = text.replace(/^## Changed files$/m, (heading) => `${heading}\n\n${tree.trimEnd()}`)
  if (out === text) throw new Error(`${body} has no "## Changed files" heading`)
  writeFileSync(body, out)
}

/** A hunk's header as git writes it: a count of 1 left out. */
const header = (h: Hunk) => `@@ -${h.old}${h.oldLines === 1 ? '' : `,${h.oldLines}`} +${h.new}${h.newLines === 1 ? '' : `,${h.newLines}`} @@`

/** A review as Markdown: each flow's tree diff and changed sections, the flags, and the code changes with the nodes that explain them. */
function text(r: Review, since: string) {
  const t = r.target
  const what = t.kind === 'branch' ? `the branch ${t.name}` : t.kind === 'worktree' ? `the uncommitted changes in ${t.path}` : `the commit ${t.rev}`
  const out = [`Review of ${what}, since ${since}`, '']
  const names = new Map(r.docs.map((d) => [d.path, new Map(nodes(parse(d.tree)).map(([id, n]) => [id, label(n)]))]))
  const WORD = { '+': 'added', '-': 'removed', '~': 'changed' } as const
  for (const d of r.docs) {
    out.push(`## ${d.path}: ${d.title} (${d.status}${d.from ? ` from ${d.from}` : ''})`, '', d.tree.trimEnd(), '')
    for (const s of d.sections) if (s.change) out.push(`#### ${s.heading || '(under the tree)'} (${WORD[s.change]})`, '', '```diff', ...s.lines, '```', '')
  }
  out.push('## Flags', '', ...(r.flags.length ? r.flags.map((f) => `- ${f.text}`) : ['None.']), '', '## Code', '')
  for (const f of r.files) {
    out.push(`- ${f.path} (${f.status}${f.from ? ` from ${f.from}` : ''})`)
    const units = f.hunks.length ? f.hunks.map((h, i) => [i, header(h)] as const) : ([[-1, f.binary ? 'binary' : 'no lines']] as const)
    for (const [i, head] of units) {
      const links = r.links.filter((l) => l.file === f.path && l.hunk === i).map((l) => `${l.doc} › ${names.get(l.doc)?.get(l.node) ?? l.node} (${l.ref})`)
      out.push(`  - ${head}${links.length ? ` → ${links.join('; ')}` : ''}`)
    }
  }
  return `${out.join('\n')}\n`
}

try {
  if (command === 'diff' && args.length === 2) process.stdout.write(compare(trees(args[0]!), trees(args[1]!)))
  else if (command === 'files' && (args.length === 2 || args.length === 3)) {
    const tree = files(args[0]!, args[1]!)
    if (args[2]) into(args[2], tree)
    else process.stdout.write(tree)
  } else if (command === 'review' && args.filter((a) => a !== '--json').length <= 1) {
    const root = git('rev-parse', '--show-toplevel').trim()
    const word = args.find((a) => a !== '--json')
    const folder = word && existsSync(word) && statSync(word).isDirectory() ? resolve(word) : word
    const r = await review(io, root, await targetOf(io, root, folder))
    if (args.includes('--json')) process.stdout.write(`${JSON.stringify({ ...r, ...(await catalog(io, root)) }, null, 2)}\n`)
    else process.stdout.write(text(r, git('rev-parse', '--short', r.repos[0]!.base).trim()))
  } else {
    console.error('usage: treefy diff <before> <after>\n       treefy files <base> <url> [<body.md>]\n       treefy review [<branch> | <worktree> | <commit>] [--json]')
    process.exit(2)
  }
} catch (e) {
  console.error(`treefy: ${e instanceof Error ? e.message : e}`)
  process.exit(1)
}
