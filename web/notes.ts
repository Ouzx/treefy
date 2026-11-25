import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { blocks, catalog, idOf, label, nodes, parse, review, targetOf, type Io, type Review, type Target } from '../src'
import type { Anchor, Note, Tour, TourStep } from './app/types'

// Node and the core only: the CLI loads this with none of the UI's packages installed

/**
 * Where notes and tours are kept for a folder: the outermost repo around it, so the server at a workspace's top and an agent in a
 * submodule, or in a worktree of one, meet. Anchors' paths start at its root; the store is a folder in its git folder.
 */
export async function home(io: Io, dir: string): Promise<{ root: string; store: string }> {
  const common = (await io.git(['-C', dir, 'rev-parse', '--path-format=absolute', '--git-common-dir'])).trim()
  // A submodule's git folder is in its superproject's .git/modules/: the first one there is the outermost
  const at = common.indexOf('/.git/modules/')
  const [root, git] = at < 0 ? [dirname(common), common] : [common.slice(0, at), common.slice(0, at + '/.git'.length)]
  // A submodule that keeps its git folder in its checkout, as adding an existing clone leaves it: its superproject's home
  const up = (await io.git(['-C', root, 'rev-parse', '--show-superproject-working-tree'])).trim()
  return up ? home(io, up) : { root, store: join(git, 'treefy') }
}

/** Writes JSON whole or not at all: a temp file in the same folder, renamed over the old one. */
function put(path: string, data: unknown) {
  const temp = `${path}.${process.pid}.tmp`
  mkdirSync(dirname(path), { recursive: true })
  writeFileSync(temp, `${JSON.stringify(data, null, 2)}\n`)
  renameSync(temp, path)
}

const got = (path: string) => (existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : undefined)

/** Every note in a store, oldest first. */
export const notes = (store: string): Note[] => ((got(join(store, 'notes.json')) ?? []) as Note[]).sort((a, b) => Date.parse(a.created) - Date.parse(b.created))

/** Creates a note, or replaces the one with its id. */
export function saveNote(store: string, note: Note) {
  put(join(store, 'notes.json'), [...notes(store).filter((n) => n.id !== note.id), note])
  return note
}

/** Removes a note: false when there's none with that id. */
export function deleteNote(store: string, id: string) {
  const all = notes(store)
  const kept = all.filter((n) => n.id !== id)
  if (kept.length < all.length) put(join(store, 'notes.json'), kept)
  return kept.length < all.length
}

/** Marks a note resolved now, with the agent's reply. */
export function resolveNote(store: string, id: string, reply?: string) {
  const note = notes(store).find((n) => n.id === id)
  if (!note) throw new Error(`no note ${id}`)
  return saveNote(store, { ...note, resolved: new Date().toISOString(), ...(reply !== undefined && { reply }) })
}

/** A tour's file: its entry encoded, so no entry leads out of the folder. */
const tourFile = (store: string, entry: string) => join(store, 'tours', `${encodeURIComponent(entry)}.json`)

/** The tour an agent wrote for an entry, if any. */
export const tour = (store: string, entry: string): Tour | undefined => got(tourFile(store, entry))

export const saveTour = (store: string, t: Tour) => put(tourFile(store, t.entry), t)

/** The entries an agent works on in its repo's top folder: the one `treefy review` reviews there, its branch, and its worktree. */
export async function here(io: Io, top: string): Promise<string[]> {
  const branch = (await io.git(['-C', top, 'symbolic-ref', '-q', '--short', 'HEAD'])).trim()
  return [idOf(await targetOf(io, top)), ...(branch ? [`branch:${branch}`] : []), `worktree:${top}`]
}

/** The target a word names in the home, as `treefy review` takes one; a commit by its whole hash, as the app names its entries. */
export async function named(io: Io, root: string, word: string): Promise<Target> {
  const t = await targetOf(io, root, word)
  return t.kind === 'commit' ? { kind: 'commit', rev: (await io.git(['-C', root, 'rev-parse', '--verify', `${t.rev}^{commit}`])).trim() } : t
}

/** A doc anchor as a reader writes it: `doc › node`, or the doc. */
const docAt = (at: Anchor) => `${at.doc}${at.node ? ` › ${at.node}` : ''}`
/** A code anchor as code references write it: `file:a-b` (`file:a` for one line), `file#symbol`, or the file. */
const codeAt = (at: Anchor) => `${at.file}${at.lines ? `:${at.lines[0]}${at.lines[1] > at.lines[0] ? `-${at.lines[1]}` : ''}` : at.symbol ? `#${at.symbol}` : ''}`

/** Open notes as Markdown an agent reads: each one's id, entry and anchor, its words indented under it; then how to resolve one. */
export function listing(list: Note[]) {
  if (!list.length) return 'No open notes.\n'
  const one = (n: Note) => {
    const at = [...(n.at.doc ? [docAt(n.at)] : []), ...(n.at.file ? [codeAt(n.at)] : [])].join(', ')
    return [`- ${n.id} on ${n.entry}${at ? `, at ${at}` : ''}`, ...n.text.split('\n').map((l) => (l.trim() ? `  ${l}` : ''))].join('\n').trimEnd()
  }
  return `${list.map(one).join('\n\n')}\n\nResolve each once it's done: treefy notes --resolve <id> --reply "<what you did>"\n`
}

