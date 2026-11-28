import { describe, expect, test } from 'bun:test'
import { io } from '../cli/io'
import { branch, commit, git, repo, scratch } from '../test/fixture'
import { deleteLink, links, saveLink } from './notes'
import { prGraph } from './prs'

/** What `gh pr list --json …` prints, for the PRs given. */
const gh = (prs: object[]) => async () => JSON.stringify(prs)
const pr = (number: number, head: string, base: string, more: object = {}) => ({
  number,
  title: `PR ${number}`,
  state: 'OPEN',
  isDraft: false,
  baseRefName: base,
  headRefName: head,
  author: { login: 'sam' },
  createdAt: `2026-11-2${number}T10:00:00Z`,
  mergedAt: null,
  closedAt: null,
  url: `https://example.com/pull/${number}`,
  additions: 3,
  deletions: 1,
  files: [{ path: 'src/job.ts' }],
  body: '',
  ...more,
})

describe('prGraph: the PRs and the branches with none, as the PR atlas draws them', () => {
  test("GitHub's PRs: their states, drafts, a stack where one's base is another's head, and the PRs each names", async () => {
    const dir = repo({ 'src/job.ts': 'job\n' })
    const g = await prGraph(io, dir, gh([
      pr(1, 'auth', 'main', { state: 'MERGED', mergedAt: '2026-11-25T12:00:00Z' }),
      pr(2, 'retry', 'main', { body: 'Builds on #1; see also #9, which is not here.' }),
      pr(3, 'retry-ui', 'retry', { isDraft: true, title: 'Retry UI (#2)' }),
      pr(4, 'refunds', 'main', { state: 'CLOSED', closedAt: '2026-11-27T09:00:00Z', files: [{ path: 'src/pay.ts' }] }),
    ]))
    expect(g.base).toBe('main')
    expect(g.source).toBe('github')
    expect(g.prs.map((p) => [p.id, p.state, p.parent, p.mentions])).toEqual([
      ['pr:1', 'merged', undefined, []],
      ['pr:2', 'open', undefined, ['pr:1']],
      ['pr:3', 'draft', 'pr:2', ['pr:2']],
      ['pr:4', 'closed', undefined, []],
    ])
    expect(g.prs[0]).toEqual({
      id: 'pr:1', number: 1, title: 'PR 1', state: 'merged', base: 'main', head: 'auth', author: 'sam', created: '2026-11-21T10:00:00Z',
      closed: '2026-11-25T12:00:00Z', url: 'https://example.com/pull/1', additions: 3, deletions: 1, files: ['src/job.ts'], mentions: [],
    })
  })

  test('no PR hangs from itself: one into the base is stacked on none, and bases that go round stack until they would close the loop', async () => {
    const dir = repo({ 'src/job.ts': 'job\n' })
    const g = await prGraph(io, dir, gh([pr(1, 'dev', 'main'), pr(2, 'main', 'dev'), pr(3, 'x', 'y'), pr(4, 'y', 'x')]))
    expect(g.prs.map((p) => [p.id, p.parent])).toEqual([
      ['pr:1', undefined],
      ['pr:2', 'pr:1'],
      ['pr:3', 'pr:4'],
      ['pr:4', undefined],
    ])
  })

  test('branches here with no PR, each on the branch it was built on, else the base; a PR whose branch is here can be reviewed', async () => {
    const dir = repo({ 'src/job.ts': 'job\n' })
    branch(dir, 'retry', { 'src/job.ts': 'retry\n' })
    git(dir, 'checkout', '-qb', 'retry-ui', 'retry')
    commit(dir, { 'src/ui.ts': 'ui\n' }, 'retry ui')
    git(dir, 'checkout', '-q', 'main')
    branch(dir, 'docs-only', { 'README.md': 'hi\n' })
    commit(dir, { 'src/more.ts': 'more\n' }, 'main moves on')

    const g = await prGraph(io, dir, gh([pr(2, 'retry', 'main')]))
    expect(g.prs.map((p) => [p.id, p.state, p.base, p.parent, p.entry])).toEqual([
      ['pr:2', 'open', 'main', undefined, 'branch:retry'],
      ['branch:docs-only', 'local', 'main', undefined, 'branch:docs-only'],
      ['branch:retry-ui', 'local', 'retry', 'pr:2', 'branch:retry-ui'],
    ])
    const ui = g.prs.find((p) => p.id === 'branch:retry-ui')!
    expect([ui.title, ui.files, ui.additions, ui.deletions]).toEqual(['retry ui', ['src/ui.ts'], 1, 0])
  })

  test("with no gh, or a repo GitHub doesn't know, the branches alone", async () => {
    const dir = repo({ 'src/job.ts': 'job\n' })
    branch(dir, 'retry', { 'src/job.ts': 'retry\n' })
    const g = await prGraph(io, dir, async () => undefined)
    expect([g.source, g.prs.map((p) => p.id)]).toEqual(['local', ['branch:retry']])
  })
})

describe('links: the connections you draw between PRs', () => {
  test('kept in the store, one per pair, removed by its pair', () => {
    const store = `${scratch()}/treefy`
    expect(links(store)).toEqual([])
    saveLink(store, { from: 'pr:2', to: 'pr:4', note: 'same refund rules' })
    saveLink(store, { from: 'pr:2', to: 'pr:4', note: 'kept once' })
    saveLink(store, { from: 'pr:3', to: 'branch:x' })
    expect(links(store)).toEqual([{ from: 'pr:2', to: 'pr:4', note: 'kept once' }, { from: 'pr:3', to: 'branch:x' }])
    expect(deleteLink(store, 'pr:2', 'pr:4')).toBe(true)
    expect(deleteLink(store, 'pr:2', 'pr:4')).toBe(false)
    expect(links(store)).toEqual([{ from: 'pr:3', to: 'branch:x' }])
  })
})
