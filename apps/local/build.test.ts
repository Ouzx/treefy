import { expect, test } from 'bun:test'
import { mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { repo, scratch } from '../../packages/core/test/fixture'
import { build, fresh, source } from './build'
import { serve } from './server'

/** The scripts a built page loads, by their text. */
const scripts = (dir: string) => [...readFileSync(`${dir}/index.html`, 'utf8').matchAll(/<script[^>]* src="\.\/([^"]+)"/g)].map((m) => readFileSync(`${dir}/${m[1]}`, 'utf8'))

// What only the highlighter holds: a theme's name and a grammar's
const SHIKI = /github-dark-default|displayName\\?["']?\s*:\s*\\?["']TypeScript/

test("the build: the page's script is the app, the highlighter a worker beside it, each grammar a file it reads when first needed; a snapshot's page holds it all in one script", async () => {
  const dist = `${scratch()}/dist`
  await build(dist)
  const [app, ...more] = scripts(dist)
  expect(more).toEqual([])
  expect(app).not.toMatch(SHIKI)
  expect(app!.length).toBeLessThan(600_000)
  const files = readdirSync(dist)
  expect(readFileSync(`${dist}/worker.js`, 'utf8')).not.toContain('displayName')
  for (const lang of ['typescript', 'tsx', 'rust', 'markdown']) expect(files.filter((f) => f.startsWith(`${lang}-`) && f.endsWith('.js'))).toHaveLength(1)
  // A snapshot opens with no server to read a chunk from
  const [page, ...rest] = scripts(`${dist}/page`)
  expect(rest).toEqual([])
  expect(page).toMatch(SHIKI)
  expect(readdirSync(`${dist}/page`).filter((f) => f.endsWith('.js'))).toHaveLength(1)
  // Stamped with what it was made from, so treefy web builds again once a pull changes the app
  expect(readFileSync(`${dist}/source`, 'utf8')).toBe(source())
})

test('a build is fresh while it was made from the code as it is: one stamped from other code, or from before stamps, or none at all, is built again', () => {
  const dist = `${scratch()}/dist`
  expect(fresh(dist)).toBe(false)
  mkdirSync(dist)
  writeFileSync(`${dist}/index.html`, '<!doctype html>')
  expect(fresh(dist)).toBe(false)
  writeFileSync(`${dist}/source`, 'older')
  expect(fresh(dist)).toBe(false)
  writeFileSync(`${dist}/source`, source())
  expect(fresh(dist)).toBe(true)
  rmSync(`${dist}/index.html`)
  expect(fresh(dist)).toBe(false)
})

test('the dev server, whose HTML import leaves the worker out, builds it when a page starts it, and serves the files it reads', async () => {
  process.env.XDG_CONFIG_HOME = scratch()
  const server = serve({ root: repo({ 'a.ts': 'a\n' }), port: 0, dev: true, warm: false })
  try {
    const get = (path: string) => fetch(`http://127.0.0.1:${server.port}${path}`)
    const started = await get('/worker.js')
    expect([started.status, started.headers.get('content-type')]).toEqual([200, 'text/javascript;charset=utf-8'])
    // A grammar it reads the first time a file needs it
    const grammar = /import\(\s*"\.\/([\w-]+\.js)"\s*\)/.exec(await started.text())![1]
    expect(await (await get(`/${grammar}`)).text()).toContain('displayName')
    expect((await get('/elsewhere.js')).status).toBe(404)
  } finally {
    server.stop(true)
  }
})