/** A tour's Markdown in its parts: the `# title`, the intro, then each step's `## title`, the `at:` and `code:` lines right under it, and its words. */
function cut(md: string) {
  let title: string | undefined
  const intro: string[] = []
  const steps: { title: string; meta: string[]; text: string[] }[] = []
  for (const b of blocks(md)) {
    // A fenced block is words, whatever its lines say
    for (const line of b.code === undefined ? b.source.split('\n') : [b.source]) {
      const step = steps.at(-1)
      const heading = b.code === undefined ? /^(##?)[ \t]+(.+?)[ \t]*$/.exec(line) : null
      if (heading?.[1] === '#' && title === undefined && !step && !intro.join('').trim()) title = heading[2]
      else if (heading?.[1] === '##') steps.push({ title: heading[2]!, meta: [], text: [] })
      else if (step && !step.text.length && /^(at|code):/.test(line)) step.meta.push(line)
      else (step?.text ?? intro).push(line)
    }
  }
  return { title, intro, steps }
}

/** Lines as one text, without the blank lines at either end. */
const trim = (lines: string[]) => lines.join('\n').replace(/^(?:[ \t]*\n)+/, '').trimEnd()

/** The path a written one names among these: itself, else the only one that ends with /<path>; else every one that does, maybe none. */
function pick(paths: Iterable<string>, path: string): string | string[] {
  const all = [...paths]
  if (all.includes(path)) return path
  const ends = all.filter((p) => p.endsWith(`/${path}`)).sort()
  return ends.length === 1 ? ends[0]! : ends
}

/** The files at a review's head, by their paths from the root: each repo's head commit, or the worktree's folder as it is. */
async function heads(io: Io, root: string, r: Review): Promise<string[]> {
  const each = await Promise.all(
    r.repos.map(async ({ path, head }) => {
      const dir = !head && r.target.kind === 'worktree' ? r.target.path : join(root, path)
      const out = await io.git(['-C', dir, ...(head ? ['ls-tree', '-r', '-z', '--name-only', head] : ['ls-files', '-z', '-co', '--exclude-standard'])])
      return out.split('\0').filter(Boolean).map((f) => (path ? `${path}/${f}` : f))
    }),
  )
  return each.flat()
}

/**
 * A tour from its Markdown, for a target in the home at `root`. Each anchor is checked against the target's review and the home's
 * catalog, and its paths resolved there: a path from a submodule's top is the one that ends with it. Throws with every problem.
 */
export async function tourFor(io: Io, root: string, target: Target, md: string): Promise<Tour> {
  const draft = cut(md)
  const problems: string[] = []
  if (draft.title === undefined) problems.push('it starts with no "# <title>" line')
  if (!draft.steps.length) problems.push('it has no steps: each starts with a "## <title>" line')
  const [r, cat] = await Promise.all([review(io, root, target), catalog(io, root)])
  // Each tree doc's node labels: the review's diff trees hold the removed nodes too
  const labels = new Map<string, Set<string>>()
  for (const d of [...r.docs, ...cat.flows]) labels.set(d.path, new Set([...(labels.get(d.path) ?? []), ...nodes(parse(d.tree)).map(([, n]) => label(n))]))
  const files = new Set([...r.files.map((f) => f.path), ...(await heads(io, root, r))])
  const steps = draft.steps.map((s, i): TourStep => {
    const fault = (what: string) => problems.push(`step ${i + 1} (${s.title}): ${what}`)
    const at: Anchor = {}
    const seen = new Set<string>()
    for (const line of s.meta) {
      const [, key = '', value = ''] = /^(at|code):[ \t]*(.*?)[ \t]*$/.exec(line)!
      if (seen.has(key)) {
        fault(`two ${key}: lines`)
        continue
      }
      seen.add(key)
      if (key === 'at') {
        const split = value.indexOf(' › ')
        const [path, node] = split < 0 ? [value, ''] : [value.slice(0, split), value.slice(split + 3).replace(/\s+/g, ' ').trim()]
        const doc = pick(labels.keys(), path)
        if (typeof doc !== 'string') fault(doc.length ? `at: ${path} could be ${doc.join(' or ')}` : `at: no tree doc ${path} in the review or the catalog`)
        else if (node && !labels.get(doc)!.has(node)) fault(`at: no node "${node}" in ${doc}`)
        else Object.assign(at, { doc, ...(node && { node }) })
      } else {
        const [, path = '', a, b, symbol] = /^(.*?)(?::(\d+)(?:-(\d+))?|#(.+))?$/.exec(value)!
        const lines: [number, number] | undefined = a ? [Number(a), Number(b ?? a)] : undefined
        const file = pick(files, path)
        if (typeof file !== 'string') fault(file.length ? `code: ${path} could be ${file.join(' or ')}` : `code: no file ${path} in the review or at its head`)
        else if (lines && !(lines[0] >= 1 && lines[1] >= lines[0])) fault(`code: lines run first-last from 1, not ${lines.join('-')}`)
        else Object.assign(at, { file, ...(lines && { lines }), ...(symbol && { symbol }) })
      }
    }
    return { title: s.title, at, text: trim(s.text) }
  })
  if (problems.length) throw new Error(`the tour has problems, so it isn't saved:\n${problems.map((p) => `- ${p}`).join('\n')}`)
  const intro = trim(draft.intro)
  return { entry: idOf(target), title: draft.title!, ...(intro && { intro }), steps, written: new Date().toISOString() }
}

/** A tour as the Markdown `tourFor` reads, each path from the home's root: to edit and write again. */
export function tourText(t: Tour) {
  const step = (s: TourStep) => [`## ${s.title}`, ...(s.at.doc ? [`at: ${docAt(s.at)}`] : []), ...(s.at.file ? [`code: ${codeAt(s.at)}`] : []), ...(s.text ? ['', s.text] : [])].join('\n')
  return `${[`# ${t.title}`, ...(t.intro ? [t.intro] : []), ...t.steps.map(step)].join('\n\n')}\n`
}
