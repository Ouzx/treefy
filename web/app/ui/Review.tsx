import type { ComponentChildren } from 'preact'
import { Fragment } from 'preact'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { body as prBody, quiet, unanswered } from '../../../cli/body'
import { leads, type FileChange, type Flag, type Hunk, type Review } from '../../../src'
import { body, docView, flagWords, hk, KINDS, KIND_ORDER, stats, type DocView } from '../lib/derive'
import { hl } from '../lib/highlight'
import { render as md } from '../lib/md'
import { rows as treeRows, type Row } from '../lib/tree'
import { copy, plural, splitPath, store as kept } from '../lib/util'
import { answers, errors, go, loadReview, patch, project, reviewed, reviews, route, setAnswer, toast, toggleReviewed, type Mode } from '../store'
import type { Entry } from '../types'
import { Badge, Empty, EntryIcon, Loading, Ring, Seg, Spans } from './bits'
import { Alert, Book, Check, Columns, CopyIcon, External, FileIcon, Flag as FlagIcon, Grid, PanelLeft, Sparkles } from './icons'
import { Outline, outline } from './outline'
import { firstEntry } from './Shell'

export function ReviewView() {
  const p = project.value!
  const r = route.value
  const id = r.entry ?? firstEntry(p.entries)?.id
  useEffect(() => {
    if (!r.entry && id) patch({ entry: id })
  }, [r.entry, id])
  useEffect(() => {
    if (id) loadReview(id).catch(() => {})
  }, [id])
  if (!id)
    return (
      <Empty icon={<Columns />} title="Nothing to review">
        This repo has no branch, worktree or commit to review yet.
      </Empty>
    )
  const review = reviews.value.get(id)
  const err = errors.value.get(id)
  if (!review && err)
    return (
      <Empty icon={<Alert />} title="This change can't be read">
        {err}
      </Empty>
    )
  if (!review) return <Loading text="Reading the change…" />
  return <Workspace key={id} review={review} entry={p.entries.find((e) => e.id === id)} />
}

const what = (r: Review) => (r.target.kind === 'branch' ? `the branch ${r.target.name}` : r.target.kind === 'worktree' ? `the uncommitted changes in ${r.target.path}` : `the commit ${r.target.rev}`)

function Workspace({ review, entry }: { review: Review; entry?: Entry }) {
  const r = route.value
  const views = useMemo(() => review.docs.map((d) => docView(review, d)), [review])
  const cur = views.find((v) => v.doc.path === r.doc) ?? views.find((v) => v.doc.status !== 'unchanged') ?? views[0]
  const mode: Mode = r.mode ?? 'split'
  const st = useMemo(() => stats(review), [review])
  const all = useMemo(() => views.flatMap((v) => v.changed.map((id) => `${v.doc.path}#${id}`)), [views])
  const done = all.filter((k) => reviewed.value.has(k)).length
  const repo = review.repos[0]
  const draft = () => {
    const text = ask(review, cur, r)
    void copy(text).then((ok) => toast(ok ? 'Draft copied: paste it into Claude' : 'Copy failed: your browser blocked the clipboard'))
  }
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (e.metaKey || e.ctrlKey || e.altKey || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return
      if (e.key === 's') patch({ mode: 'split' })
      else if (e.key === 'm') patch({ mode: 'map' })
      else if (e.key === 'f') patch({ mode: 'flags' })
      else if (e.key === 'a') draft()
      else if (e.key === ']' || e.key === '[') {
        const i = views.indexOf(cur!)
        const next = views[(i + (e.key === ']' ? 1 : views.length - 1)) % views.length]
        if (next) patch({ doc: next.doc.path, node: undefined })
      }
    }
    document.addEventListener('keydown', keys)
    return () => document.removeEventListener('keydown', keys)
  })
  return (
    <div class="review">
      <div class="rhead">
        <div class="rtitle">
          <div class="l1">
            <EntryIcon entry={entry} size={16} />
            <span class="mono">{entry?.label ?? what(review)}</span>
            {review.target.kind === 'worktree' && <Badge tone="amber">uncommitted</Badge>}
          </div>
          <div class="l2">
            {repo && (
              <span>
                <span class="sha">{repo.base.slice(0, 7)}</span> → <span class="sha">{repo.head ? repo.head.slice(0, 7) : 'working tree'}</span>
              </span>
            )}
            <span>{plural(st.flows, 'flow')} changed</span>
            <span>{plural(st.files, 'file')}</span>
            <span>
              <span class="plus">+{st.added}</span> <span class="minus">−{st.removed}</span>
            </span>
            {entry?.subject && <span class="faint">{entry.subject}</span>}
          </div>
        </div>
        <div class="tools">
          <span class="progress" title="Changed nodes you marked reviewed">
            <Ring done={done} total={all.length} />
            <span class="num">
              {done}/{all.length} reviewed
            </span>
          </span>
          <Seg<Mode>
            value={mode}
            onChange={(m) => patch({ mode: m })}
            options={[
              { value: 'split', label: <><Columns size={14} /> Flows</> },
              { value: 'map', label: <><Grid size={14} /> Map</> },
              { value: 'flags', label: <><FlagIcon size={14} /> Flags {review.flags.length ? <Badge tone="amber">{review.flags.length}</Badge> : null}</> },
            ]}
          />
          <button type="button" class="btn small" onClick={draft} title="Copy a prompt about what you selected (a)">
            <Sparkles size={14} /> Ask Claude
          </button>
        </div>
      </div>
      {mode === 'map' ? <MapView review={review} views={views} /> : mode === 'flags' ? <FlagsView review={review} views={views} /> : <Split review={review} views={views} cur={cur} />}
    </div>
  )
}

