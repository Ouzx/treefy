import { join } from 'node:path'
import { symbolLines, type Io, type Review } from '../src'
import type { Def, Grep, Hit, Side } from './app/types'
import { file } from './data'

/** A side of a review, as the routes that read code take it; none is the working tree. */
type At = { review: Review; side: Side } | undefined

/** Every file the repo tracks, its submodules' too, as `git ls-files` lists them; at most `cap`, and whether there were more. */
export async function files(io: Io, root: string, cap = 50_000): Promise<{ files: string[]; cut: boolean }> {
  const all = (await io.git(['-C', root, 'ls-files', '-z', '--recurse-submodules'])).split('\0').filter(Boolean)
  return { files: all.slice(0, cap), cut: all.length > cap }
}

/**
 * Where code is read: the working tree's tracked files, its submodules' too; or each repo of a review at the side asked, a
 * worktree's head as its working tree, the files git doesn't track yet included. Each with the prefix of its paths in the repo.
 */
function where(root: string, at: At): { dir: string; prefix: string; rev?: string; args: string[] }[] {
  if (!at) return [{ dir: root, prefix: '', args: ['--recurse-submodules'] }]
  const { review, side } = at
  return review.repos.map((r) => {
    const rev = side === 'base' ? r.base : r.head
    const dir = review.target.kind === 'worktree' ? review.target.path : join(root, r.path)
    return { dir, prefix: r.path ? `${r.path}/` : '', rev: rev || undefined, args: rev ? [] : ['--untracked'] }
  })
}

/**
 * The lines that hold a pattern, by `git grep`: in the files of the paths asked (`src/`, `*.ts`), in any case unless asked, as
 * whole words if asked, as a fixed string or a POSIX extended regular expression. At most `perFile` hits a file and `hits` in all,
 * each line cut at `text` characters; `cut` when there were more.
 */
export async function grep(io: Io, root: string, q: Grep, at?: At, caps: { hits?: number; perFile?: number; text?: number } = {}): Promise<{ hits: Hit[]; cut: boolean }> {
  const cap = { hits: 1000, perFile: 50, text: 400, ...caps }
  const hits: Hit[] = []
  let cut = false
  // A long line is cut around its first match, as JavaScript reads the pattern; the start when it reads it otherwise
  let first: RegExp | undefined
  try {
    first = new RegExp(q.regex ? q.pattern : q.pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), q.case ? 'u' : 'iu')
  } catch {}
  const excerpt = (text: string) => {
    if (text.length <= cap.text) return text
    const from = Math.max(0, Math.min((first ? text.search(first) : 0) - 80, text.length - cap.text))
    return `${from ? '…' : ''}${text.slice(from, from + cap.text)}${from + cap.text < text.length ? '…' : ''}`
  }
  for (const { dir, prefix, rev, args } of where(root, at)) {
    // A submodule's paths are its own: a path asked in it loses its prefix, a pattern of names (`*.ts`) holds anywhere
    const paths = (q.paths ?? []).flatMap((p) => (p.startsWith(prefix) ? [p.slice(prefix.length) || '.'] : !p.includes('/') ? [p] : []))
    if (q.paths?.length && !paths.length) continue
    const flags = [q.regex ? '-E' : '-F', ...(q.word ? ['-w'] : []), ...(q.case ? [] : ['-i'])]
    const out = await io.git(['-C', dir, 'grep', '-z', '-n', '-I', '--no-color', `--max-count=${cap.perFile + 1}`, ...flags, ...args, '-e', q.pattern, ...(rev ? [rev] : []), '--', ...paths])
    const per = new Map<string, number>()
    for (const record of out.split('\n')) {
      // path NUL line NUL text; a commit's paths come as <rev>:<path>
      const [name = '', line = '', ...rest] = record.split('\0')
      if (!line) continue
      const path = `${prefix}${rev && name.startsWith(`${rev}:`) ? name.slice(rev.length + 1) : name}`
      const n = (per.get(path) ?? 0) + 1
      per.set(path, n)
      if (n > cap.perFile || hits.length >= cap.hits) {
        cut = true
        continue
      }
      hits.push({ path, line: Number(line), text: excerpt(rest.join('\0')) })
    }
  }
  return { hits, cut }
}

/** The folders two paths share, from the top. */
const shared = (a: string, b: string) => {
  const [x, y] = [a.split('/').slice(0, -1), b.split('/').slice(0, -1)]
  let i = 0
  while (i < x.length && x[i] === y[i]) i++
  return i
}

/**
 * Where a name is defined, the cheap way: the files `git grep -w` turns up whose line defines it as the core's finder reads a
 * line alone, the file asked from first, then by how many folders they share with it; each read whole for its definition, by
 * `symbolLines`, as `[first, last]` and its first `lines` lines. At most `defs` definitions from `reads` files; `cut` when more
 * files held one.
 */
export async function definitions(io: Io, root: string, name: string, from = '', at?: At, cap = { defs: 10, reads: 20, lines: 120 }): Promise<{ defs: Def[]; cut: boolean }> {
  const { hits } = await grep(io, root, { pattern: name, word: true, case: true }, at, { hits: 5000, perFile: 50, text: 2000 })
  const found = [...new Set(hits.filter((h) => symbolLines(h.text, name)).map((h) => h.path))]
  const near = found.map((path, i) => ({ path, i, score: path === from ? Infinity : shared(path, from) })).sort((a, b) => b.score - a.score || a.i - b.i)
  const defs: Def[] = []
  let read = 0
  for (const { path } of near) {
    if (defs.length >= cap.defs || read >= cap.reads) break
    read++
    const text = await file(io, root, path, at)
    const span = text === undefined ? undefined : symbolLines(text, name)
    if (!span) continue
    const lines = text!.split('\n').slice(span[0] - 1, span[1])
    defs.push({ path, lines: span, text: lines.slice(0, cap.lines).join('\n'), cut: lines.length > cap.lines })
  }
  return { defs, cut: read < near.length }
}
