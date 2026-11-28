import type { Io } from '../src'
import type { Pr, PrGraph } from './app/types'

/** Runs the GitHub CLI in a folder: what it prints, or undefined when it can't (not installed, signed out, a repo GitHub doesn't know). */
export type Gh = (args: string[], cwd: string) => Promise<string | undefined>

export const gh: Gh = async (args, cwd) => {
  try {
    const p = Bun.spawn(['gh', ...args], { cwd, stdout: 'pipe', stderr: 'ignore' })
    const out = await new Response(p.stdout).text()
    return (await p.exited) === 0 ? out : undefined
  } catch {
    return undefined
  }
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
}

const FIELDS = 'number,title,state,isDraft,baseRefName,headRefName,author,createdAt,mergedAt,closedAt,url,additions,deletions,files,body'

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
  const heads = (await io.git(['-C', root, 'for-each-ref', '--format=%(refname:short)', 'refs/heads'])).split('\n').filter(Boolean)
  const base = await baseOf(io, root, heads)
  // The base as git finds it: its branch here, else origin's, where a clone has no branch of its own for it
  const ref = heads.includes(base) ? base : `origin/${base}`
  const raw = await run(['pr', 'list', '--state', 'all', '--limit', '100', '--json', FIELDS], root)
  let list: GhPr[] = []
  try {
    list = raw ? (JSON.parse(raw) as GhPr[]) : []
  } catch {}
  const numbers = new Set(list.map((p) => p.number))
  const here = new Set(heads)
  const prs: Pr[] = list
    .sort((a, b) => a.number - b.number)
    .map((p) => ({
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
      ...(here.has(p.headRefName) && { entry: `branch:${p.headRefName}` }),
    }))

  // A branch here that no PR comes from: built on the nearest branch whose tip it holds, the one furthest from the base
  const ahead = new Map<string, number>()
  const count = async (b: string) => ahead.get(b) ?? ahead.set(b, Number((await io.git(['-C', root, 'rev-list', '--count', `${ref}..${b}`])).trim() || 0)).get(b)!
  const tip = (b: string) => io.git(['-C', root, 'rev-parse', b]).then((x) => x.trim())
  const fromPr = new Set(prs.map((p) => p.head))
  for (const b of heads.filter((h) => h !== base && !fromPr.has(h)).sort()) {
    // A branch git can't read is left out, not the atlas
    try {
      if (!(await count(b))) continue
      const mine = await tip(b)
      const under = (await io.git(['-C', root, 'for-each-ref', '--merged', b, '--format=%(refname:short)', 'refs/heads'])).split('\n').filter((h) => h && h !== b && h !== base)
      let on = ref
      let best = 0
      for (const h of under) {
        const n = await count(h)
        if (n > best && (await tip(h)) !== mine) [on, best] = [h, n]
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
  return { base, source: raw === undefined ? 'local' : 'github', prs }
}