/** A prompt about what is selected, as the mod's Ask about this writes it. */
function ask(r: Review, cur: DocView | undefined, at: { node?: string; file?: string; hunk?: number }) {
  const head = `In the review of ${what(r)}, about`
  const place = (file: string, h?: Hunk) => (!h ? file : h.newLines ? `${file}:${h.new}${h.newLines > 1 ? `-${h.new + h.newLines - 1}` : ''}` : `${file}:${h.old}`)
  const hunkAt = (file: string, i: number) => place(file, r.files.find((f) => f.path === file)?.hunks[i])
  if (at.node && cur) {
    const code = [...new Set(cur.links.filter((l) => l.node === at.node).map((l) => (l.lines?.side === '+' ? `${l.file}:${l.lines.first}${l.lines.last > l.lines.first ? `-${l.lines.last}` : ''}` : hunkAt(l.file, l.hunk))))]
    return `${head} "${cur.m.names.get(at.node) ?? at.node}" in ${cur.doc.path}${code.length ? `, and its code at ${code.join(', ')}` : ''}: `
  }
  if (at.file !== undefined && at.hunk !== undefined) {
    const by = [...new Set(r.links.filter((l) => l.file === at.file && l.hunk === at.hunk).map((l) => `"${l.node}" in ${l.doc}`))]
    return `${head} the change at ${hunkAt(at.file, at.hunk)}${by.length ? `, which ${by.join(' and ')} explain${by.length > 1 ? '' : 's'}` : ''}: `
  }
  return cur ? `${head} the flow ${cur.doc.title} (${cur.doc.path}): ` : `${head} its code: `
}

