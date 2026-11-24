import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, dirname, relative, resolve } from 'node:path'
import { blocks, catalog, diff, docDiff, isTree, label, nodes, parse, review, targetOf, textOf, tidy, treeDoc, type Hunk, type Review, type Span } from '../src'
import { spans } from '../src/spans'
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

/**
 * The tree docs here, each with its title; given files, only the docs whose nodes name one, each with those nodes and the
 * references that name them, on a node's line, its notes or its section, read as the review reads them.
 */
async function docs(paths: string[]) {
  const top = git('rev-parse', '--show-toplevel').trim()
  const z = (out: string) => out.split('\0').filter(Boolean)
  const files = new Set(z(await io.git(['-C', top, 'ls-files', '-z', '-co', '--exclude-standard'])))
  const wanted = new Set(paths.map((p) => relative(top, resolve(p))))
  // A reference's file, as the review reads it: its path from the repo's top, else from the doc's folder, else the one file whose path ends with it
  const normal = (p: string) => p.split('/').reduce<string[]>((out, part) => (part === '..' ? out.slice(0, -1) : part === '.' || !part ? out : [...out, part]), []).join('/')
  const fileOf = (doc: string, ref: string) => {
    const near = [normal(ref), normal(`${doc.slice(0, doc.lastIndexOf('/') + 1)}${ref}`)].find((p) => files.has(p))
    const ends = near ? [] : [...files].filter((f) => f.endsWith(`/${normal(ref)}`))
    return near ?? (ends.length === 1 ? ends[0] : undefined)
  }
  const refs = (list: Span[]): { text: string; path: string }[] =>
    list.flatMap((s) => ('spans' in s ? refs(s.spans) : (s.kind === 'code' || s.kind === 'coderef') && s.path ? [{ text: s.text, path: s.path }] : []))
  const out: string[] = []
  for (const path of z(await io.git(['-C', top, 'grep', '-l', '-I', '-z', '--untracked', '-e', '├──', '-e', '└──', '--', '*.md']))) {
    const doc = treeDoc((await io.read(`${top}/${path}`)) ?? '')
    if (!doc) continue
    const { tree, sections } = docDiff(doc, doc) // pairs each section with its node
    const hits = nodes(parse(tree)).flatMap(([id, n]) => {
      const prose = sections.filter((s) => s.node === id).flatMap((s) => blocks(s.lines.map((l) => l.slice(1)).join('\n')))
      const lines = [n.spans, ...n.notes.map((x) => x.spans), ...prose.flatMap((b) => (b.code === undefined ? b.source.split('\n').map((l) => spans(l)) : []))]
      const named = [...new Set(lines.flatMap(refs).filter((r) => wanted.has(fileOf(path, r.path) ?? '')).map((r) => r.text))]
      return named.length ? [`- ${label(n) || textOf(n.spans)} (${named.join(', ')})`] : []
    })
    if (!paths.length || hits.length) out.push(`${path}: ${doc.title}`, ...hits)
  }
  return out.length ? `${out.join('\n')}\n` : ''
}

