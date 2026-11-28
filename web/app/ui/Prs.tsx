import { signal } from '@preact/signals'
import { Fragment } from 'preact'
import { useEffect, useMemo, useState } from 'preact/hooks'
import { stackOf } from '../lib/prs'
import { ago, fuzzy, plural, store as kept } from '../lib/util'
import { go, name, patch, src, toast, writeNote } from '../store'
import type { Checks, Pr, PrGraph, PrLink } from '../types'
import { Badge } from './bits'
import { Branch, Check, ChevronRight, Code, External, Link, Message, Search, X } from './icons'
import { typing } from './Review'

export const STATES: Pr['state'][] = ['open', 'draft', 'local', 'merged', 'closed']
const WORD: Record<Pr['state'], string> = { open: 'open', draft: 'draft', local: 'branch, no PR', merged: 'merged', closed: 'closed' }
const TONE: Record<Pr['state'], 'green' | 'blue' | 'purple' | 'red' | undefined> = { open: 'green', draft: undefined, local: 'blue', merged: 'purple', closed: 'red' }

const branches = (n: number) => `${n} ${n === 1 ? 'branch' : 'branches'}`

/** Which PR states the atlas shows, kept in this browser. */
export const shownStates = () => new Set(kept.get<Pr['state'][]>('treefy:pr-states', STATES))

/** What GitHub says of merging a PR, and of its reviews, as a badge's words and tone. */
const MERGE: Record<NonNullable<Pr['merge']>, [string, string]> = { conflicts: ['conflicts', 'red'], behind: ['behind', 'amber'], blocked: ['blocked', 'outline'], ready: ['ready to merge', 'green'] }
const REVIEW: Record<NonNullable<Pr['review']>, [string, string]> = { approved: ['approved', 'green'], changes: ['changes requested', 'red'], required: ['review required', 'amber'] }

/** A PR's checks as one glyph: a tick when all pass, a cross when one fails, a pulsing dot while one runs. */
export function CheckDot({ c }: { c?: Checks }) {
  if (!c) return null
  const all = plural(c.pass + c.fail + c.pending, 'check')
  const words = c.state === 'fail' ? `${c.fail} of ${all} failing` : c.state === 'pending' ? `${c.pending} of ${all} running` : `${all} passing`
  return (
    <span key={c.state} class={`pchk ${c.state}`} title={words} role="img" aria-label={words}>
      {c.state === 'pass' ? <Check size={10} /> : c.state === 'fail' ? <X size={10} /> : null}
    </span>
  )
}

/** What makes a PR news: its branch's tip here, its head on GitHub, its last change there, its checks, reviews and merging. */
const stamp = (p: Pr) => [p.tip, p.sha, p.updated, p.checks?.state, p.review, p.merge].join('|')

/** Each PR's stamp when you last looked at it, kept in this browser per project; a first visit takes every PR as seen. */
let looked: { at: string; seen: Record<string, string> } | undefined
function seenOf(g: PrGraph) {
  const key = `treefy:looked:${name.value}`
  if (looked?.at !== key) {
    const saved = kept.get<Record<string, string> | null>(key, null)
    looked = { at: key, seen: saved ?? Object.fromEntries(g.prs.map((p) => [p.id, stamp(p)])) }
    if (!saved) kept.set(key, looked.seen)
  }
  return looked
}
/** Whether a PR changed since you last looked at it; and looking at it, which keeps it seen. */
export const isNews = (g: PrGraph, p: Pr) => seenOf(g).seen[p.id] !== stamp(p)
export function look(g: PrGraph, p: Pr) {
  const l = seenOf(g)
  l.seen = { ...l.seen, [p.id]: stamp(p) }
  kept.set(l.at, l.seen)
}

/**
 * The PR atlas's side: where its PRs come from, which states show, the list to find one in, and the one picked: its stack, what it
 * names and what names it, the links you drew, the flows it touches, and what to do with it.
 */