/** The flows beside the code: the outline, the flow's tree diff, the code, each side following the other. */
function Split({ review, views, cur }: { review: Review; views: DocView[]; cur?: DocView }) {
  const r = route.value
  const p = project.value!
  const [nav, setNav] = useState(() => kept.get('treefy:nav', true))
  const [codeFr, setCodeFr] = useState(() => kept.get('treefy:code-fr', 1.1))
  const [mobile, setMobile] = useState<'tree' | 'code'>('tree')
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set())
  const [open, setOpen] = useState<ReadonlySet<string>>(() => new Set(cur ? [...cur.sections].filter(([, s]) => s.change).map(([id]) => id) : []))
  useEffect(() => {
    setClosed(new Set())
    setOpen(new Set(cur ? [...cur.sections].filter(([, s]) => s.change).map(([id]) => id) : []))
  }, [cur?.doc.path])
  const treePane = useRef<HTMLDivElement>(null)
  const codePane = useRef<HTMLDivElement>(null)
  const panes = useRef<HTMLDivElement>(null)
  const lock = useRef<'tree' | 'code' | null>(null)

  const selNode = r.node
  const selHunk = r.file !== undefined && r.hunk !== undefined ? hk(r.file, r.hunk) : undefined
  const links = cur?.links ?? []
  const linkedHunks = useMemo(() => new Set(links.filter((l) => l.node === selNode).map((l) => hk(l.file, l.hunk))), [links, selNode])
  const linkedNodes = useMemo(() => new Set(selHunk ? links.filter((l) => hk(l.file, l.hunk) === selHunk).map((l) => l.node) : []), [links, selHunk])
  const rows = useMemo(() => (cur ? treeRows(cur.m.tree, closed) : []), [cur, closed])
  const changedSet = useMemo(() => new Set(cur?.changed ?? []), [cur])
  const changedDocs = useMemo(() => new Set(review.docs.filter((d) => d.status !== 'unchanged').map((d) => d.path)), [review])
  const lit = useMemo(() => {
    const attach = new Map(p.catalog.flows.map((f) => [f.path, f.attach.map((a) => a.doc)]))
    return new Set([...leads(attach, changedDocs), ...changedDocs])
  }, [p, changedDocs])
  const outlineRows = useMemo(() => outline(p.catalog), [p])

  // Where each node's code starts, and each hunk's nodes, for presses and for following scrolls
  const codeOf = (node: string) => {
    const own = links.filter((l) => l.node === node)
    const list = own.length ? own : links.filter((l) => l.node.startsWith(`${node}.`))
    return list[0] && hk(list[0].file, list[0].hunk)
  }
  const nodeOf = (key: string) => links.find((l) => hk(l.file, l.hunk) === key)?.node

  const scrollTo = (pane: HTMLDivElement | null, el: Element | null | undefined, which: 'tree' | 'code') => {
    if (!pane || !el) return
    const sticky = (pane.querySelector(which === 'tree' ? '.flowhead' : '.fhead') as HTMLElement | null)?.offsetHeight ?? 0
    const top = el.getBoundingClientRect().top - pane.getBoundingClientRect().top + pane.scrollTop - sticky - 6
    if (Math.abs(pane.scrollTop - top) < 2) return
    lock.current = which
    pane.scrollTop = top
  }
  const showCode = (key?: string) => key && scrollTo(codePane.current, codePane.current?.querySelector(`[data-hunk="${CSS.escape(key)}"]`), 'code')
  const showNode = (id?: string) => id && scrollTo(treePane.current, treePane.current?.querySelector(`[data-node="${CSS.escape(id)}"]`), 'tree')

  const pressNode = (id: string) => {
    if (cur?.sections.has(id) && selNode === id) setOpen((o) => toggle(o, id))
    patch({ node: id, file: undefined, hunk: undefined })
    setMobile('code')
    requestAnimationFrame(() => showCode(codeOf(id)))
  }
  const pressHunk = (file: string, hunk: number) => {
    const key = hk(file, hunk)
    const here = nodeOf(key)
    const elsewhere = here ? undefined : review.links.find((l) => l.file === file && l.hunk === hunk)?.doc
    patch({ file, hunk, node: undefined, ...(elsewhere ? { doc: elsewhere } : {}) })
    requestAnimationFrame(() => {
      const nodes = (elsewhere ? review.links.filter((l) => l.doc === elsewhere) : links).filter((l) => hk(l.file, l.hunk) === key)
      showNode(nodes[0]?.node)
    })
  }
  useLayoutEffect(() => {
    if (r.node) showNode(r.node)
    else if (selHunk) showCode(selHunk)
  }, [cur?.doc.path])

  // Following: the side scrolled moves the other to its match, as VS Code's Markdown preview follows its source
  const onTreeScroll = () => {
    if (lock.current === 'tree') return void (lock.current = null)
    const pane = treePane.current
    if (!pane || !cur) return
    const top = pane.getBoundingClientRect().top + ((pane.querySelector('.flowhead') as HTMLElement | null)?.offsetHeight ?? 0)
    const els = [...pane.querySelectorAll<HTMLElement>('.trow.node[data-node]')]
    const i = Math.max(0, els.findIndex((el) => el.getBoundingClientRect().bottom > top + 4))
    const ids = els.map((el) => el.dataset.node!)
    for (const id of [...ids.slice(0, i + 1).reverse(), ...ids.slice(i + 1)]) {
      const key = codeOf(id)
      if (key) return showCode(key)
    }
  }
  const onCodeScroll = () => {
    if (lock.current === 'code') return void (lock.current = null)
    const pane = codePane.current
    if (!pane || !cur) return
    const top = pane.getBoundingClientRect().top + 40
    const els = [...pane.querySelectorAll<HTMLElement>('.hunk[data-hunk]')]
    const i = Math.max(0, els.findIndex((el) => el.getBoundingClientRect().bottom > top))
    const keys = els.map((el) => el.dataset.hunk!)
    for (const key of [...keys.slice(0, i + 1).reverse(), ...keys.slice(i + 1)]) {
      const id = nodeOf(key)
      if (id) return showNode(id)
    }
  }

  // Keys: j/k changed nodes, n/p hunks, x reviewed, o section
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement
      if (!cur || e.metaKey || e.ctrlKey || e.altKey || ['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return
      const order = cur.changed.length ? cur.changed : cur.m.order
      if (e.key === 'j' || e.key === 'k') {
        const i = order.indexOf(selNode ?? '')
        const next = order[i < 0 ? 0 : (i + (e.key === 'j' ? 1 : order.length - 1)) % order.length]
        if (next) pressNode(next)
      } else if (e.key === 'n' || e.key === 'p') {
        const all = review.files.flatMap((f) => (f.hunks.length ? f.hunks.map((_, i) => [f.path, i] as const) : [[f.path, -1] as const]))
        const i = all.findIndex(([f, h]) => hk(f, h) === selHunk)
        const next = all[i < 0 ? 0 : (i + (e.key === 'n' ? 1 : all.length - 1)) % all.length]
        if (next) {
          pressHunk(next[0], next[1])
          requestAnimationFrame(() => showCode(hk(next[0], next[1])))
        }
      } else if (e.key === 'x' && selNode) toggleReviewed(`${cur.doc.path}#${selNode}`)
      else if (e.key === 'o' && selNode && cur.sections.has(selNode)) setOpen((o) => toggle(o, selNode))
    }
    document.addEventListener('keydown', keys)
    return () => document.removeEventListener('keydown', keys)
  })

  const drag = (e: PointerEvent) => {
    const el = panes.current
    if (!el) return
    const navW = nav ? 264 : 0
    const box = el.getBoundingClientRect()
    const move = (m: PointerEvent) => {
      const left = m.clientX - box.left - navW
      const right = box.right - m.clientX
      if (left > 200 && right > 240) setCodeFr(Math.min(3, Math.max(0.35, right / left)))
    }
    const up = () => {
      document.removeEventListener('pointermove', move)
      document.removeEventListener('pointerup', up)
      ;(e.target as HTMLElement).classList.remove('drag')
      setCodeFr((f) => (kept.set('treefy:code-fr', f), f))
    }
    ;(e.target as HTMLElement).classList.add('drag')
    document.addEventListener('pointermove', move)
    document.addEventListener('pointerup', up)
  }

  return (
    <div ref={panes} class={`panes ${nav ? '' : 'nonav'}`} style={{ '--code': `${codeFr}fr` }} data-mobile={mobile}>
      <aside class="pane nav" aria-label="Flows and files">
        <div class="navsec">
          In this change <span class="n">{views.length}</span>
        </div>
        {views.map((v) => {
          const flags = v.docFlags.length + [...v.flags.values()].reduce((s, l) => s + l.length, 0)
          return (
            <button type="button" key={v.doc.path} class={`navitem ${v === cur ? 'on' : ''}`} onClick={() => patch({ doc: v.doc.path, node: undefined })}>
              <Book size={14} />
              <span style={{ minWidth: 0 }}>
                <span class="nm" style={{ display: 'block' }}>
                  {v.doc.title}
                </span>
                <span class="pth">{v.doc.path}</span>
              </span>
              <span style={{ display: 'flex', gap: '4px' }}>
                {flags > 0 && <span class="chip flag">{flags}</span>}
                <span class={`chip ${v.doc.status === 'unchanged' ? '' : 'sec changed'}`}>{v.doc.status === 'unchanged' ? 'explains' : v.doc.status}</span>
              </span>
            </button>
          )
        })}
        {review.docs.length === 0 && <div class="muted" style={{ padding: '6px 16px', fontSize: '13px' }}>No tree doc explains this change.</div>}
        <div class="navsec" style={{ marginTop: '14px' }}>
          Root tree
        </div>
        <Outline rows={outlineRows} current={cur?.doc.path} lit={lit} onOpen={(path) => (views.some((v) => v.doc.path === path) ? patch({ doc: path, node: undefined }) : go({ view: 'docs', doc: path }))} />
        <div class="navsec" style={{ marginTop: '14px' }}>
          Files <span class="n">{review.files.length}</span>
        </div>
        {review.files.map((f) => {
          const loose = review.flags.some((x) => x.kind === 'unexplained' && x.file === f.path)
          const { dir, name } = splitPath(f.path)
          const lines = f.hunks.flatMap((h) => h.lines)
          return (
            <button type="button" key={f.path} class="navitem" onClick={() => pressHunk(f.path, f.hunks.length ? 0 : -1)} title={f.path}>
              <FileIcon size={14} />
              <span class="nm mono" style={{ fontSize: '12px' }}>
                <span class="faint">{dir}</span>
                {name}
              </span>
              <span style={{ display: 'flex', gap: '6px', alignItems: 'center', fontSize: '11px' }} class="num">
                {loose && <span class="dot amber" title="No node explains this file" />}
                <span class="plus">+{lines.filter((l) => l[0] === '+').length}</span>
                <span class="minus">−{lines.filter((l) => l[0] === '-').length}</span>
              </span>
            </button>
          )
        })}
      </aside>
      <section class="pane flowpane" ref={treePane} onScroll={onTreeScroll} aria-label="The flow as a tree diff">
        {cur ? (
          <>
            <div class="flowhead">
              <button type="button" class="iconbtn" onClick={() => (setNav(!nav), kept.set('treefy:nav', !nav))} aria-label={nav ? 'Hide the outline' : 'Show the outline'} title="Outline">
                <PanelLeft />
              </button>
              <div style={{ minWidth: 0 }}>
                <div class="t">{cur.doc.title}</div>
                <div class="p">
                  {cur.doc.path}
                  {cur.doc.from ? ` (from ${cur.doc.from})` : ''}
                </div>
              </div>
              <div class="r">
                <span class="mobile-switch">
                  <Seg value={mobile} onChange={setMobile} options={[{ value: 'tree', label: 'Flow' }, { value: 'code', label: 'Code' }]} />
                </span>
                <Badge tone={cur.doc.status === 'added' ? 'green' : cur.doc.status === 'deleted' ? 'red' : cur.doc.status === 'unchanged' ? undefined : 'amber'}>{cur.doc.status}</Badge>
                <button type="button" class="btn small ghost" onClick={() => go({ view: 'docs', doc: cur.doc.path })} title="Read the whole doc">
                  <External size={14} />
                </button>
              </div>
            </div>
            {cur.docFlags.map((f) => (
              <div class="callout" key={f.text}>
                <span class="ic">
                  <FlagIcon size={15} />
                </span>
                <span>
                  <b>{KINDS[f.kind].title}.</b> {flagWords(f)}
                </span>
              </div>
            ))}
            <TreePane
              view={cur}
              rows={rows}
              sel={selNode}
              linked={linkedNodes}
              changed={changedSet}
              open={open}
              onPress={pressNode}
              onFold={(id) => setClosed((c) => toggle(c, id))}
              onSection={(id) => setOpen((o) => toggle(o, id))}
              onRef={(pl) => go({ view: 'files', file: pl.path, line: pl.line, symbol: pl.symbol, entry: route.value.entry, side: 'head' })}
              onWiki={(l) => go({ view: 'docs', doc: l.doc.endsWith('.md') ? l.doc : `${l.doc}.md` })}
            />
            {cur.loose.length > 0 && (
              <div style={{ padding: '0 18px 18px' }}>
                {cur.loose.map((s) => (
                  <Section key={s.heading} heading={s.heading || '(under the tree)'} lines={s.lines} change={s.change} />
                ))}
              </div>
            )}
          </>
        ) : (
          <Empty icon={<Book />} title="No flow explains this change">
            The code changed, but no tree doc names it. The flags say what a reviewer should ask about.
          </Empty>
        )}
      </section>
      <div class="splitter" onPointerDown={drag} role="separator" aria-orientation="vertical" aria-label="Resize the code" />
      <section class="pane codepane" ref={codePane} onScroll={onCodeScroll} aria-label="The code changes">
        <CodePane review={review} cur={cur} selHunk={selHunk} linked={linkedHunks} onHunk={pressHunk} onNode={(doc, node) => (doc !== cur?.doc.path ? patch({ doc, node }) : pressNode(node))} />
      </section>
    </div>
  )
}

