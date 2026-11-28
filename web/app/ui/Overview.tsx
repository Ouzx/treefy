import { useEffect, useMemo } from 'preact/hooks'
import { reach } from '../../../src'
import { stats, KINDS, KIND_ORDER } from '../lib/derive'
import { model, places } from '../lib/tree'
import { ago, plural } from '../lib/util'
import { errors, go, loadReview, loading, project, reviews } from '../store'
import type { Entry } from '../types'
import { Badge, EntryIcon } from './bits'
import { MiniAtlas } from './Atlas'
import { Alert, Arrow, Book, Branch, Check, Info, Orbit } from './icons'
import { firstEntry } from './Shell'
import { TurnPill } from './Verdict'

export function Overview() {
  const p = project.value!
  const cat = p.catalog
  const facts = useMemo(() => {
    let nodes = 0
    let refs = 0
    const files = new Set<string>()
    for (const f of cat.flows) {
      const m = model(f.tree)
      nodes += m.order.length
      for (const n of m.byId.values())
        for (const pl of places(n)) {
          refs++
          files.add(pl.path)
        }
    }
    const reached = reach(cat.root, new Map(cat.flows.map((f) => [f.path, f.attach.map((a) => a.doc)])))
    const loose = cat.root ? cat.flows.filter((f) => !reached.has(f.path)) : []
    const overlaps = cat.flows.filter((f) => f.variants.length > 1)
    return { nodes, refs, files: files.size, reached: reached.size, loose, overlaps }
  }, [cat])

  // Read each change's review in the background, a few at a time, to fill in its numbers
  useEffect(() => {
    let alive = true
    const queue = p.entries.slice(0, 16)
    const worker = async () => {
      while (alive && queue.length) await loadReview(queue.shift()!.id).catch(() => {})
    }
    void Promise.all([worker(), worker()])
    return () => {
      alive = false
    }
  }, [p])

  const changes = p.entries.filter((e) => e.target.kind !== 'commit')
  const commits = p.entries.filter((e) => e.target.kind === 'commit')
  const lead = firstEntry(p.entries)
  const latest = lead && reviews.value.get(lead.id)
  return (
    <>
      <section class="hero">
        <div class="hero-in">
          <div style={{ minWidth: 0 }}>
            <h1>{p.name}</h1>
            <div class="sub">
              <span>
                <Branch size={15} />
                <span class="mono" style={{ fontSize: '13px' }}>
                  {p.head.branch ?? 'detached'}
                </span>
                <span class="mono faint" style={{ fontSize: '12.5px' }}>
                  {p.head.rev.slice(0, 7)}
                </span>
                {p.head.dirty && <Badge tone="amber">uncommitted changes</Badge>}
              </span>
              <span>
                <Book size={15} /> root {cat.root ? <span class="mono" style={{ fontSize: '13px' }}>{cat.root}</span> : <Badge tone="amber">none</Badge>}
              </span>
            </div>
          </div>
          <div class="actions">
            <button type="button" class="btn" onClick={() => go({ view: 'docs', entry: lead?.id })}>
              <Orbit size={15} /> Open the atlas
            </button>
            {lead && (
              <button type="button" class="btn primary" onClick={() => go({ view: 'review', entry: lead.id })}>
                Review {lead.label} <Arrow size={15} />
              </button>
            )}
          </div>
        </div>
      </section>
      <div class="page">
        <div class="card stats" style={{ marginBottom: '28px' }}>
          <Stat k="Tree docs" v={cat.flows.length} sub={cat.root ? `${facts.reached} reached` : undefined} />
          <Stat k="Nodes" v={facts.nodes} />
          <Stat k="Code references" v={facts.refs} sub={`${facts.files} files`} />
          <Stat k="Open changes" v={changes.length} sub={commits.length ? `+ ${commits.length} commits` : undefined} />
        </div>
        <div class="grid-2">
          <div class="stack">
            <div>
              <div class="section-head">
                <h2>Changes to review</h2>
                <span class="aside">branches and worktrees</span>
              </div>
              <div class="card entries">
                {changes.length ? changes.map((e) => <EntryRow key={e.id} e={e} />) : <div class="muted" style={{ padding: '18px' }}>No branch or worktree has changes of its own.</div>}
              </div>
            </div>
            {commits.length > 0 && (
              <div>
                <div class="section-head">
                  <h2>Recent commits</h2>
                  <span class="aside">on {p.head.branch ?? 'HEAD'}</span>
                </div>
                <div class="card entries">
                  {commits.map((e) => (
                    <EntryRow key={e.id} e={e} />
                  ))}
                </div>
              </div>
            )}
          </div>
          <div class="stack">
            <div class="card">
              <div class="card-pad" style={{ paddingBottom: '6px' }}>
                <h3>Health</h3>
              </div>
              <div class="card-pad health" style={{ paddingTop: 0 }}>
                <Health ok={!!cat.root} title={cat.root ? 'Root tree' : 'No root tree'}>
                  {cat.root ? `${cat.root} reaches ${facts.reached} of ${plural(cat.flows.length, 'tree doc')}.` : 'Add docs/index.md that attaches every flow, so reach can be checked.'}
                </Health>
                <Health ok={!facts.loose.length} title={facts.loose.length ? `${plural(facts.loose.length, 'doc')} the root can't reach` : 'Every doc is reachable'}>
                  {facts.loose.length ? facts.loose.map((f) => f.path).join(', ') : 'Every tree doc hangs under the root tree.'}
                </Health>
                <Health ok={!facts.overlaps.length} warn title={facts.overlaps.length ? `${plural(facts.overlaps.length, 'flow')} changed in more than one place` : 'No overlapping changes'}>
                  {facts.overlaps.length ? facts.overlaps.map((f) => `${f.path} (${f.variants.length})`).join(', ') : 'No two branches or worktrees change the same tree doc.'}
                </Health>
              </div>
            </div>
            <div class="card" style={{ overflow: 'hidden' }}>
              <div class="card-pad" style={{ display: 'flex', alignItems: 'center', gap: '8px', paddingBottom: '0' }}>
                <h3>Atlas</h3>
                <span class="faint" style={{ fontSize: '12px' }}>
                  {latest ? `lit by ${lead?.label}` : ''}
                </span>
                <button type="button" class="btn ghost small" style={{ marginLeft: 'auto' }} onClick={() => go({ view: 'docs', entry: lead?.id })}>
                  Open <Arrow size={14} />
                </button>
              </div>
              <button type="button" onClick={() => go({ view: 'docs', entry: lead?.id })} style={{ border: 0, background: 'none', padding: '6px 8px 10px', width: '100%', cursor: 'pointer' }} aria-label="Open the atlas">
                <MiniAtlas cat={cat} review={latest} />
              </button>
            </div>
          </div>
        </div>
      </div>
    </>
  )
}

