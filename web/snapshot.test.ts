import { describe, expect, test } from 'bun:test'
import { basename } from 'node:path'
import { io } from '../cli/io'
import { branch, commit, git, repo, scratch, t, write } from '../test/fixture'
import { fileKey, type Snapshot } from './app/types'
import { snapshot } from './snapshot'

const JOB = t('export function send(batch: string[]) {', '  return batch.length', '}', '')
const SEND = JOB.replace('batch.length', 'batch.length > 0')
const LINES = t('one', 'two', 'three', 'four', 'five', '')
/** Code that could close the page's script, and a character a bad decode leaves. */
const UTIL = "export const tag = '</script><!--'\n// \uFFFD\n"
const DOC = t('# Uploads', '', '```text', 'Upload job (src/job.ts)', '├── tag it → `src/util.ts`', '└── send it → src/job.ts#send, else src/missing.ts', '```', '')

/** A fake build: a page with a stylesheet, the app's script, and a script from elsewhere. */
const build = () =>
  `${write(scratch(), {
    'dist/index.html': t(
      '<!doctype html><html><head>',
      '<link rel="stylesheet" crossorigin href="./app.css">',
      '<script src="https://example.com/x.js"></script>',
      '<script type="module" crossorigin src="./app.js"></script>',
      '</head><body></body></html>',
    ),
    'dist/app.css': 'body{color:red}.a:after{content:"</style>"}\n',
    'dist/app.js': 'document.body.textContent="</script>"+window.TREEFY_SNAPSHOT\n',
  })}/dist`

/** A repo with a branch that edits and renames, a worktree elsewhere with a change, a change of its own, and a tree doc. */
const fixture = () => {
  const dir = repo({ 'src/job.ts': JOB, 'src/old.ts': LINES, 'src/util.ts': UTIL, 'docs/job.md': DOC })
  branch(dir, 'wt/send', { 'src/job.ts': SEND, 'src/old.ts': null, 'src/new.ts': LINES.replace('five', 'five!') })
  commit(dir, { 'README.md': 'treefy\n' }, 'readme')
  const other = `${scratch()}/wt-x`
  git(dir, 'worktree', 'add', '-q', '-b', 'wt/x', other, 'main')
  write(other, { 'src/job.ts': 'elsewhere\n' })
  write(dir, { 'src/job.ts': 'on disk\n' })
  return { dir, other }
}

/** The data a page holds, as the app reads it. */
const data = (html: string) => JSON.parse(/<script>window\.TREEFY_SNAPSHOT = (.*?)<\/script>/s.exec(html)![1]!) as Snapshot