const toggle = (set: ReadonlySet<string>, id: string) => {
  const s = new Set(set)
  if (s.has(id)) s.delete(id)
  else s.add(id)
  return s
}

function TreePane({
  view,
  rows,
  sel,
  linked,
  changed,
  open,
  onPress,
  onFold,
  onSection,
  onRef,
  onWiki,
}: {
  view: DocView
  rows: Row[]
  sel?: string
  linked: ReadonlySet<string>
  changed: ReadonlySet<string>
  open: ReadonlySet<string>
  onPress: (id: string) => void
  onFold: (id: string) => void
  onSection: (id: string) => void
  onRef: (p: { path: string; line?: number; symbol?: string }) => void
  onWiki: (l: { doc: string; node?: string }) => void
}) {
  const marks = reviewed.value
  const out: ComponentChildren[] = []
  let pending: string | undefined
  const flush = () => {
    if (pending === undefined) return
    const id = pending
    pending = undefined
    const flags = view.flags.get(id) ?? []
    const s = view.sections.get(id)
    if (!flags.length && !(s && open.has(id))) return
    out.push(
      <div class="under" key={`u:${id}`} style={{ marginLeft: '46px' }}>
        {flags.map((f) => (
          <div class="flagline" key={f.text}>
            <FlagIcon size={14} />
            <span>
              <b>{KINDS[f.kind].title}:</b> {flagWords(f, view.m.names)}
            </span>
          </div>
        ))}
        {s && open.has(id) && <Section heading={s.heading} lines={s.lines} change={s.change} onClose={() => onSection(id)} />}
      </div>,
    )
  }
  for (const row of rows) {
    if (row.kind !== 'note') flush()
    const isNode = row.kind === 'node'
    const key = `${view.doc.path}#${row.id}`
    const done = marks.has(key)
    const s = view.sections.get(row.id)
    const flags = view.flags.get(row.id)?.length ?? 0
    const codes = isNode ? view.links.filter((l) => l.node === row.id).length : 0
    out.push(
      <div
        key={row.key}
        data-node={isNode ? row.id : undefined}
        class={`trow ${isNode ? 'node' : ''} ${row.diff === '+' ? 'add' : row.diff === '-' ? 'del' : ''} ${isNode && sel === row.id ? 'sel' : ''} ${isNode && linked.has(row.id) ? 'linked' : ''} ${isNode && changed.has(row.id) ? 'changed' : ''} ${done ? 'done' : ''}`}
        onClick={isNode ? () => onPress(row.id) : undefined}
      >
        <span class="gut">{row.diff === '+' ? '+' : row.diff === '-' ? '−' : ''}</span>
        {isNode && row.kids ? (
          <button type="button" class="fold" aria-label={row.open ? 'Fold' : 'Unfold'} onClick={(e) => (e.stopPropagation(), onFold(row.id))}>
            <svg width="10" height="10" viewBox="0 0 10 10" style={{ transform: row.open ? 'rotate(90deg)' : undefined, transition: 'transform .15s' }} aria-hidden="true">
              <path d="M3 1.5 7 5 3 8.5" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" />
            </svg>
          </button>
        ) : (
          <span class="fold" />
        )}
        <span class="rails">{row.rails}</span>
        <span class="txt">
          {row.kind === 'gap' ? ' ' : <Spans spans={row.spans} onRef={onRef} onWiki={onWiki} />}
          {isNode && (s || flags || codes) ? (
            <span class="chips">
              {s && (
                <button type="button" class={`chip sec ${s.change ? 'changed' : ''}`} title={s.change ? 'Its section changed: open it' : 'Open its section'} onClick={(e) => (e.stopPropagation(), onSection(row.id))}>
                  §{s.change ? ' changed' : ''}
                </button>
              )}
              {flags > 0 && <span class="chip flag">⚑ {flags}</span>}
              {codes > 0 && <span class="chip link">{codes} {codes === 1 ? 'hunk' : 'hunks'}</span>}
              {!row.open && <span class="chip">+{rowsBelow(view, row.id)}</span>}
            </span>
          ) : !row.open && isNode ? (
            <span class="chips">
              <span class="chip">+{rowsBelow(view, row.id)}</span>
            </span>
          ) : null}
        </span>
        {isNode && changed.has(row.id) && (
          <button
            type="button"
            class={`check ${done ? 'on' : ''}`}
            aria-pressed={done}
            aria-label={done ? 'Reviewed: mark not reviewed' : 'Mark reviewed'}
            title="Mark reviewed (x)"
            onClick={(e) => (e.stopPropagation(), toggleReviewed(key))}
          >
            <Check size={12} />
          </button>
        )}
      </div>,
    )
    if (isNode) pending = row.id
  }
  flush()
  return <div class="tree">{out}</div>
}

