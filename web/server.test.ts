import { afterAll, describe, expect, test } from 'bun:test'
import { basename } from 'node:path'
import { branch, commit, git, repo, scratch, t, write } from '../test/fixture'
import { serve } from './server'

const JOB = t('export function send(batch: string[]) {', '  return batch.length', '}', '')
const SEND = JOB.replace('batch.length', 'batch.length > 0')
const DOC = t('# Uploads', '', '```text', 'Upload job (src/job.ts)', '└── send it → src/job.ts#send', '```', '')

/** A fake build: an index.html and a script, in a folder that also holds a file outside it. */
const build = () => write(scratch(), { 'dist/index.html': '<!doctype html><p>treefy</p>', 'dist/app.js': 'console.log(1)\n', 'secret.txt': 'TOP SECRET\n' })

const servers: { stop(force?: boolean): unknown }[] = []
afterAll(() => {
  for (const s of servers) s.stop(true)
})

/** Serves a repo; `get` asks it for a path as a browser on 127.0.0.1 would, unless headers say otherwise. */
const start = (root: string, dist = `${build()}/dist`) => {
  const server = serve({ root, port: 0, dist })
  servers.push(server)
  const get = (path: string, headers?: Record<string, string>) => fetch(`http://127.0.0.1:${server.port}${path}`, { headers })
  return { server, get, json: async (path: string) => (await get(path)).json() }
}

/** A repo with a branch, a commit on main and an uncommitted change. */
const fixture = () => {
  const dir = repo({ 'src/job.ts': JOB, 'docs/job.md': DOC })
  branch(dir, 'wt/send', { 'src/job.ts': SEND })
  commit(dir, { 'README.md': 'treefy\n' }, 'readme')
  write(dir, { 'src/job.ts': 'on disk\n' })
  return dir
}

describe('API', () => {
  test('/api/projects and /api/project: the one repo it serves', async () => {
    const dir = fixture()
    const { json } = start(dir)
    expect(await json('/api/projects')).toEqual([basename(dir)])
    const p = await json('/api/project')
    expect(p.name).toBe(basename(dir))
    expect(p.entries.map((e: { id: string }) => e.id)).toEqual(['branch:wt/send', `worktree:${dir}`, `commit:${git(dir, 'rev-parse', 'HEAD').trim()}`, `commit:${git(dir, 'rev-parse', 'HEAD~').trim()}`])
  })

  test("/api/review: a branch's and a worktree's are made on each request", async () => {
    const dir = fixture()
    const { json } = start(dir)
    const files = async (entry: string) => (await json(`/api/review?entry=${encodeURIComponent(entry)}`)).files.map((f: { path: string }) => f.path)
    expect(await files('branch:wt/send')).toEqual(['src/job.ts'])
    expect(await files(`worktree:${dir}`)).toEqual(['src/job.ts'])
    const other = `${scratch()}/wt-send`
    git(dir, 'worktree', 'add', '-q', other, 'wt/send')
    commit(other, { 'src/more.ts': 'more\n' }, 'more')
    expect(await files('branch:wt/send')).toEqual(['src/job.ts', 'src/more.ts'])
    write(dir, { 'src/other.ts': 'other\n' })
    expect(await files(`worktree:${dir}`)).toEqual(['src/job.ts', 'src/other.ts'])
  })

  test("/api/review: a commit's is kept", async () => {
    const dir = repo({ 'src/job.ts': JOB })
    const gone = commit(dir, { 'src/job.ts': SEND }, 'gone')
    const { get, json } = start(dir)
    const first = await json(`/api/review?entry=commit:${gone}`)
    expect(first.files.map((f: { path: string }) => f.path)).toEqual(['src/job.ts'])
    // The commit is gone from the repo; the review made before is still there
    git(dir, 'reset', '-q', '--hard', 'HEAD~')
    git(dir, 'reflog', 'expire', '--expire=now', '--all')
    git(dir, 'gc', '-q', '--prune=now')
    expect(() => git(dir, 'cat-file', '-e', gone)).toThrow()
    expect(await json(`/api/review?entry=commit:${gone}`)).toEqual(first)
    expect((await get(`/api/review?entry=commit:${'0'.repeat(40)}`)).status).toBe(404)
  })

  test('/api/file: the working tree, or one side of a review, as text', async () => {
    const dir = fixture()
    const { get } = start(dir)
    const read = async (query: string) => {
      const r = await get(`/api/file?${query}`)
      return [r.status, r.headers.get('content-type'), await r.text()]
    }
    const TEXT = 'text/plain; charset=utf-8'
    expect(await read('path=src/job.ts')).toEqual([200, TEXT, 'on disk\n'])
    expect(await read('path=src/job.ts&entry=branch:wt/send&side=base')).toEqual([200, TEXT, JOB])
    expect(await read('path=src/job.ts&entry=branch:wt/send&side=head')).toEqual([200, TEXT, SEND])
    expect(await read(`path=src/job.ts&entry=${encodeURIComponent(`worktree:${dir}`)}&side=head`)).toEqual([200, TEXT, 'on disk\n'])
    expect(await read('path=README.md&entry=branch:wt/send&side=head')).toEqual([404, 'application/json;charset=utf-8', '{"error":"no file README.md"}'])
    expect((await get('/api/file?path=src/none.ts')).status).toBe(404)
  })

  test('/api/log: the commits that changed a path', async () => {
    const dir = fixture()
    const { json } = start(dir)
    expect((await json('/api/log?path=src/job.ts')).map((c: { subject: string }) => c.subject)).toEqual(['base'])
    expect((await json('/api/log?path=README.md')).map((c: { subject: string }) => c.subject)).toEqual(['readme'])
  })

  test('bad requests: 400 for a missing or unsafe parameter, 404 for what is not there', async () => {
    const dir = fixture()
    const { get } = start(dir)
    const status = async (path: string) => {
      const r = await get(path)
      const body = await r.json()
      expect(body.error).toBeString()
      return r.status
    }
    expect(await status('/api/review')).toBe(400)
    expect(await status('/api/review?entry=nope')).toBe(404)
    expect(await status('/api/review?entry=branch:nope')).toBe(404)
    expect(await status('/api/file')).toBe(400)
    expect(await status(`/api/file?path=${encodeURIComponent('../x')}`)).toBe(400)
    expect(await status(`/api/file?path=${encodeURIComponent('src/../../x')}`)).toBe(400)
    expect(await status(`/api/file?path=${encodeURIComponent(`${dir}/src/job.ts`)}`)).toBe(400)
    expect(await status('/api/file?path=src/job.ts&entry=branch:wt/send')).toBe(400)
    expect(await status('/api/file?path=src/job.ts&entry=branch:wt/send&side=middle')).toBe(400)
    expect(await status('/api/file?path=src/job.ts&entry=branch:nope&side=head')).toBe(404)
    expect(await status('/api/log')).toBe(400)
    expect(await status(`/api/log?path=${encodeURIComponent('../x')}`)).toBe(400)
    expect(await status('/api/nope')).toBe(404)
  })
})