/** Lines in a `diff` block, fenced with more backticks than any fence inside them, which could close it otherwise. */
const fenced = (lines: string[]) => {
  const ticks = '`'.repeat(Math.max(2, ...lines.map((l) => /^. {0,3}(`+)/.exec(l)?.[1]?.length ?? 0)) + 1)
  return [`${ticks}diff`, ...lines, ticks]
}

/** A hunk's header as git writes it: a count of 1 left out. */
const header = (h: Hunk) => `@@ -${h.old}${h.oldLines === 1 ? '' : `,${h.oldLines}`} +${h.new}${h.newLines === 1 ? '' : `,${h.newLines}`} @@`

const WORD = { '+': 'added', '-': 'removed', '~': 'changed' } as const

/** Each tree doc a review shows, under a heading of `level`: its tree diff, then each section that changed. */
const flows = (r: Review, level: string) =>
  r.docs.flatMap((d) => [
    `${level} ${d.path}: ${d.title} (${d.status}${d.from ? ` from ${d.from}` : ''})`, '', d.tree.trimEnd(), '',
    ...d.sections.flatMap((s) => (s.change ? [`#### ${s.heading || '(under the tree)'} (${WORD[s.change]})`, '', ...fenced(s.lines), ''] : [])),
  ])

/** The flags, one a line: a PR body answers each after an arrow. */
const flagged = (r: Review) => ['## Flags', '', ...(r.flags.length ? r.flags.map((f) => `- ${f.text}`) : ['None.']), '']

/** A PR body's parts: the flows under `## Flow` (none when the change touches no flow), the flags to answer, and the heading `treefy files` writes under. */
const body = (r: Review) => `${[...(r.docs.length ? ['## Flow', '', ...flows(r, '###')] : []), ...flagged(r), '## Changed files'].join('\n')}\n`

/** The flags a PR body leaves unanswered: each must be a line of it, `- <flag> → <answer>`. */
const unanswered = (r: Review, body: string) => {
  const lines = body.split('\n')
  return r.flags.filter((f) => !lines.some((l) => l.startsWith(`- ${f.text} → `) && l.slice(f.text.length + 5).trim()))
}

/** A review as Markdown: each flow's tree diff and changed sections, the flags, and the code changes with the nodes that explain them. */
function text(r: Review, since: string) {
  const t = r.target
  const what = t.kind === 'branch' ? `the branch ${t.name}` : t.kind === 'worktree' ? `the uncommitted changes in ${t.path}` : `the commit ${t.rev}`
  const out = [`Review of ${what}, since ${since}`, '', ...flows(r, '##'), ...flagged(r), '## Code', '']
  const names = new Map(r.docs.map((d) => [d.path, new Map(nodes(parse(d.tree)).map(([id, n]) => [id, label(n)]))]))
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

/** `treefy review`'s modes; any other word names what to review. */
const mode = (arg: string) => arg === '--json' || arg === '--body'

try {
  if (command === 'diff' && args.length === 2) process.stdout.write(compare(trees(args[0]!), trees(args[1]!)))
  else if (command === 'files' && (args.length === 2 || args.length === 3)) {
    const tree = files(args[0]!, args[1]!)
    if (args[2]) into(args[2], tree)
    else process.stdout.write(tree)
  } else if (command === 'docs') process.stdout.write(await docs(args))
  else if (command === 'review' && args.filter((a) => !mode(a)).length <= 1) {
    const root = git('rev-parse', '--show-toplevel').trim()
    const word = args.find((a) => !mode(a))
    // A path to a worktree starts with . or /; any other word is a name
    const folder = word && /^[./]/.test(word) ? resolve(word) : word
    const r = await review(io, root, await targetOf(io, root, folder))
    if (args.includes('--json')) process.stdout.write(`${JSON.stringify({ ...r, ...(await catalog(io, root)) }, null, 2)}\n`)
    else if (args.includes('--body')) process.stdout.write(body(r))
    else process.stdout.write(text(r, git('rev-parse', '--short', r.repos[0]!.base).trim()))
  } else if (command === 'check' && args.length === 1) {
    const root = git('rev-parse', '--show-toplevel').trim()
    const open = unanswered(await review(io, root, await targetOf(io, root)), readFileSync(args[0]!, 'utf8'))
    if (open.length) throw new Error(`${args[0]} leaves these flags unanswered; answer each as "- <flag> → <answer>":\n${open.map((f) => `- ${f.text}`).join('\n')}`)
  } else {
    console.error('usage: treefy diff <before> <after>\n       treefy files <base> <url> [<body.md>]\n       treefy docs [<path>...]\n       treefy review [<branch> | <worktree> | <commit>] [--json | --body]\n       treefy check <body.md>')
    process.exit(2)
  }
} catch (e) {
  console.error(`treefy: ${e instanceof Error ? e.message : e}`)
  process.exit(1)
}