const rowsBelow = (view: DocView, id: string) => view.m.order.filter((x) => x.startsWith(`${id}.`)).length

function Section({ heading, lines, change, onClose }: { heading: string; lines: string[]; change?: string; onClose?: () => void }) {
  const [as, setAs] = useState<'diff' | 'read'>(change ? 'diff' : 'read')
  const after = lines.filter((l) => l[0] !== '-').map((l) => l.slice(1)).join('\n')
  return (
    <div class="section" onClick={(e) => e.stopPropagation()}>
      <div class="sh">
        <span>§ {heading}</span>
        {change && <Badge tone={change === '+' ? 'green' : change === '-' ? 'red' : 'amber'}>{change === '+' ? 'added' : change === '-' ? 'removed' : 'changed'}</Badge>}
        <Seg value={as} onChange={setAs} options={[{ value: 'read', label: 'Read' }, { value: 'diff', label: 'Diff' }]} />
        {onClose && (
          <button type="button" class="iconbtn" style={{ width: '24px', height: '24px' }} onClick={onClose} aria-label="Close the section">
            ×
          </button>
        )}
      </div>
      <div class="sb">
        {as === 'read' ? (
          <div class="prose" style={{ marginTop: 0, fontSize: '14px' }} dangerouslySetInnerHTML={{ __html: md(after) }} />
        ) : (
          <pre class="sd">
            {lines.map((l, i) => (
              <span key={i} class={`l ${l[0] === '+' ? 'add' : l[0] === '-' ? 'del' : ''}`}>
                {l.slice(1) || ' '}
              </span>
            ))}
          </pre>
        )}
      </div>
    </div>
  )
}