describe('guards and the app', () => {
  test("refuses a request whose Host isn't this server, as a DNS rebinding attack sends it", async () => {
    const { server, get } = start(fixture())
    expect((await get('/api/projects', { Host: 'evil.example' })).status).toBe(403)
    expect((await get('/api/projects', { Host: `evil.example:${server.port}` })).status).toBe(403)
    expect((await get('/api/projects', { Host: '127.0.0.1:1' })).status).toBe(403)
    expect((await get('/', { Host: 'evil.example' })).status).toBe(403)
    expect((await get('/api/projects', { Host: `localhost:${server.port}` })).status).toBe(200)
    expect((await get('/api/projects')).status).toBe(200)
  })

  test("refuses another site's page, even a blind request: browsers say where it comes from", async () => {
    const { get } = start(fixture())
    expect((await get('/api/project', { 'Sec-Fetch-Site': 'cross-site' })).status).toBe(403)
    expect((await get('/api/project', { 'Sec-Fetch-Site': 'same-site' })).status).toBe(403)
    expect((await get('/', { 'Sec-Fetch-Site': 'cross-site' })).status).toBe(403)
    expect((await get('/api/projects', { 'Sec-Fetch-Site': 'same-origin' })).status).toBe(200)
    expect((await get('/', { 'Sec-Fetch-Site': 'none' })).status).toBe(200)
  })

  test('listens on 127.0.0.1 only', () => {
    expect(start(fixture()).server.hostname).toBe('127.0.0.1')
  })

  test('serves the build, and its index.html for any other path', async () => {
    const { get } = start(fixture())
    const page = async (path: string) => {
      const r = await get(path)
      return [r.status, r.headers.get('content-type')?.split(';')[0], await r.text()]
    }
    const index = [200, 'text/html', '<!doctype html><p>treefy</p>']
    expect(await page('/')).toEqual(index)
    expect(await page('/app.js')).toEqual([200, 'text/javascript', 'console.log(1)\n'])
    expect(await page('/review/branch:wt%2Fsend')).toEqual(index)
    expect(await page('/none.js')).toEqual(index)
    expect(await page('/api')).toEqual(index)
  })

  test('no static path leaves the build', async () => {
    const { get } = start(fixture())
    for (const path of ['/..%2Fsecret.txt', '/..%5Csecret.txt', '/%2e%2e/secret.txt', '/../secret.txt', '/x/%2E%2E%2F%2E%2E%2Fsecret.txt']) {
      expect(await (await get(path)).text()).not.toContain('TOP SECRET')
    }
    expect((await get('/..%2Fsecret.txt')).status).toBe(400)
  })

  test('without a build, it says how to make one', () => {
    expect(() => serve({ root: fixture(), port: 0, dist: scratch() })).toThrow(/no build in .*: run `bun run build` in web\//)
  })
})
