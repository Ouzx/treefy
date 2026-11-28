import { existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { basename, isAbsolute, join } from 'node:path'
import { parseArgs } from 'node:util'
import { io } from '../cli/io'
import { review, targetOf, type Review } from '../src'
import type { Note, PrGraph, PrLink, Side } from './app/types'
import { file, log, project, safe } from './data'
import { activate, active, deleteLink, deleteNote, got, home, ID, links, notes, put, saveLink, saveNote, sessions, tour } from './notes'
import { gh as ghCli, prGraph, type Gh } from './prs'

const fail = (status: number, error: string) => Response.json({ error }, { status })
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

/** A PR as notes and links name one: pr:<number>, or a branch with none, branch:<name>. */
const PR = /^(pr:\d{1,9}|branch:\S{1,250})$/

const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/

/** Why a request's body is no Note, or undefined when it is one: no key it doesn't know, each of its type and in its bounds, the anchor's paths in the repo. */
function flaw(x: unknown): string | undefined {
  const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
  const string = (v: unknown, max = Infinity): v is string => typeof v === 'string' && v.length <= max
  const date = (v: unknown) => string(v) && ISO.test(v) && !Number.isNaN(Date.parse(v))
  if (!object(x)) return 'a note is a JSON object'
  // A place: a node, lines of a file, a PR, and the words picked there
  const place = (at: unknown, name: string): string | undefined => {
    if (!object(at)) return `${name} is an object`
    const extra = Object.keys(at).filter((k) => !['doc', 'node', 'file', 'lines', 'symbol', 'pr', 'quote'].includes(k))
    if (extra.length) return `a note has no ${extra.map((k) => `${name}.${k}`).join(', ')}`
    for (const k of ['doc', 'node', 'file', 'symbol']) if (at[k] !== undefined && !string(at[k])) return `${name}.${k} is a string`
    for (const k of ['doc', 'file']) if (at[k] !== undefined && !safe(at[k] as string)) return `${name}.${k} is not a path in the repo`
    if (at.pr !== undefined && !(string(at.pr) && PR.test(at.pr))) return `${name}.pr is a PR, pr:<number>, or a branch, branch:<name>`
    if (at.quote !== undefined && !string(at.quote, 20_000)) return `${name}.quote is at most 20000 characters`
    const l = at.lines
    if (l !== undefined && !(Array.isArray(l) && l.length === 2 && l.every(Number.isInteger) && l[0] >= 1 && l[1] >= l[0])) return `${name}.lines is [first, last], from line 1`
    return undefined
  }
  const unknown = Object.keys(x).filter((k) => !['id', 'session', 'entry', 'at', 'refs', 'text', 'created', 'resolved', 'reply'].includes(k))
  if (unknown.length) return `a note has no ${unknown.join(', ')}`
  if (!string(x.id) || !/^[A-Za-z0-9_-]{1,64}$/.test(x.id)) return 'id is 1 to 64 letters, digits, _ or -'
  if (!string(x.session) || !ID.test(x.session)) return 'session is 1 to 64 letters, digits, _ or -'
  if (x.entry !== undefined && (!string(x.entry, 512) || !x.entry)) return 'entry is 1 to 512 characters'
  if (!string(x.text, 20_000)) return 'text is at most 20000 characters'
  if (!date(x.created)) return 'created is an ISO 8601 date and time'
  if (x.resolved !== undefined && !date(x.resolved)) return 'resolved is an ISO 8601 date and time'
  if (x.reply !== undefined && !string(x.reply, 20_000)) return 'reply is at most 20000 characters'
  if (x.refs !== undefined && !(Array.isArray(x.refs) && x.refs.length <= 20)) return 'refs is a list of at most 20 places'
  for (const [at, name] of [[x.at, 'at'], ...((x.refs as unknown[] | undefined) ?? []).map((r, i) => [r, `refs.${i}`])] as [unknown, string][]) {
    const why = place(at, name)
    if (why) return why
  }
  return undefined
}

/** Builds the UI into `dist` when it has no build yet: installs its packages first if they're missing. The first `treefy web` does this once. */
export function ensureBuild(dir = import.meta.dir) {
  if (existsSync(join(dir, 'dist', 'index.html'))) return
  const run = (...cmd: string[]) => {
    const done = Bun.spawnSync(cmd, { cwd: dir, stdout: 'ignore', stderr: 'pipe' })
    if (done.exitCode !== 0) throw new Error(`${cmd.join(' ')} failed in ${dir}: ${done.stderr.toString().trim()}`)
  }
  console.error('treefy: building the web UI once…')
  if (!existsSync(join(dir, 'node_modules'))) run('bun', 'install', '--frozen-lockfile')
  run('bun', 'run', 'build')
}

/**
 * Serves the UI and its API on 127.0.0.1 only, for the repo at `root` and the ones connected to it, which a list kept for the user
 * outside any repo holds for the next time. `dev` serves the UI's source through Bun's HTML import, with hot reload; else the build
 * in `dist`, with its index.html for any path that names no file there.
 */
export function serve({ root, port = 8733, dev = false, dist = join(import.meta.dir, 'dist'), gh = ghCli }: { root: string; port?: number; dev?: boolean; dist?: string; gh?: Gh }) {
  if (!dev && !existsSync(join(dist, 'index.html'))) throw new Error(`no build in ${dist}: run \`bun run build\` in web/`)

  /** A repo it serves, by its top folder, with its own store, reviews and PRs. */
  const repoAt = (top: string) => {
    // The notes and tours, in the store of the outermost repo around it, where the CLI keeps them too
    let stored: Promise<string> | undefined
    const store = () => (stored ??= home(io, top).then((h) => h.store))

    // The PRs, read again a minute after the last read, or when asked to
    let prs: { at: number; graph: Promise<PrGraph> } | undefined
    const prsNow = (again: boolean) => {
      if (!prs || again || Date.now() - prs.at > 60_000) prs = { at: Date.now(), graph: prGraph(io, top, gh) }
      return prs.graph
    }

    // Each entry's last review: a commit's is kept; a branch's or a worktree's is made again on each /api/review, and files read the last one
    const reviews = new Map<string, Review>()
    const reviewed = async (id: string, again: boolean): Promise<Review | Response> => {
      const last = reviews.get(id)
      if (last && (!again || last.target.kind === 'commit')) return last
      try {
        const r = await review(io, top, await targetOf(io, top, id))
        reviews.set(id, r)
        return r
      } catch (e) {
        return fail(404, message(e))
      }
    }
    return { top, store, prsNow, forget: () => (prs = undefined), reviewed }
  }

  // The repos, by name: the one it started with first, then the ones connected, which the list keeps for the user
  const list = join(process.env.XDG_CONFIG_HOME || join(homedir(), '.config'), 'treefy', 'repos.json')
  const listed = (): string[] => got(list) ?? []
  const repos = new Map<string, ReturnType<typeof repoAt>>()
  /** Serves the repo at a top folder, unless it is already: under the folder's name, a number after it when another has that name. */
  const add = (top: string) => {
    const known = [...repos].find(([, r]) => r.top === top)
    if (known) return known[0]
    let name = basename(top)
    for (let i = 2; repos.has(name); i++) name = `${basename(top)}-${i}`
    repos.set(name, repoAt(top))
    return name
  }
  const started = add(root)
  // A folder the list names that is gone is skipped, not fatal
  for (const top of listed()) if (existsSync(top)) add(top)

  async function api(req: Request, url: URL): Promise<Response> {
    const q = (key: string) => url.searchParams.get(key) ?? ''
    switch (`${req.method} ${url.pathname}`) {
      case 'GET /api/projects':
        return Response.json([...repos.keys()])
      case 'POST /api/projects': {
        // JSON only, as a note is: another site's page can't send that without asking first
        if (!/^application\/json\s*(;|$)/i.test(req.headers.get('content-type') ?? '')) return fail(415, 'a folder is sent as application/json')
        const body: unknown = await req.json().catch(() => undefined)
        const folder = typeof body === 'object' && body !== null && !Array.isArray(body) && Object.keys(body).join() === 'path' ? (body as { path: unknown }).path : undefined
        if (typeof folder !== 'string') return fail(400, `send {"path": "<a folder's absolute path>"}`)
        if (!isAbsolute(folder)) return fail(400, `${folder} is not an absolute path`)
        // The repo whose top folder holds it: a submodule is a repo of its own, with its own branches and PRs
        const top = (await io.git(['-C', folder, 'rev-parse', '--show-toplevel']).catch(() => '')).trim()
        if (!top) return fail(400, `${folder} is not a folder in a git repo`)
        const name = add(top)
        const kept = listed()
        if (name !== started && !kept.includes(top)) put(list, [...kept, top])
        return Response.json({ name })
      }
      case 'DELETE /api/projects': {
        const gone = repos.get(q('name'))
        if (!gone) return fail(404, `no project ${q('name')}`)
        if (q('name') === started) return fail(400, `${started} is the repo treefy web started with`)
        repos.delete(q('name'))
        put(list, listed().filter((top) => top !== gone.top))
        return new Response(null, { status: 204 })
      }
    }
    // Every other route is one repo's, by its name
    const repo = repos.get(q('project'))
    if (!repo) return q('project') ? fail(404, `no project ${q('project')}`) : fail(400, 'project is required')
    const { store, prsNow, forget, reviewed } = repo
    const path = q('path')
    if ((url.pathname === '/api/file' || url.pathname === '/api/log') && !safe(path)) return fail(400, `not a path in the repo: ${path}`)
    switch (`${req.method} ${url.pathname}`) {
      case 'GET /api/project':
        return Response.json({ ...(await project(io, repo.top)), name: q('project') })
      case 'GET /api/review': {
        if (!q('entry')) return fail(400, 'entry is required')
        const r = await reviewed(q('entry'), true)
        return r instanceof Response ? r : Response.json(r)
      }
      case 'GET /api/file': {
        const [entry, side] = [q('entry'), q('side')]
        if (entry && side !== 'base' && side !== 'head') return fail(400, 'side is base or head')
        const r = entry ? await reviewed(entry, false) : undefined
        if (r instanceof Response) return r
        const text = await file(io, repo.top, path, r && { review: r, side: side as Side })
        return text === undefined ? fail(404, `no file ${path}`) : new Response(text, { headers: { 'content-type': 'text/plain; charset=utf-8' } })
      }
      case 'GET /api/log':
        return Response.json(await log(io, repo.top, path))
      case 'GET /api/notes':
        return ID.test(q('session')) ? Response.json(notes(await store(), q('session'))) : fail(400, 'session is 1 to 64 letters, digits, _ or -')
      case 'GET /api/sessions':
        return Response.json({ active: active(await store()) ?? null, sessions: sessions(await store()) })
      case 'PUT /api/sessions/active': {
        // JSON only, as a note is: another site's page can't send that without asking first
        if (!/^application\/json\s*(;|$)/i.test(req.headers.get('content-type') ?? '')) return fail(415, 'the session is sent as application/json')
        const body: unknown = await req.json().catch(() => undefined)
        const id = typeof body === 'object' && body !== null && !Array.isArray(body) && Object.keys(body).join() === 'id' ? (body as { id: unknown }).id : undefined
        if (typeof id !== 'string' || !ID.test(id)) return fail(400, 'send {"id": "<session>"}: 1 to 64 letters, digits, _ or -')
        activate(await store(), id)
        return Response.json({ active: id })
      }
      case 'POST /api/notes': {
        // JSON only: another site's page can't send that without asking first, which this server never answers
        if (!/^application\/json\s*(;|$)/i.test(req.headers.get('content-type') ?? '')) return fail(415, 'a note is sent as application/json')
        const body: unknown = await req.json().catch(() => undefined)
        const why = flaw(body)
        return why ? fail(400, why) : Response.json(saveNote(await store(), body as Note))
      }
      case 'DELETE /api/notes':
        return deleteNote(await store(), q('id')) ? new Response(null, { status: 204 }) : fail(404, `no note ${q('id')}`)
      case 'GET /api/prs':
        try {
          return Response.json(await prsNow(q('again') === '1'))
        } catch (e) {
          forget()
          return fail(500, `the PRs weren't read: ${message(e)}`)
        }
      case 'GET /api/links':
        return Response.json(links(await store()))
      case 'POST /api/links': {
        if (!/^application\/json\s*(;|$)/i.test(req.headers.get('content-type') ?? '')) return fail(415, 'a link is sent as application/json')
        const body: unknown = await req.json().catch(() => undefined)
        const end = (v: unknown) => typeof v === 'string' && PR.test(v)
        const l = body as PrLink
        const ok = typeof body === 'object' && body !== null && !Array.isArray(body) && Object.keys(body).every((k) => ['from', 'to', 'note'].includes(k)) && end(l.from) && end(l.to) && l.from !== l.to && (l.note === undefined || (typeof l.note === 'string' && l.note.length <= 500))
        if (!ok) return fail(400, 'a link is {"from", "to", "note"?}: two different PRs (pr:<n>) or branches (branch:<name>), a note of at most 500 characters')
        saveLink(await store(), l)
        return Response.json(l)
      }
      case 'DELETE /api/links':
        return deleteLink(await store(), q('from'), q('to')) ? new Response(null, { status: 204 }) : fail(404, `no link from ${q('from')} to ${q('to')}`)
      case 'GET /api/tour': {
        const t = tour(await store(), q('entry'))
        return t ? Response.json(t) : fail(404, `no tour for ${q('entry')}`)
      }
    }
    return fail(404, `no ${req.method} ${url.pathname}`)
  }

  /** A file of the build, else its index.html; a path that would leave the build is refused. */
  async function page(pathname: string) {
    let path: string
    try {
      path = decodeURIComponent(pathname).slice(1)
    } catch {
      return fail(400, 'not a path')
    }
    if (path && !safe(path)) return fail(400, 'not a path in the build')
    const asked = Bun.file(join(dist, path))
    return new Response(path && (await asked.exists()) ? asked : Bun.file(join(dist, 'index.html')))
  }

  return Bun.serve({
    hostname: '127.0.0.1',
    port,
    development: dev && { hmr: true },
    // Bun bundles the UI's source when it's asked for, and serves it and its assets itself, before fetch
    ...(dev && { routes: { '/': require('./app/index.html') } }),
    async fetch(req, server) {
      // DNS rebinding: a page of another site whose name now leads here still sends that name
      const host = req.headers.get('host')
      if (host !== `127.0.0.1:${server.port}` && host !== `localhost:${server.port}`) return fail(403, `not this server: ${host}`)
      // Another site's page may not even send a blind request here; browsers say where a request comes from
      const site = req.headers.get('sec-fetch-site')
      if (site && site !== 'same-origin' && site !== 'none') return fail(403, 'not from this page')
      const url = new URL(req.url)
      try {
        if (url.pathname.startsWith('/api/')) return await api(req, url)
        return dev ? fail(404, `no ${url.pathname}`) : await page(url.pathname)
      } catch (e) {
        return fail(500, message(e))
      }
    },
  })
}

// bun web/server.ts [--port N] [--dev] [--repo <path>]: serves the outermost repo around <path>, or around here, as treefy web does
if (import.meta.main) {
  try {
    const { values } = parseArgs({ args: process.argv.slice(2), options: { port: { type: 'string' }, dev: { type: 'boolean' }, repo: { type: 'string' } } })
    const { root } = await home(io, values.repo ?? '.')
    if (!values.dev) ensureBuild()
    console.log(`${serve({ root, port: values.port === undefined ? undefined : Number(values.port), dev: values.dev }).url}`)
  } catch (e) {
    console.error(`treefy: ${message(e)}`)
    process.exit(1)
  }
}
