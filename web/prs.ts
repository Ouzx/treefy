import type { Io } from '../src'
import type { Checks, Method, Pr, PrGraph } from './app/types'

/**
 * Runs the GitHub CLI in a folder, its arguments as a list, never through a shell: what it prints. It rejects with what gh said when it
 * fails: not installed, signed out, a repo GitHub doesn't know, or a refusal.
 */
export type Gh = (args: string[], cwd: string) => Promise<string>

export const gh: Gh = async (args, cwd) => {
  const p = Bun.spawn(['gh', ...args], { cwd, stdin: 'ignore', stdout: 'pipe', stderr: 'pipe' })
  const [out, err] = await Promise.all([new Response(p.stdout).text(), new Response(p.stderr).text()])
  if ((await p.exited) !== 0) throw new Error(err.trim() || `gh ${args.slice(0, 2).join(' ')} failed`)
  return out
}

/** A check as gh lists it: a check run (its status, then its conclusion) or a commit status (its state). */
interface GhCheck {
  name?: string
  context?: string
  status?: string
  conclusion?: string | null
  state?: string
  detailsUrl?: string | null
  targetUrl?: string | null
}

interface GhPr {
  number: number
  title: string
  state: 'OPEN' | 'CLOSED' | 'MERGED'
  isDraft: boolean
  baseRefName: string
  headRefName: string
  author?: { login: string } | null
  createdAt: string
  mergedAt?: string | null
  closedAt?: string | null
  url: string
  additions: number
  deletions: number
  files?: { path: string }[] | null
  body?: string | null
  statusCheckRollup?: GhCheck[] | null
  reviewDecision?: string | null
  mergeable?: string | null
  mergeStateStatus?: string | null
  updatedAt?: string | null
  headRefOid?: string | null
  autoMergeRequest?: { mergeMethod?: string } | null
}

const FIELDS = 'number,title,state,isDraft,baseRefName,headRefName,author,createdAt,mergedAt,closedAt,url,additions,deletions,files,body,statusCheckRollup,reviewDecision,mergeable,mergeStateStatus,updatedAt,headRefOid,autoMergeRequest'
const METHODS: Method[] = ['merge', 'squash', 'rebase']

/** How the repo merges a PR, as GitHub's own button picks it: the one you used last when the repo still allows it, else the first it allows. */
async function methodOf(run: Gh, root: string): Promise<Method | undefined> {
  try {
    const r = JSON.parse(await run(['repo', 'view', '--json', 'viewerDefaultMergeMethod,mergeCommitAllowed,squashMergeAllowed,rebaseMergeAllowed'], root))
    const allowed = METHODS.filter((m) => r[{ merge: 'mergeCommitAllowed', squash: 'squashMergeAllowed', rebase: 'rebaseMergeAllowed' }[m]] === true)
    const mine = String(r.viewerDefaultMergeMethod ?? '').toLowerCase() as Method
    return allowed.includes(mine) ? mine : allowed[0]
  } catch {
    return undefined
  }
}

