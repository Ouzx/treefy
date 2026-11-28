import { describe, expect, test } from 'bun:test'
import { io } from '../cli/io'
import { branch, commit, git, repo, scratch } from '../test/fixture'
import { deleteLink, links, saveLink } from './notes'
import { prGraph, type Gh } from './prs'

/** What `gh pr list --json …` prints, for the PRs given. */
const gh = (prs: object[]): Gh => async () => JSON.stringify(prs)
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
    const g = await prGraph(io, dir, async () => {
      throw new Error('gh: no GitHub remote here')
    })
    expect([g.source, g.prs.map((p) => p.id)]).toEqual(['local', ['branch:retry']])
  })

  test("checks, reviews and merging, as GitHub rolls them up: a failing check names its run, a web page's only; what a field doesn't say is left out", async () => {
    const dir = repo({ 'src/job.ts': 'job\n' })
    const asked: string[][] = []
    const run = (c: object) => ({ __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'SUCCESS', detailsUrl: '', ...c })
    const status = (c: object) => ({ __typename: 'StatusContext', state: 'SUCCESS', targetUrl: '', ...c })
    const g = await prGraph(io, dir, async (args) => {
      asked.push(args)
      return JSON.stringify([
        pr(5, 'red', 'main', {
          statusCheckRollup: [run({ name: 'build' }), run({ name: 'lint', conclusion: 'FAILURE', detailsUrl: 'https://ci.example.com/run/2' }), status({ context: 'deploy', state: 'ERROR', targetUrl: 'javascript:alert(1)' }), run({ name: 'docs', conclusion: 'SKIPPED' })],
          reviewDecision: 'CHANGES_REQUESTED',
          mergeable: 'CONFLICTING',
          mergeStateStatus: 'DIRTY',
          updatedAt: '2026-11-27T08:00:00Z',
          headRefOid: 'a'.repeat(40),
        }),
        pr(6, 'slow', 'main', { statusCheckRollup: [run({ name: 'build', status: 'IN_PROGRESS', conclusion: '' }), status({ context: 'deploy', state: 'PENDING' }), run({ name: 'unit' })], reviewDecision: 'APPROVED', mergeable: 'MERGEABLE', mergeStateStatus: 'BEHIND' }),
        pr(7, 'green', 'main', { statusCheckRollup: [run({ name: 'build' }), run({ name: 'flaky', conclusion: 'NEUTRAL' })], reviewDecision: 'REVIEW_REQUIRED', mergeable: 'MERGEABLE', mergeStateStatus: 'BLOCKED' }),
        pr(8, 'quiet', 'main', { statusCheckRollup: [], reviewDecision: '', mergeable: 'UNKNOWN', mergeStateStatus: 'UNKNOWN' }),
        pr(9, 'ready', 'main', { statusCheckRollup: null, mergeable: 'MERGEABLE', mergeStateStatus: 'CLEAN' }),
      ])
    })
    expect(asked[0]!.join(' ')).toContain('statusCheckRollup,reviewDecision,mergeable,mergeStateStatus')
    expect(g.prs.map((p) => [p.id, p.checks, p.review, p.merge])).toEqual([
      ['pr:5', { state: 'fail', pass: 2, fail: 2, pending: 0, failing: [{ name: 'lint', url: 'https://ci.example.com/run/2' }, { name: 'deploy' }] }, 'changes', 'conflicts'],
      ['pr:6', { state: 'pending', pass: 1, fail: 0, pending: 2, failing: [] }, 'approved', 'behind'],
      ['pr:7', { state: 'pass', pass: 2, fail: 0, pending: 0, failing: [] }, 'required', 'blocked'],
      ['pr:8', undefined, undefined, undefined],
      ['pr:9', undefined, undefined, 'ready'],
    ])
    expect([g.prs[0]!.updated, g.prs[0]!.sha]).toEqual(['2026-11-27T08:00:00Z', 'a'.repeat(40)])
  })

  test("conflicts before any PR, by git's merge-tree: each live branch here with the base, and with each other, with the files", async () => {
    const dir = repo({ 'src/pay.ts': 'pay\n', 'src/job.ts': 'job\n', 'src/mail.ts': 'mail\n' })
    branch(dir, 'wt/refunds', { 'src/pay.ts': 'refunds\n' })
    branch(dir, 'wt/receipts', { 'src/pay.ts': 'receipts\n', 'src/mail.ts': 'receipts\n' })
    branch(dir, 'wt/jobs', { 'src/job.ts': 'jobs\n' })
    branch(dir, 'wt/mail', { 'src/mail.ts': 'mail, once\n' })
    branch(dir, 'old', { 'src/pay.ts': 'old\n' })
    commit(dir, { 'src/job.ts': 'main moves on\n' }, 'main moves on')
    const before = git(dir, 'for-each-ref')
    const g = await prGraph(io, dir, gh([pr(3, 'wt/refunds', 'main'), pr(4, 'old', 'main', { state: 'MERGED' })]))
    expect(g.prs.map((p) => [p.id, p.conflicts])).toEqual([
      ['pr:3', [{ with: 'wt/receipts', files: ['src/pay.ts'] }]],
      ['pr:4', undefined],
      ['branch:wt/jobs', [{ with: 'main', files: ['src/job.ts'] }]],
      ['branch:wt/mail', [{ with: 'wt/receipts', files: ['src/mail.ts'] }]],
      ['branch:wt/receipts', [{ with: 'wt/refunds', files: ['src/pay.ts'] }, { with: 'wt/mail', files: ['src/mail.ts'] }]],
    ])
    // Nothing checked out, no ref moved
    expect([git(dir, 'for-each-ref'), git(dir, 'status', '--porcelain')]).toEqual([before, ''])
  })

  test('only the ten newest live branches here are paired, so the cost stays bounded; each still meets the base', async () => {
    const dir = repo({ 'src/pay.ts': 'pay\n' })
    const at = process.env.GIT_COMMITTER_DATE
    try {
      // wt/b0 is the oldest; it and wt/b1 change one line differently
      for (let i = 0; i < 11; i++) {
        process.env.GIT_COMMITTER_DATE = `2026-11-${10 + i}T10:00:00Z`
        branch(dir, `wt/b${i}`, i < 2 ? { 'src/pay.ts': `pay ${i}\n` } : { [`src/b${i}.ts`]: `${i}\n` })
      }
    } finally {
      if (at === undefined) delete process.env.GIT_COMMITTER_DATE
      else process.env.GIT_COMMITTER_DATE = at
    }
    const g = await prGraph(io, dir, gh([]))
    const of = (id: string) => g.prs.find((p) => p.id === id)!.conflicts
    expect([of('branch:wt/b0'), of('branch:wt/b1')]).toEqual([undefined, undefined])
  })

  test("the repo's merge method, as GitHub's own button picks it: yours when the repo allows it, else the first it allows; and a PR's auto-merge", async () => {
    const dir = repo({ 'src/job.ts': 'job\n' })
    const method = async (view: object | Error) =>
      (
        await prGraph(io, dir, async (args) => {
          if (args[0] !== 'repo') return JSON.stringify([pr(1, 'a', 'main', { autoMergeRequest: { mergeMethod: 'REBASE' } }), pr(2, 'b', 'main', { autoMergeRequest: null })])
          if (view instanceof Error) throw view
          expect(args).toEqual(['repo', 'view', '--json', 'viewerDefaultMergeMethod,mergeCommitAllowed,squashMergeAllowed,rebaseMergeAllowed'])
          return JSON.stringify(view)
        })
      ).method
    const all = { mergeCommitAllowed: true, squashMergeAllowed: true, rebaseMergeAllowed: true }
    expect(await method({ ...all, viewerDefaultMergeMethod: 'SQUASH' })).toBe('squash')
    expect(await method({ ...all, mergeCommitAllowed: false, viewerDefaultMergeMethod: 'MERGE' })).toBe('squash')
    expect(await method({ ...all, mergeCommitAllowed: false, squashMergeAllowed: false, viewerDefaultMergeMethod: 'MERGE' })).toBe('rebase')
    expect(await method(new Error('gh: HTTP 403'))).toBeUndefined()
    const g = await prGraph(io, dir, gh([pr(1, 'a', 'main', { autoMergeRequest: { mergeMethod: 'SQUASH' } }), pr(2, 'b', 'main', { autoMergeRequest: null })]))
    expect(g.prs.map((p) => p.auto)).toEqual(['squash', undefined])
    // No gh, no method
    expect((await prGraph(io, dir, async () => Promise.reject(new Error('no gh')))).method).toBeUndefined()
  })

  test("each branch here names its tip and its newest commit's date, so the app can tell what's new", async () => {
    const dir = repo({ 'src/job.ts': 'job\n' })
    branch(dir, 'retry', { 'src/job.ts': 'retry\n' })
    branch(dir, 'solo', { 'src/solo.ts': 'solo\n' })
    const g = await prGraph(io, dir, gh([pr(2, 'retry', 'main', { updatedAt: '2026-11-27T08:00:00Z' })]))
    const tip = (b: string) => git(dir, 'rev-parse', b).trim()
    const date = (b: string) => git(dir, 'log', '-1', '--format=%cI', b).trim()
    expect(g.prs.map((p) => [p.id, p.tip, p.updated])).toEqual([
      ['pr:2', tip('retry'), '2026-11-27T08:00:00Z'],
      ['branch:solo', tip('solo'), date('solo')],
    ])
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