describe('snapshot', () => {
  test('holds the project, a review of every entry, the files they read and the logs of the flows', async () => {
    const { dir, other } = fixture()
    const name = basename(dir)
    const out = data(await snapshot(io, [dir], { commits: 2, dist: build() }))
    expect(Object.keys(out.projects)).toEqual([name])
    const p = out.projects[name]!
    const me = `worktree:~/${name}`
    // The other worktree is in a temp folder of its own: /tmp/treefy-…/wt-x
    const them = `worktree:${other.replace(/^\/(home\/[^/]+|tmp)\//, '~/')}`
    const [head, first] = [git(dir, 'rev-parse', 'HEAD').trim(), git(dir, 'rev-parse', 'HEAD~').trim()]
    expect(p.project.entries.map((e) => e.id)).toEqual(['branch:wt/send', me, them, `commit:${head}`, `commit:${first}`])
    expect(Object.keys(p.reviews)).toEqual(p.project.entries.map((e) => e.id))
    expect(p.reviews[me]!.target).toEqual({ kind: 'worktree', path: `~/${name}` })
    expect(p.files).toEqual({
      [fileKey('src/job.ts', { entry: 'branch:wt/send', side: 'head' })]: SEND,
      [fileKey('src/job.ts', { entry: 'branch:wt/send', side: 'base' })]: JOB,
      [fileKey('src/new.ts', { entry: 'branch:wt/send', side: 'head' })]: LINES.replace('five', 'five!'),
      [fileKey('src/old.ts', { entry: 'branch:wt/send', side: 'base' })]: LINES,
      [fileKey('src/job.ts', { entry: me, side: 'head' })]: 'on disk\n',
      [fileKey('src/job.ts', { entry: me, side: 'base' })]: JOB,
      [fileKey('src/job.ts', { entry: them, side: 'head' })]: 'elsewhere\n',
      [fileKey('src/job.ts', { entry: them, side: 'base' })]: JOB,
      [fileKey('README.md', { entry: `commit:${head}`, side: 'head' })]: 'treefy\n',
      // The first commit has no base
      [fileKey('src/job.ts', { entry: `commit:${first}`, side: 'head' })]: JOB,
      [fileKey('src/old.ts', { entry: `commit:${first}`, side: 'head' })]: LINES,
      [fileKey('src/util.ts', { entry: `commit:${first}`, side: 'head' })]: UTIL,
      // The flows from the working tree, and the files their code references name, if there
      [fileKey('docs/job.md')]: DOC,
      [fileKey('src/util.ts')]: UTIL,
      [fileKey('src/job.ts')]: 'on disk\n',
    })
    expect(Object.keys(p.logs)).toEqual(['docs/job.md'])
    expect(p.logs['docs/job.md']!.map((c) => c.subject)).toEqual(['base'])
  })

  test('holds no absolute path: a root is ~/<name>, any other home or temp folder ~', async () => {
    const { dir, other } = fixture()
    const html = await snapshot(io, [dir], { commits: 1, dist: build() })
    expect(html).not.toContain(dir)
    expect(html).not.toContain(other)
    expect(html).not.toMatch(/(?<![\w~])\/(tmp|home)\//)
    expect(html).toContain(`"id":"worktree:~/${basename(dir)}"`)
  })

  test('holds several repos, each under its name', async () => {
    const [a, b] = [repo({ 'a.ts': 'a\n' }), repo({ 'b.ts': 'b\n' })]
    const out = data(await snapshot(io, [a, b], { dist: build() }))
    expect(Object.keys(out.projects)).toEqual([basename(a), basename(b)])
    await expect(snapshot(io, [a, a], { dist: build() })).rejects.toThrow(`two repos are named ${basename(a)}`)
  })

  test("inlines the build's script and stylesheet, after the data, so nothing in them or the data closes their tag", async () => {
    const { dir } = fixture()
    const html = await snapshot(io, [dir], { commits: 1, dist: build() })
    const json = /<script>window\.TREEFY_SNAPSHOT = (.*?)<\/script>/s.exec(html)![1]!
    expect(json).not.toContain('<')
    expect(json).not.toContain('\uFFFD')
    expect(json).toContain(String.raw`'\u003c/script>\u003c!--'\n// \ufffd\n`)
    expect(html).toContain('<style>body{color:red}.a:after{content:"<\\/style>"}\n</style>')
    expect(html).toContain('<script type="module" crossorigin>document.body.textContent="\\x3C/script>"+window.TREEFY_SNAPSHOT\n</script>')
    expect(html).toContain('<script src="https://example.com/x.js"></script>')
    expect(html.indexOf('window.TREEFY_SNAPSHOT =')).toBeLessThan(html.indexOf('<script src="https://example.com/x.js">'))
    expect(html).not.toContain('app.js')
    expect(html).not.toContain('app.css')
    // Every tag the page opens, it closes where it meant to
    expect(html.match(/<\/script>/g)).toHaveLength(3)
  })

  test('without a build, it says how to make one', async () => {
    await expect(snapshot(io, [repo({ 'a.ts': 'a\n' })], { dist: scratch() })).rejects.toThrow(/no build in .*: run `bun run build` in web\//)
  })
})