const Stat = ({ k, v, sub }: { k: string; v: number; sub?: string }) => (
  <div class="stat">
    <div class="k">{k}</div>
    <div class="v">
      {v.toLocaleString()}
      {sub && <small>{sub}</small>}
    </div>
  </div>
)

function Health({ ok, warn, title, children }: { ok: boolean; warn?: boolean; title: string; children: string }) {
  return (
    <div class="hrow">
      <span style={{ color: ok ? 'var(--green)' : warn ? 'var(--amber)' : 'var(--red)', marginTop: '2px' }}>{ok ? <Check size={16} /> : warn ? <Info size={16} /> : <Alert size={16} />}</span>
      <div class="t">
        <b>{title}</b>
        <p>{children}</p>
      </div>
    </div>
  )
}

function EntryRow({ e }: { e: Entry }) {
  const r = reviews.value.get(e.id)
  const s = r && stats(r)
  const failed = errors.value.get(e.id)
  return (
    <button type="button" class="entry" onClick={() => go({ view: 'review', entry: e.id })}>
      <span class="ico">
        <EntryIcon entry={e} />
      </span>
      <span style={{ minWidth: 0, display: 'block' }}>
        <span class="title">
          <span class="name">{e.label}</span>
        </span>
        <span class="subject" style={{ display: 'block' }}>
          {e.subject ?? (e.target.kind === 'worktree' ? 'Uncommitted changes' : '')}
          {e.author && <span class="faint"> · {e.author}</span>}
        </span>
      </span>
      <span class="meta">
        {s ? (
          <>
            <TurnPill entry={e.id} r={r!} small />
            {s.flows > 0 && <Badge tone="blue">{plural(s.flows, 'flow')}</Badge>}
            <Badge>
              <span class="plus">+{s.added}</span>
              <span class="minus">−{s.removed}</span>
            </Badge>
            {KIND_ORDER.filter((k) => s.flags[k]).map((k) => (
              <Badge key={k} tone={KINDS[k].tone} title={KINDS[k].about}>
                {s.flags[k]} {k}
              </Badge>
            ))}
            {!s.flagCount && (
              <Badge tone="green">
                <Check size={11} /> clean
              </Badge>
            )}
          </>
        ) : failed ? (
          <Badge tone="red" title={failed}>
            unreadable
          </Badge>
        ) : (
          <span class="skel" style={loading.value.has(e.id) ? undefined : { opacity: 0.5 }} />
        )}
        <span class="when">{ago(e.date)}</span>
      </span>
    </button>
  )
}