export function PrSide({
  g,
  links,
  sel,
  states,
  setStates,
  flowsOf,
  connecting,
  setConnecting,
  reload,
}: {
  g?: PrGraph
  links: PrLink[]
  sel?: string
  states: ReadonlySet<Pr['state']>
  setStates: (s: Set<Pr['state']>) => void
  flowsOf: (pr: Pr) => { path: string; title: string }[]
  connecting?: string
  setConnecting: (id?: string) => void
  reload: (again?: boolean) => void
}) {
  const [q, setQ] = useState('')
  const [, seen] = useState(0)
  const pr = sel ? g?.prs.find((p) => p.id === sel) : undefined
  // Picking a PR is looking at it: what was new about it no longer is
  useEffect(() => {
    if (g && pr && isNews(g, pr)) (look(g, pr), seen((n) => n + 1))
  }, [g, pr])
  if (!g) return <div class="prside muted">Reading the PRs…</div>
  const byId = new Map(g.prs.map((p) => [p.id, p]))
  const flip = (s: Pr['state']) => {
    const n = new Set(states)
    if (!n.delete(s)) n.add(s)
    kept.set('treefy:pr-states', [...n])
    setStates(n)
  }
  const list = g.prs.filter((p) => states.has(p.state) && (!q.trim() || fuzzy(q, `${p.number ?? ''} ${p.title} ${p.head} ${p.author ?? ''}`))).sort((a, b) => STATES.indexOf(a.state) - STATES.indexOf(b.state) || Date.parse(b.created) - Date.parse(a.created))
  const word = (id: string) => {
    const p = byId.get(id)
    return p ? (p.number ? `#${p.number} ${p.title}` : p.head) : id
  }
  const pick = (id: string) => patch({ pr: id })
  const unlink = (l: PrLink) =>
    src.value
      .deleteLink(name.value, l.from, l.to)
      .then(() => reload())
      .catch((e: unknown) => toast(e instanceof Error ? e.message : String(e)))
  return (
    <div class="prside">
      <div class="head">
        <div>
          <div style={{ fontWeight: 600, letterSpacing: '-0.02em' }}>PR atlas</div>
          <div class="muted" style={{ fontSize: '13px' }}>
            {plural(g.prs.filter((p) => p.number).length, 'PR')} from {g.source === 'github' ? 'GitHub' : 'no GitHub here'}, {branches(g.prs.filter((p) => !p.number).length)} with none, into <span class="mono">{g.base}</span>
          </div>
        </div>
        <div class="pstates" role="group" aria-label="The states to show">
          {STATES.map((s) => (
            <button type="button" key={s} class={`pstate ${s} ${states.has(s) ? 'on' : ''}`} aria-pressed={states.has(s)} onClick={() => flip(s)}>
              <span class="pdot" /> {s} <span class="faint num">{g.prs.filter((p) => p.state === s).length}</span>
            </button>
          ))}
        </div>
        <div style={{ position: 'relative' }}>
          <span style={{ position: 'absolute', left: '10px', top: '9px', color: 'var(--fg-3)' }}>
            <Search size={15} />
          </span>
          <input class="input" style={{ paddingLeft: '32px' }} placeholder="Find a PR or a branch" value={q} onInput={(e) => setQ(e.currentTarget.value)} aria-label="Find a PR or a branch" />
        </div>
        <button type="button" class="btn small ghost" onClick={() => reload(true)} title="Read the PRs from GitHub again">
          Read again
        </button>
      </div>
      {connecting && (
        <div class="pconnect">
          Press the PR to connect <b>{word(connecting)}</b> to.
          <button type="button" class="btn small ghost" onClick={() => setConnecting(undefined)}>
            Cancel
          </button>
        </div>
      )}
      {pr && (
        <div class="pcard" data-at={JSON.stringify({ pr: pr.id })}>
          <div class="pct">
            <span class={`pdot ${pr.state}`} />
            <b>{pr.number ? `#${pr.number} ` : ''}{pr.title}</b>
          </div>
          <div class="pmeta">
            <Badge tone={TONE[pr.state]}>{WORD[pr.state]}</Badge>
            {pr.review && <Badge tone={REVIEW[pr.review][1]}>{REVIEW[pr.review][0]}</Badge>}
            {pr.merge && <Badge tone={MERGE[pr.merge][1]}>{MERGE[pr.merge][0]}</Badge>}
            <span class="mono">
              {pr.base} ← {pr.head}
            </span>
          </div>
          {pr.checks && (
            <div class="prow">
              <span class="faint">Checks</span>
              <CheckDot c={pr.checks} />
              <span>
                {pr.checks.state === 'pass' ? `all ${pr.checks.pass} passing` : [pr.checks.pass && `${pr.checks.pass} passing`, pr.checks.fail && `${pr.checks.fail} failing`, pr.checks.pending && `${pr.checks.pending} running`].filter(Boolean).join(', ')}
              </span>
              {pr.checks.failing.map((f, i) =>
                f.url ? (
                  <a key={i} class="linkish pfail" href={f.url} target="_blank" rel="noreferrer noopener" title={`Open the run of ${f.name}`}>
                    {f.name} <External size={11} />
                  </a>
                ) : (
                  <span key={i} class="pfail">
                    {f.name}
                  </span>
                ),
              )}
            </div>
          )}
          {pr.conflicts?.map((c) => {
            const other = g.prs.find((p) => p.head === c.with && p.tip && p.id !== pr.id)
            return (
              <div class="prow pclash" key={c.with}>
                <span class="faint">Conflicts with</span>
                {other ? (
                  <button type="button" class="linkish" onClick={() => pick(other.id)}>
                    {c.with}
                  </button>
                ) : (
                  <span class="mono">{c.with}</span>
                )}
                <span class="faint">in</span>
                {c.files.slice(0, 6).map((f) => (
                  <span key={f} class="chip mono">
                    {f}
                  </span>
                ))}
                {c.files.length > 6 && <span class="faint">and {c.files.length - 6} more</span>}
              </div>
            )
          })}
          <div class="pmeta faint">
            {pr.author && <span>{pr.author}</span>}
            <span>opened {ago(pr.created)}</span>
            {pr.closed && <span>{pr.state === 'merged' ? 'merged' : 'closed'} {ago(pr.closed)}</span>}
            <span>
              <span class="plus">+{pr.additions}</span> <span class="minus">−{pr.deletions}</span> in {plural(pr.files.length, 'file')}
            </span>
          </div>
          {flowsOf(pr).length > 0 && (
            <div class="prow">
              <span class="faint">Flows</span>
              {flowsOf(pr).map((f) => (
                <button type="button" key={f.path} class="chip link" onClick={() => go({ view: 'docs', doc: f.path })}>
                  {f.title}
                </button>
              ))}
            </div>
          )}
          {pr.parent && (
            <div class="prow">
              <span class="faint">Stacked on</span>
              <button type="button" class="linkish" onClick={() => pick(pr.parent!)}>
                {word(pr.parent)}
              </button>
            </div>
          )}
          {g.prs.some((p) => p.parent === pr.id) && (
            <div class="prow">
              <span class="faint">Under it</span>
              {g.prs
                .filter((p) => p.parent === pr.id)
                .map((p) => (
                  <button type="button" key={p.id} class="linkish" onClick={() => pick(p.id)}>
                    {word(p.id)}
                  </button>
                ))}
            </div>
          )}
          {(pr.mentions.length > 0 || g.prs.some((p) => p.mentions.includes(pr.id))) && (
            <div class="prow">
              <span class="faint">Names</span>
              {[...pr.mentions, ...g.prs.filter((p) => p.mentions.includes(pr.id)).map((p) => p.id)].map((m) => (
                <button type="button" key={m} class="linkish" onClick={() => pick(m)}>
                  {word(m)}
                </button>
              ))}
            </div>
          )}
          {links.some((l) => l.from === pr.id || l.to === pr.id) && (
            <div class="prow">
              <span class="faint">Your links</span>
              {links
                .filter((l) => l.from === pr.id || l.to === pr.id)
                .map((l) => {
                  const other = l.from === pr.id ? l.to : l.from
                  return (
                    <span key={`${l.from}>${l.to}`} class="plink">
                      <button type="button" class="linkish" onClick={() => pick(other)}>
                        {word(other)}
                      </button>
                      <button type="button" class="iconbtn sm" title="Remove the link" aria-label="Remove the link" onClick={() => void unlink(l)}>
                        <X size={12} />
                      </button>
                    </span>
                  )
                })}
            </div>
          )}
          <div class="pact">
            {pr.entry && (
              <button type="button" class="btn small" onClick={() => go({ view: 'review', entry: pr.entry })}>
                <Code size={14} /> Review it
              </button>
            )}
            {pr.url && (
              <a class="btn small ghost" href={pr.url} target="_blank" rel="noreferrer noopener">
                <External size={14} /> GitHub
              </a>
            )}
            <button type="button" class="btn small ghost" onClick={() => writeNote({ pr: pr.id })}>
              <Message size={14} /> Note
            </button>
            <button type="button" class="btn small ghost" onClick={() => setConnecting(pr.id)} title="Draw a link from it to another PR">
              <Link size={14} /> Link to…
            </button>
          </div>
        </div>
      )}
      <div class="scroll plist">
        {list.map((p) => (
          <button type="button" key={p.id} data-at={JSON.stringify({ pr: p.id })} class={`pitem ${p.id === sel ? 'on' : ''} ${isNews(g, p) ? 'news' : ''}`} onClick={() => pick(p.id)} title={isNews(g, p) ? 'New since you looked' : undefined}>
            <span class={`pdot ${p.state}`} />
            <span class="pbody">
              <span class="nm">
                {p.number ? `#${p.number} ` : ''}
                {p.title}
              </span>
              <span class="pth">
                {p.parent ? <Branch size={11} /> : null} {p.head}
                {p.author ? ` · ${p.author}` : ''}
                {p.conflicts ? (
                  <span class="ptag conflicts" title={p.conflicts.map((c) => `${c.with}: ${c.files.join(', ')}`).join('\n')}>
                    {p.conflicts.length > 1 ? `${p.conflicts.length} conflicts` : `conflicts with ${p.conflicts[0]!.with}`}
                  </span>
                ) : (
                  p.merge === 'conflicts' && <span class="ptag conflicts">conflicts</span>
                )}
                {p.merge === 'behind' && <span class="ptag behind">behind</span>}
              </span>
            </span>
            <CheckDot c={p.checks} />
          </button>
        ))}
        {!list.length && <p class="faint" style={{ padding: '12px 16px', fontSize: '13px' }}>{g.prs.length ? 'None in the states shown.' : 'No PRs, and no branches with work of their own.'}</p>}
      </div>
    </div>
  )
}