function CodePane({ review, cur, selHunk, linked, onHunk, onNode }: { review: Review; cur?: DocView; selHunk?: string; linked: ReadonlySet<string>; onHunk: (file: string, hunk: number) => void; onNode: (doc: string, node: string) => void }) {
  const titles = new Map(review.docs.map((d) => [d.path, d.title]))
  const names = useMemo(() => new Map(review.docs.map((d) => [d.path, docView(review, d).m.names])), [review])
  if (!review.files.length)
    return (
      <Empty icon={<FileIcon />} title="No code changed">
        This change only touches tree docs.
      </Empty>
    )
  return (
    <div class="codes">
      {review.files.map((f) => (
        <FileBlock key={f.path} f={f} review={review} cur={cur} titles={titles} names={names} selHunk={selHunk} linked={linked} onHunk={onHunk} onNode={onNode} />
      ))}
    </div>
  )
}

function FileBlock({ f, review, cur, titles, names, selHunk, linked, onHunk, onNode }: { f: FileChange; review: Review; cur?: DocView; titles: Map<string, string>; names: Map<string, Map<string, string>>; selHunk?: string; linked: ReadonlySet<string>; onHunk: (file: string, hunk: number) => void; onNode: (doc: string, node: string) => void }) {
  const lines = f.hunks.flatMap((h) => body(h.lines))
  const { dir, name } = splitPath(f.path)
  const status = f.from ? `renamed from ${f.from}` : f.binary ? 'binary' : f.status
  const units = f.hunks.length ? f.hunks.map((h, i) => [i, h] as const) : ([[-1, undefined]] as const)
  return (
    <div class="file">
      <div class="fhead">
        <FileIcon size={14} />
        <span class="fp" title={f.path}>
          <span class="dir">{dir}</span>
          {name}
        </span>
        <div class="r">
          {status !== 'modified' && <Badge tone={f.status === 'added' ? 'green' : f.status === 'deleted' ? 'red' : undefined}>{status}</Badge>}
          <span class="num" style={{ fontSize: '12px' }}>
            <span class="plus">+{lines.filter((l) => l[0] === '+').length}</span> <span class="minus">−{lines.filter((l) => l[0] === '-').length}</span>
          </span>
          <button type="button" class="iconbtn" style={{ width: '26px', height: '26px' }} title="Open the whole file" onClick={() => go({ view: 'files', file: f.status === 'deleted' ? (f.from ?? f.path) : f.path, entry: route.value.entry, side: f.status === 'deleted' ? 'base' : 'head' })}>
            <External size={14} />
          </button>
        </div>
      </div>
      {units.map(([i, h]) => {
        const key = hk(f.path, i)
        const mine = review.links.filter((l) => l.file === f.path && l.hunk === i)
        const here = cur ? [...new Map(mine.filter((l) => l.doc === cur.doc.path).map((l) => [l.node, l])).values()] : []
        const elsewhere = here.length ? [] : [...new Set(mine.map((l) => l.doc))]
        const loose = review.flags.some((x) => x.kind === 'unexplained' && x.file === f.path && (i < 0 || x.hunks.includes(i)))
        return (
          <div key={key} data-hunk={key} class={`hunk ${selHunk === key ? 'sel' : ''} ${linked.has(key) ? 'linked' : ''}`}>
            <div class="hh" onClick={() => onHunk(f.path, i)}>
              <span>{h ? `@@ -${h.old},${h.oldLines} +${h.new},${h.newLines} @@` : f.binary ? 'binary' : 'no lines'}</span>
              {h?.context && <span class="ctx">{h.context}</span>}
              <span class="chips">
                {here.map((l) => (
                  <button type="button" key={l.node} class="chip link" title={`${l.by === 'symbol' ? 'By symbol' : 'By path'}: ${l.ref}`} onClick={(e) => (e.stopPropagation(), onNode(l.doc, l.node))}>
                    → {names.get(l.doc)?.get(l.node) ?? l.node}
                  </button>
                ))}
                {elsewhere.map((d) => (
                  <button type="button" key={d} class="chip" onClick={(e) => (e.stopPropagation(), onHunk(f.path, i))}>
                    → {titles.get(d) ?? d}
                  </button>
                ))}
              </span>
            </div>
            {loose && (
              <div class="loose">
                <Alert size={14} /> No node explains this change.
              </div>
            )}
            {h && <Lines path={f.path} h={h} focus={mine.find((l) => l.lines && l.doc === cur?.doc.path)?.lines} />}
          </div>
        )
      })}
    </div>
  )
}