const FAILED = ['FAILURE', 'ERROR', 'CANCELLED', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE']
const PASSED = ['SUCCESS', 'NEUTRAL', 'SKIPPED']

/** The checks rolled up: a run's conclusion once it completed, a status's state; a link only to a web page, since anyone's CI writes it. */
function checksOf(list: GhCheck[] | null | undefined): Checks | undefined {
  if (!list?.length) return undefined
  const c: Checks = { state: 'pass', pass: 0, fail: 0, pending: 0, failing: [] }
  for (const x of list) {
    const word = x.state ?? (x.status === 'COMPLETED' ? (x.conclusion ?? '') : '')
    const url = x.detailsUrl || x.targetUrl
    if (FAILED.includes(word)) c.failing.push({ name: x.name ?? x.context ?? 'a check', ...(url && /^https?:\/\//i.test(url) && { url }) })
    c[FAILED.includes(word) ? 'fail' : PASSED.includes(word) ? 'pass' : 'pending']++
  }
  c.state = c.fail ? 'fail' : c.pending ? 'pending' : 'pass'
  return c
}

const REVIEW: Record<string, Pr['review']> = { APPROVED: 'approved', CHANGES_REQUESTED: 'changes', REVIEW_REQUIRED: 'required' }
const MERGE: Record<string, Pr['merge']> = { DIRTY: 'conflicts', BEHIND: 'behind', BLOCKED: 'blocked', CLEAN: 'ready', HAS_HOOKS: 'ready', UNSTABLE: 'ready' }

/** The branch PRs merge into: origin's default, else main or master, else the one checked out. */
async function baseOf(io: Io, root: string, heads: string[]) {
  const origin = await io.git(['-C', root, 'symbolic-ref', '--short', 'refs/remotes/origin/HEAD']).catch(() => '')
  if (origin.trim()) return origin.trim().replace(/^origin\//, '')
  return heads.find((h) => h === 'main') ?? heads.find((h) => h === 'master') ?? (await io.git(['-C', root, 'symbolic-ref', '-q', '--short', 'HEAD'])).trim()
}

/**
 * The PRs and the branches with none, as the PR atlas draws them: GitHub's PRs through `gh`, each one's state, what its title or
 * body names (#n), and the one it's stacked on, whose head is its base; then each branch here no PR comes from, on the branch it was
 * built on, else the base. A PR or branch whose branch is here names its review entry.
 */
export async function prGraph(io: Io, root: string, run: Gh = gh): Promise<PrGraph> {
  // Each branch here, with its tip and its newest commit's date
  const refs = (await io.git(['-C', root, 'for-each-ref', '--format=%(refname:short)%00%(objectname)%00%(committerdate:iso-strict)', 'refs/heads'])).split('\n').filter(Boolean).map((l) => l.split('\0'))
  const heads = refs.map(([h]) => h!)
  const tips = new Map(refs.map(([h, tip, date]) => [h!, { tip: tip!, date: date! }]))
  const base = await baseOf(io, root, heads)
  // The base as git finds it: its branch here, else origin's, where a clone has no branch of its own for it
  const ref = heads.includes(base) ? base : `origin/${base}`
  const raw = await run(['pr', 'list', '--state', 'all', '--limit', '100', '--json', FIELDS], root).catch(() => undefined)
  let list: GhPr[] = []
  try {
    list = raw ? (JSON.parse(raw) as GhPr[]) : []
  } catch {}
  const numbers = new Set(list.map((p) => p.number))
  const here = new Set(heads)
  const prs: Pr[] = list
    .sort((a, b) => a.number - b.number)
    .map((p) => {
      const checks = checksOf(p.statusCheckRollup)
      const review = REVIEW[p.reviewDecision ?? '']
      const merge = p.mergeable === 'CONFLICTING' ? 'conflicts' : MERGE[p.mergeStateStatus ?? '']
      const auto = METHODS.find((m) => m === p.autoMergeRequest?.mergeMethod?.toLowerCase())
      return {
        id: `pr:${p.number}`,
        number: p.number,
        title: p.title,
        state: p.state === 'MERGED' ? 'merged' : p.state === 'CLOSED' ? 'closed' : p.isDraft ? 'draft' : 'open',
        base: p.baseRefName,
        head: p.headRefName,
        ...(p.author?.login && { author: p.author.login }),
        created: p.createdAt,
        ...((p.mergedAt ?? p.closedAt) && { closed: (p.mergedAt ?? p.closedAt)! }),
        url: p.url,
        additions: p.additions,
        deletions: p.deletions,
        files: (p.files ?? []).map((f) => f.path),
        mentions: [...new Set([...`${p.title}\n${p.body ?? ''}`.matchAll(/#(\d+)\b/g)].map((m) => Number(m[1])))].filter((n) => n !== p.number && numbers.has(n)).map((n) => `pr:${n}`),
        ...(here.has(p.headRefName) && { entry: `branch:${p.headRefName}`, tip: tips.get(p.headRefName)!.tip }),
        ...(p.headRefOid && { sha: p.headRefOid }),
        ...(p.updatedAt && { updated: p.updatedAt }),
        ...(checks && { checks }),
        ...(review && { review }),
        ...(merge && { merge }),
        ...(auto && { auto }),
      }
    })

  // A branch here that no PR comes from: built on the nearest branch whose tip it holds, the one furthest from the base
  const ahead = new Map<string, number>()
  const count = async (b: string) => ahead.get(b) ?? ahead.set(b, Number((await io.git(['-C', root, 'rev-list', '--count', `${ref}..${b}`])).trim() || 0)).get(b)!
  const fromPr = new Set(prs.map((p) => p.head))
  for (const b of heads.filter((h) => h !== base && !fromPr.has(h)).sort()) {
    // A branch git can't read is left out, not the atlas
    try {
      if (!(await count(b))) continue
      const mine = tips.get(b)!.tip
      const under = (await io.git(['-C', root, 'for-each-ref', '--merged', b, '--format=%(refname:short)', 'refs/heads'])).split('\n').filter((h) => h && h !== b && h !== base)
      let on = ref
      let best = 0
      for (const h of under) {
        const n = await count(h)
        if (n > best && tips.get(h)?.tip !== mine) [on, best] = [h, n]
      }
      const [subject, author, first] = await Promise.all([
        io.git(['-C', root, 'log', '-1', '--format=%s', b]),
        io.git(['-C', root, 'log', '-1', '--format=%an', b]),
        io.git(['-C', root, 'log', '--reverse', '--format=%cI', `${on}..${b}`]),
      ])
      const stat = (await io.git(['-C', root, 'diff', '--numstat', `${on}...${b}`])).split('\n').filter(Boolean).map((l) => l.split('\t'))
      prs.push({
        id: `branch:${b}`,
        title: subject.trim(),
        state: 'local',
        base: on === ref ? base : on,
        head: b,
        author: author.trim(),
        created: first.split('\n')[0]!.trim(),
        additions: stat.reduce((n, [a]) => n + (Number(a) || 0), 0),
        deletions: stat.reduce((n, [, d]) => n + (Number(d) || 0), 0),
        files: stat.map((s) => s[2]!),
        mentions: [],
        entry: `branch:${b}`,
        tip: mine,
        updated: tips.get(b)!.date,
      })
    } catch {}
  }

  // Stacked: on the one whose head is its base, an open one before a merged or closed one; never one into the base itself, nor one
  // that hangs, through others, from it already, as bases that go round (dev into main, main into dev) would have it
  const live = (p: Pr) => p.state !== 'merged' && p.state !== 'closed'
  const byId = new Map(prs.map((p) => [p.id, p]))
  const from = (q: Pr | undefined, p: Pr): boolean => !!q && (q === p || from(q.parent ? byId.get(q.parent) : undefined, p))
  for (const p of prs) {
    if (p.base === base) continue
    const under = prs.filter((q) => q !== p && q.head === p.base && !from(q, p)).sort((a, b) => Number(live(b)) - Number(live(a)))[0]
    if (under) p.parent = under.id
  }

  // Conflicts before any PR: each live branch here with the base, and the newest with each other, so two agents colliding shows early
  const mine = prs.filter((p) => p.tip && live(p))
  const meet = (p: Pr, other: string, files: string[]) => {
    if (files.length) (p.conflicts ??= []).push({ with: other, files })
  }
  const onBase = (await io.git(['-C', root, 'rev-parse', '--verify', '-q', `${ref}^{commit}`])).trim()
  if (onBase) for (const p of mine) meet(p, base, await clash(io, root, onBase, p.tip!))
  const newest = new Set([...mine].sort((a, b) => Date.parse(tips.get(b.head)!.date) - Date.parse(tips.get(a.head)!.date)).slice(0, PAIRED))
  const paired = mine.filter((p) => newest.has(p))
  for (const [i, a] of paired.entries())
    for (const b of paired.slice(i + 1)) {
      const files = await clash(io, root, a.tip!, b.tip!)
      meet(a, b.head, files)
      meet(b, a.head, files)
    }
  const method = raw === undefined ? undefined : await methodOf(run, root)
  return { base, source: raw === undefined ? 'local' : 'github', prs, ...(method && { method }) }
}

/** How many of the newest live branches here are checked against each other: 10 make 45 pairs. */
const PAIRED = 10

/**
 * What git's merge-tree finds conflicting between two commits, kept by their ids, since the answer never changes; none when git
 * can't merge them at all (no history in common).
 */
const clashes = new Map<string, string[]>()
async function clash(io: Io, root: string, a: string, b: string) {
  const key = [a, b].sort().join(' ')
  let files = clashes.get(key)
  if (!files) {
    // The tree a merge would write, then the files that conflict; nothing checked out, no ref moved
    const out = await io.git(['-C', root, 'merge-tree', '--write-tree', '--name-only', '--no-messages', '-z', a, b]).catch(() => undefined)
    if (out === undefined) return []
    files = out.split('\0').slice(1).filter(Boolean)
    if (clashes.size >= 5000) clashes.delete(clashes.keys().next().value!)
    clashes.set(key, files)
  }
  return files
}

/** Why an action on the PRs is refused, with the HTTP status that says so. */
export class Refusal extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

const object = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)

/**
 * Turns on auto-merge for an open PR, with the method you confirmed, for the head you saw: GitHub merges it once its checks and
 * reviews allow, at once when they already do, and never a head that moved since. What gh said, else why it was refused.
 */
export async function merge(run: Gh, root: string, g: PrGraph, input: unknown) {
  const ok = object(input) && Object.keys(input).sort().join() === 'method,number,sha' && Number.isInteger(input.number) && (input.number as number) > 0 && METHODS.includes(input.method as Method) && typeof input.sha === 'string' && /^([0-9a-f]{40}|[0-9a-f]{64})$/.test(input.sha)
  if (!ok) throw new Refusal(400, 'send {"number": <the PR>, "method": "merge", "squash" or "rebase", "sha": <the head commit you saw>}')
  const { number, method, sha } = input as { number: number; method: Method; sha: string }
  const p = g.prs.find((q) => q.number === number)
  if (!p) throw new Refusal(404, `no PR #${number}`)
  if (p.state !== 'open') throw new Refusal(409, `#${number} is ${p.state === 'draft' ? 'a draft' : p.state}: only an open PR merges`)
  if (p.sha !== sha) throw new Refusal(409, `#${number} has moved since you looked: read the PRs again`)
  return (await run(['pr', 'merge', String(number), '--auto', `--${method}`, '--match-head-commit', sha], root)).trim()
}