/** The PR graph outside the atlas, by project: the strip over a stacked review reads it. */
export const graph = signal<{ at: string; g: PrGraph } | undefined>(undefined)
/** Reads the project's PRs: the copy the server kept, at once, then the one built behind it when it differs. */
export async function readPrs(again = false) {
  const at = name.value
  const put = (g: PrGraph) => void (name.value === at && (graph.value = { at, g }))
  put(await src.value.prs(at, again, put))
}

/** Opens a PR of a stack: its review when its branch is here, else its card in the PR atlas. */
const openPr = (p: Pr) => go(p.entry ? { view: 'review', entry: p.entry } : { view: 'prs', pr: p.id })

/** The stack over a stacked branch's review, from the bottom up, each with its state and checks, this one lit; Shift+J opens the one above, Shift+K the one below. */
export function PrStack({ entry }: { entry?: string }) {
  const g = graph.value?.at === name.value ? graph.value.g : undefined
  useEffect(() => {
    if (!g) readPrs().catch(() => {})
  }, [g])
  const chain = useMemo(() => (g && entry ? stackOf(g.prs, entry) : undefined), [g, entry])
  const at = chain?.findIndex((p) => p.entry === entry) ?? -1
  useEffect(() => {
    if (!chain) return
    const keys = (e: KeyboardEvent) => {
      if (!e.shiftKey || e.metaKey || e.ctrlKey || e.altKey || (e.key !== 'J' && e.key !== 'K') || typing(e) || document.querySelector('.scrim, :popover-open')) return
      const next = chain[at + (e.key === 'J' ? 1 : -1)]
      if (!next) return
      e.preventDefault()
      openPr(next)
    }
    document.addEventListener('keydown', keys)
    return () => document.removeEventListener('keydown', keys)
  }, [chain, at])
  if (!chain) return null
  return (
    <nav class="pstack" aria-label="The stack this branch is in, from the bottom up">
      <span class="faint">Stack</span>
      <span class="mono faint">{chain[0]!.base}</span>
      {chain.map((p, i) => (
        <Fragment key={p.id}>
          <ChevronRight size={12} class="pstk-sep" />
          <button
            type="button"
            class={`pstk ${i === at ? 'on' : ''}`}
            aria-current={i === at ? 'page' : undefined}
            title={`${p.number ? `#${p.number} ` : ''}${p.title}: ${WORD[p.state]}${i === at ? '' : p.entry ? '; press to review it' : '; press to see it in the PR atlas'}`}
            onClick={() => openPr(p)}
          >
            <span class={`pdot ${p.state}`} />
            <span class="pstk-n">{p.number ? `#${p.number}` : p.head}</span>
            {p.number ? <span class="pstk-t">{p.title}</span> : null}
            <CheckDot c={p.checks} />
          </button>
        </Fragment>
      ))}
      <span class="pstk-keys faint">
        <kbd>⇧K</kbd> down <kbd>⇧J</kbd> up
      </span>
    </nav>
  )
}