function Lines({ path, h, focus }: { path: string; h: Hunk; focus?: { side: '+' | '-'; first: number; last: number } }) {
  let o = h.old
  let n = h.new
  return (
    <div class="lines">
      {body(h.lines).map((l, i) => {
        const mark = l[0]
        const oldN = mark === '+' ? '' : o++
        const newN = mark === '-' ? '' : n++
        const at = focus && (focus.side === '+' ? newN : oldN)
        const hit = typeof at === 'number' && at >= focus!.first && at <= focus!.last
        return (
          <div key={i} class={`cl ${mark === '+' ? 'add' : mark === '-' ? 'del' : ''} ${hit ? 'hl' : ''}`}>
            <span class="ln">{oldN}</span>
            <span class="ln">{newN}</span>
            <span class="mk">{mark === ' ' ? '' : mark === '-' ? '−' : '+'}</span>
            <span class="src" dangerouslySetInnerHTML={{ __html: hl(path, l.slice(1)) }} />
          </div>
        )
      })}
    </div>
  )
}

/** Hunks against nodes: which nodes explain which code, at a glance. */
function MapView({ review, views }: { review: Review; views: DocView[] }) {
  const cols = views.map((v) => ({ v, ids: v.m.order.filter((id) => v.changed.includes(id) || v.links.some((l) => l.node === id)) })).filter((c) => c.ids.length)
  const unbacked = new Set(review.flags.flatMap((f) => (f.kind === 'unbacked' ? [`${f.doc}#${f.node}`] : [])))
  const cell = new Map(review.links.map((l) => [`${hk(l.file, l.hunk)}|${l.doc}#${l.node}`, l.by]))
  const total = cols.reduce((s, c) => s + c.ids.length, 0)
  if (!total || !review.files.length)
    return (
      <Empty icon={<Grid />} title="Nothing to map">
        The map puts each hunk against the nodes that explain it. This change has {review.files.length ? 'no flow nodes' : 'no code'} to map.
      </Empty>
    )
  return (
    <div class="map">
      <div class="map-intro">
        <span>
          Each row is a hunk, each column a node the change touched or that explains code. A filled square links by symbol, a hollow one by path.
        </span>
        <span style={{ display: 'inline-flex', gap: '10px', alignItems: 'center' }}>
          <span class="mcell symbol" /> symbol <span class="mcell path" /> path <span class="dot amber" /> needs a look
        </span>
      </div>
      <table class="mtable">
        <thead>
          <tr>
            <th class="corner" rowSpan={2}>
              {plural(review.files.length, 'file')} · {plural(total, 'node')}
            </th>
            {cols.map((c) => (
              <th key={c.v.doc.path} class="doccol" colSpan={c.ids.length} title={c.v.doc.path}>
                {c.v.doc.title}
              </th>
            ))}
          </tr>
          <tr>
            {cols.map((c) =>
              c.ids.map((id, i) => (
                <th key={`${c.v.doc.path}#${id}`} class={`ncol ${i === 0 ? 'first' : ''} ${unbacked.has(`${c.v.doc.path}#${id}`) ? 'unbacked' : ''}`}>
                  <button type="button" class="v" title={c.v.m.names.get(id)} onClick={() => patch({ mode: 'split', doc: c.v.doc.path, node: id })}>
                    {c.v.m.names.get(id)}
                  </button>
                </th>
              )),
            )}
          </tr>
        </thead>
        <tbody>
          {review.files.map((f) => (
            <Fragment key={f.path}>
              <tr class="frow">
                <th colSpan={1}>{f.path}</th>
                {cols.map((c) => c.ids.map((id, i) => <td key={`${c.v.doc.path}#${id}`} class={`c ${i === 0 ? 'first' : ''}`} />))}
              </tr>
              {(f.hunks.length ? f.hunks.map((h, i) => [i, h] as const) : ([[-1, undefined]] as const)).map(([i, h]) => {
                const key = hk(f.path, i)
                const loose = review.flags.some((x) => x.kind === 'unexplained' && x.file === f.path && (i < 0 || x.hunks.includes(i)))
                return (
                  <tr key={key} class={`mrow ${loose ? 'mloose' : ''}`}>
                    <th onClick={() => patch({ mode: 'split', file: f.path, hunk: i, doc: review.links.find((l) => l.file === f.path && l.hunk === i)?.doc })} title={h?.context}>
                      {loose ? '⚠ ' : ''}
                      {h ? `@@ ${h.new}${h.newLines > 1 ? `–${h.new + h.newLines - 1}` : ''}` : 'whole file'} {h?.context ? `· ${h.context.slice(0, 34)}` : ''}
                    </th>
                    {cols.map((c) =>
                      c.ids.map((id, j) => {
                        const by = cell.get(`${key}|${c.v.doc.path}#${id}`)
                        return (
                          <td key={`${c.v.doc.path}#${id}`} class={`c ${j === 0 ? 'first' : ''}`}>
                            {by && <button type="button" class={`mcell ${by}`} title={`${c.v.m.names.get(id)} · ${by}`} onClick={() => patch({ mode: 'split', doc: c.v.doc.path, node: id })} />}
                          </td>
                        )
                      }),
                    )}
                  </tr>
                )
              })}
            </Fragment>
          ))}
        </tbody>
      </table>
    </div>
  )
}

/** Each flag with a place to answer it, and the PR body that carries the answers. */
function FlagsView({ review, views }: { review: Review; views: DocView[] }) {
  const a = answers.value
  const names = new Map(views.map((v) => [v.doc.path, v.m.names]))
  const text = useMemo(() => {
    const lines = prBody(review).split('\n')
    const by = new Map(review.flags.map((f) => [`- ${quiet(f.text)}`, a[f.text]?.trim()]))
    return lines.map((l) => (by.get(l) ? `${l} → ${by.get(l)}` : l)).join('\n')
  }, [review, a])
  const open = unanswered(review, text)
  const jump = (f: Flag) =>
    'node' in f
      ? patch({ mode: 'split', doc: f.doc, node: f.node })
      : 'file' in f
        ? patch({ mode: 'split', file: f.file, hunk: f.hunks[0] ?? -1, node: undefined })
        : patch({ mode: 'split', doc: f.doc, node: undefined })
  return (
    <div class="flags">
      <div class="flags-in">
        <div>
          {review.flags.length === 0 && (
            <Empty icon={<Check size={20} />} title="No flags">
              Every code change has a node that explains it, and every changed node has code behind it.
            </Empty>
          )}
          {KIND_ORDER.filter((k) => review.flags.some((f) => f.kind === k)).map((k) => (
            <div class="fgroup" key={k}>
              <div class="gh">
                <h3>{k}</h3>
                <Badge tone={KINDS[k].tone}>{review.flags.filter((f) => f.kind === k).length}</Badge>
                <p>{KINDS[k].about}</p>
              </div>
              <div class="card">
                {review.flags
                  .filter((f) => f.kind === k)
                  .map((f) => (
                    <div class="fitem" key={f.text}>
                      <div class="ft">
                        <span style={{ color: `var(--${KINDS[k].tone === 'blue' ? 'accent' : KINDS[k].tone})`, marginTop: '2px' }}>
                          <FlagIcon size={14} />
                        </span>
                        <span class="tx">
                          {'doc' in f && <span class="mono faint" style={{ fontSize: '12px' }}>{f.doc} › </span>}
                          {flagWords(f, 'doc' in f ? names.get(f.doc) : undefined)}
                        </span>
                        <button type="button" class="btn small ghost" onClick={() => jump(f)}>
                          Show
                        </button>
                      </div>
                      <div class="ans">
                        <span class="arrow">→</span>
                        <input class="input" placeholder="Your answer: why it's fine, or what will fix it" value={a[f.text] ?? ''} onInput={(e) => setAnswer(f.text, e.currentTarget.value)} aria-label={`Answer to: ${f.text}`} />
                        {a[f.text]?.trim() && (
                          <span style={{ color: 'var(--green)' }}>
                            <Check size={14} />
                          </span>
                        )}
                      </div>
                    </div>
                  ))}
              </div>
            </div>
          ))}
        </div>
        <div class="card pr">
          <div class="ph">
            <h3>PR body</h3>
            {open.length ? <Badge tone="amber">{plural(open.length, 'flag')} unanswered</Badge> : <Badge tone="green"><Check size={11} /> passes treefy check</Badge>}
            <button
              type="button"
              class="btn small"
              style={{ marginLeft: 'auto' }}
              onClick={() => void copy(text).then((ok) => toast(ok ? 'PR body copied' : 'Copy failed: your browser blocked the clipboard'))}
            >
              <CopyIcon size={14} /> Copy
            </button>
          </div>
          <div class="muted" style={{ padding: '0 16px 12px', fontSize: '12.5px' }}>
            The flows, their changed sections and the flags with your answers, as <span class="mono">treefy review --body</span> writes them. <span class="mono">treefy files</span> fills in <span class="mono">## Changed files</span>.
          </div>
          <pre>{text}</pre>
        </div>
      </div>
    </div>
  )
}

