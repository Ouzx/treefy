import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { basename, join } from 'node:path'
import { parseArgs } from 'node:util'
import { io } from '../cli/io'
import { nodes, parse, review, type Io, type Review, type Span } from '../../packages/core/src'
import { fileKey, type Commit, type Snapshot, type Tour } from './app/types'
import { file, log, project } from './data'
import { home, tour } from './notes'
import { prGraph } from './prs'

/** The paths the code references in spans name. */
const named = (list: Span[]): string[] => list.flatMap((s) => ('spans' in s ? named(s.spans) : (s.kind === 'code' || s.kind === 'coderef') && s.path ? [s.path] : []))

/** A tree's lines as spans: each node's, and its notes'. */
const lines = (tree: string) => nodes(parse(tree)).flatMap(([, n]) => [n.spans, ...n.notes.map((x) => x.spans)])

/** One repo, as a page holds it: the project, a review of each entry and its tour, the files those read, the flows and the files they name, the flows' logs, and its PRs. */
async function gather(io: Io, root: string, commits: number): Promise<Snapshot['projects'][string]> {
  const p = await project(io, root, commits)
  const { store } = await home(io, root)
  const reviews: Record<string, Review> = {}
  const tours: Record<string, Tour> = {}
  const files: Record<string, string> = {}
  const logs: Record<string, Commit[]> = {}
  const keep = (key: string, text: string | undefined) => {
    if (text !== undefined) files[key] = text
  }
  for (const { id, target } of p.entries) {
    const r = (reviews[id] = await review(io, root, target))
    const t = tour(store, id)
    if (t) tours[id] = t
    for (const f of r.files.filter((f) => !f.binary)) {
      keep(fileKey(f.path, { entry: id, side: 'head' }), await file(io, root, f.path, { review: r, side: 'head' }))
      keep(fileKey(f.from ?? f.path, { entry: id, side: 'base' }), await file(io, root, f.from ?? f.path, { review: r, side: 'base' }))
    }
  }
  // The flows as the working tree holds them, and the files their code references name, where it has them
  for (const path of new Set(p.catalog.flows.flatMap((f) => [f.path, ...lines(f.tree).flatMap(named)]))) keep(fileKey(path), await file(io, root, path))
  for (const f of p.catalog.flows) logs[f.path] = await log(io, root, f.path)
  // The PRs where they can be read; a page holds none rather than failing for them
  return { project: p, reviews, files, logs, tours, prs: await prGraph(io, root).catch(() => undefined) }
}

/**
 * The data as JSON a script can hold: no absolute path of this machine (a repo's root is ~/<its name>, any other home or temp
 * folder ~), and no < or U+FFFD, written as escapes, so nothing in it can close the script and a bad decode can't pass for it.
 */
function json(data: Snapshot, roots: string[]) {
  let out = JSON.stringify(data)
  const inJson = (s: string) => JSON.stringify(s).slice(1, -1)
  for (const root of [...roots].sort((a, b) => b.length - a.length)) out = out.replaceAll(inJson(root), () => inJson(`~/${basename(root)}`))
  return out
    .replace(/(?<![\w.~/-])\/(?:home\/[^/"\\\s]+|tmp)\//g, '~/')
    .replace(/</g, '\\u003c')
    .replace(/\uFFFD/g, '\\ufffd')
}

/** The build's page with its own scripts and stylesheets inlined, and the data in a script before the app's. */
function page(dist: string, data: string) {
  const local = (url: string) => !/^([a-z][a-z\d+.-]*:|\/\/)/i.test(url)
  const read = (url: string) => readFileSync(join(dist, url), 'utf8')
  let first = `<script>window.TREEFY_SNAPSHOT = ${data}</script>`
  return new HTMLRewriter()
    .on('script', {
      element(el) {
        if (first) {
          el.before(first, { html: true })
          first = ''
        }
        const src = el.getAttribute('src')
        if (!src || !local(src)) return
        el.removeAttribute('src')
        el.setInnerContent(read(src).replace(/<(\/script|!--)/gi, '\\x3C$1'), { html: true })
      },
    })
    .on('link[rel="stylesheet"][href]', {
      element(el) {
        const href = el.getAttribute('href')!
        if (local(href)) el.replace(`<style>${read(href).replace(/<\/style/gi, '<\\/style')}</style>`, { html: true })
      },
    })
    .transform(readFileSync(join(dist, 'index.html'), 'utf8'))
}

/** One page that holds the built app, its page that keeps all in one script, and a snapshot of each repo, with its newest `commits` commits: it opens with no server. */
export async function snapshot(io: Io, roots: string[], { commits = 12, dist = join(import.meta.dir, 'dist', 'page') } = {}) {
  if (!existsSync(join(dist, 'index.html'))) throw new Error(`no build in ${dist}: run \`bun run build\` in apps/local/`)
  const data: Snapshot = { projects: {} }
  for (const root of roots) {
    const name = basename(root)
    if (data.projects[name]) throw new Error(`two repos are named ${name}`)
    data.projects[name] = await gather(io, root, commits)
  }
  return page(dist, json(data, roots))
}

// bun apps/local/snapshot.ts --out <file.html> [--commits N] <repo>...
if (import.meta.main) {
  try {
    const { values, positionals } = parseArgs({ args: process.argv.slice(2), allowPositionals: true, options: { out: { type: 'string' }, commits: { type: 'string' } } })
    if (!values.out || !positionals.length) throw new Error('usage: bun apps/local/snapshot.ts --out <file.html> [--commits N] <repo>...')
    const roots = await Promise.all(positionals.map(async (dir) => (await io.git(['-C', dir, 'rev-parse', '--show-toplevel'])).trim()))
    writeFileSync(values.out, await snapshot(io, roots, { commits: values.commits === undefined ? undefined : Number(values.commits) }))
    console.log(values.out)
  } catch (e) {
    console.error(`treefy: ${e instanceof Error ? e.message : e}`)
    process.exit(1)
  }
}
