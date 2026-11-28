import { useState } from 'preact/hooks'
import { ago, fuzzy, plural, store as kept } from '../lib/util'
import { go, name, patch, src, toast, writeNote } from '../store'
import type { Pr, PrGraph, PrLink } from '../types'
import { Badge } from './bits'
import { Branch, Code, External, Link, Message, Search, X } from './icons'

export const STATES: Pr['state'][] = ['open', 'draft', 'local', 'merged', 'closed']
const WORD: Record<Pr['state'], string> = { open: 'open', draft: 'draft', local: 'branch, no PR', merged: 'merged', closed: 'closed' }
const TONE: Record<Pr['state'], 'green' | 'blue' | 'purple' | 'red' | undefined> = { open: 'green', draft: undefined, local: 'blue', merged: 'purple', closed: 'red' }

const branches = (n: number) => `${n} ${n === 1 ? 'branch' : 'branches'}`

/** Which PR states the atlas shows, kept in this browser. */
export const shownStates = () => new Set(kept.get<Pr['state'][]>('treefy:pr-states', STATES))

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
  if (!g) return <div class="prside muted">Reading the PRs…</div>
  const byId = new Map(g.prs.map((p) => [p.id, p]))
  const pr = sel ? byId.get(sel) : undefined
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
            <span class="mono">
              {pr.base} ← {pr.head}
            </span>
          </div>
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
          <button type="button" key={p.id} data-at={JSON.stringify({ pr: p.id })} class={`pitem ${p.id === sel ? 'on' : ''}`} onClick={() => pick(p.id)}>
            <span class={`pdot ${p.state}`} />
            <span style={{ minWidth: 0 }}>
              <span class="nm">
                {p.number ? `#${p.number} ` : ''}
                {p.title}
              </span>
              <span class="pth">
                {p.parent ? <Branch size={11} /> : null} {p.head}
                {p.author ? ` · ${p.author}` : ''}
              </span>
            </span>
          </button>
        ))}
        {!list.length && <p class="faint" style={{ padding: '12px 16px', fontSize: '13px' }}>{g.prs.length ? 'None in the states shown.' : 'No PRs, and no branches with work of their own.'}</p>}
      </div>
    </div>
  )
}
