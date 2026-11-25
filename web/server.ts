import { existsSync } from 'node:fs'
import { basename, join } from 'node:path'
import { parseArgs } from 'node:util'
import { io } from '../cli/io'
import { review, targetOf, type Review } from '../src'
import type { Side } from './app/types'
import { file, log, project, safe } from './data'

const fail = (status: number, error: string) => Response.json({ error }, { status })
const message = (e: unknown) => (e instanceof Error ? e.message : String(e))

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
 * Serves the UI and its API for the repo at `root`, on 127.0.0.1 only. `dev` serves the UI's source through Bun's HTML import,
 * with hot reload; else the build in `dist`, with its index.html for any path that names no file there.
 */
export function serve({ root, port = 8733, dev = false, dist = join(import.meta.dir, 'dist') }: { root: string; port?: number; dev?: boolean; dist?: string }) {
  if (!dev && !existsSync(join(dist, 'index.html'))) throw new Error(`no build in ${dist}: run \`bun run build\` in web/`)

  // Each entry's last review: a commit's is kept; a branch's or a worktree's is made again on each /api/review, and files read the last one
  const reviews = new Map<string, Review>()
  const reviewed = async (id: string, again: boolean): Promise<Review | Response> => {
    const last = reviews.get(id)
    if (last && (!again || last.target.kind === 'commit')) return last
    try {
      const r = await review(io, root, await targetOf(io, root, id))
      reviews.set(id, r)
      return r
    } catch (e) {
      return fail(404, message(e))
    }
  }

  async function api(url: URL): Promise<Response> {
    const q = (key: string) => url.searchParams.get(key) ?? ''
    const path = q('path')
    if ((url.pathname === '/api/file' || url.pathname === '/api/log') && !safe(path)) return fail(400, `not a path in the repo: ${path}`)
    switch (url.pathname) {
      case '/api/projects':
        return Response.json([basename(root)])
      case '/api/project':
        return Response.json(await project(io, root))
      case '/api/review': {
        if (!q('entry')) return fail(400, 'entry is required')
        const r = await reviewed(q('entry'), true)
        return r instanceof Response ? r : Response.json(r)
      }
      case '/api/file': {
        const [entry, side] = [q('entry'), q('side')]
        if (entry && side !== 'base' && side !== 'head') return fail(400, 'side is base or head')
        const r = entry ? await reviewed(entry, false) : undefined
        if (r instanceof Response) return r
        const text = await file(io, root, path, r && { review: r, side: side as Side })
        return text === undefined ? fail(404, `no file ${path}`) : new Response(text, { headers: { 'content-type': 'text/plain; charset=utf-8' } })
      }
      case '/api/log':
        return Response.json(await log(io, root, path))
    }
    return fail(404, `no ${url.pathname}`)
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
        if (url.pathname.startsWith('/api/')) return await api(url)
        return dev ? fail(404, `no ${url.pathname}`) : await page(url.pathname)
      } catch (e) {
        return fail(500, message(e))
      }
    },
  })
}

// bun web/server.ts [--port N] [--dev] [--repo <path>]
if (import.meta.main) {
  try {
    const { values } = parseArgs({ args: process.argv.slice(2), options: { port: { type: 'string' }, dev: { type: 'boolean' }, repo: { type: 'string' } } })
    const root = (await io.git(['-C', values.repo ?? '.', 'rev-parse', '--show-toplevel'])).trim()
    if (!values.dev) ensureBuild()
    console.log(`${serve({ root, port: values.port === undefined ? undefined : Number(values.port), dev: values.dev }).url}`)
  } catch (e) {
    console.error(`treefy: ${message(e)}`)
    process.exit(1)
  }
}
