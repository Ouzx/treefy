import { signal } from '@preact/signals'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { symbolLines } from '../../../src'
import { outlineOf } from '../lib/box'
import { body } from '../lib/derive'
import { escape, paint, useTokens } from '../lib/highlight'
import { model, places } from '../lib/tree'
import { fuzzy, plural, store as kept } from '../lib/util'
import { fileNow, go, loadReview, name, noteRefs, project, readFile, reviews, route, src, writeNote } from '../store'
import { Badge, Empty, Loading } from './bits'
import { Crumbs } from './Crumbs'
import { Outline } from './FileSide'
import { FileTree } from './FileTree'
import { dragLines } from './Hunk'
import { Book, Code, External, FileIcon, PanelRight, Search } from './icons'
import { here, openInEditor, openOnGitHub } from './where'

export interface Naming {
  doc: string
  title: string
  id: string
  node: string
  symbol?: string
  line?: number
}

/** The repo's files as the server last listed them, by project: shown at once, and read again each time Files opens. */
const repoFiles = signal<{ name: string; files: string[]; cut: boolean } | undefined>(undefined)
function useRepoFiles() {
  const at = name.value
  useEffect(() => {
    src.value
      .files?.(at)
      .then((l) => name.value === at && (repoFiles.value = { name: at, ...l }))
      .catch(() => {})
  }, [at])
  return repoFiles.value?.name === at ? repoFiles.value : undefined
}

export function Files() {
  const p = project.value!
  const r = route.value
  const review = r.entry ? reviews.value.get(r.entry) : undefined
  useEffect(() => {
    if (r.entry) loadReview(r.entry).catch(() => {})
  }, [r.entry])
  const named = useMemo(() => {
    const map = new Map<string, Naming[]>()
    for (const f of p.catalog.flows) {
      const m = model(f.tree)
      for (const [id, n] of m.byId)
        for (const pl of places(n)) {
          const list = map.get(pl.path) ?? []
          list.push({ doc: f.path, title: f.title, id, node: m.names.get(id) ?? id, symbol: pl.symbol, line: pl.line })
          map.set(pl.path, list)
        }
    }
    return map
  }, [p])
  const changed = new Set(review?.files.map((f) => f.path) ?? [])
  const known = useMemo(() => [...new Set([...named.keys(), ...changed])].sort(), [named, review])
  // The whole repo, once the server lists it; a snapshot holds only the files named and changed
  const repoFiles = useRepoFiles()
  const all = useMemo(() => (repoFiles ? [...new Set([...repoFiles.files, ...known])].sort() : known), [repoFiles, known])
  const [q, setQ] = useState('')
  // Filtering a whole repo keeps the best matches, a few hundred, in the tree's order
  const list = useMemo(() => {
    const s = q.trim()
    if (!s) return all
    const hits = all.flatMap((x) => {
      const m = fuzzy(s, x)
      return m ? [{ x, score: m.score }] : []
    })
    return hits.length > 400 ? hits.sort((a, b) => b.score - a.score).slice(0, 400).map((h) => h.x) : hits.map((h) => h.x)
  }, [q, all])
  const path = r.file ?? known[0] ?? all[0]
  // A file opens on the side of the review it's in, else in the working tree
  const open = (f: string) => go({ ...r, view: 'files', file: f, line: undefined, symbol: undefined, side: changed.has(f) ? (r.side ?? 'head') : undefined })
  return (
    <div class="split2">
      <aside class="side">
        <div class="sh">
          <div style={{ fontWeight: 600, letterSpacing: '-0.02em' }}>Files</div>
          <div class="muted" style={{ fontSize: '12.5px' }}>
            {repoFiles
              ? `Every file in the repo${repoFiles.cut ? `, the first ${repoFiles.files.length.toLocaleString()}` : ''}; the ones no tree doc names are shaded${review ? ', and a dot marks what this change touches' : ''}.`
              : `The files tree docs name${review ? ', and the ones this change touches' : ''}.`}
          </div>
          <div style={{ position: 'relative' }}>
            <span style={{ position: 'absolute', left: '10px', top: '9px', color: 'var(--fg-3)' }}>
              <Search size={15} />
            </span>
            <input class="input files-filter" style={{ paddingLeft: '32px' }} placeholder="Filter" value={q} onInput={(e) => setQ(e.currentTarget.value)} aria-label="Filter the files" />
          </div>
        </div>
        <div
          class="body"
          onPointerOver={(e) => {
            const f = (e.target as Element).closest<HTMLElement>('.xr.file')?.dataset.path
            if (f) void readFile(f, changed.has(f) && r.entry ? { entry: r.entry, side: r.side ?? 'head' } : undefined)
          }}
        >
          <FileTree
            key={repoFiles ? 'repo' : 'named'}
            paths={list}
            current={path}
            all={!!q.trim()}
            folded={!!repoFiles}
            shown={known}
            rowClass={(f) => (repoFiles && !named.has(f) ? 'unnamed' : '')}
            onPick={open}
            side={(f) => (
              <>
                {changed.has(f) && <span class="dot green" title="Changed in this review" />}
                {named.has(f) && (
                  <span class="n" title={`Named by ${plural(named.get(f)!.length, 'node')}`}>
                    {named.get(f)!.length}
                  </span>
                )}
              </>
            )}
          />
        </div>
      </aside>
      {path ? (
        <Viewer key={`${path}|${r.entry ?? ''}|${r.side ?? ''}`} path={path} names={named.get(path) ?? []} line={r.line} symbol={r.symbol} files={all} onFile={open} />
      ) : (
        <Empty icon={<FileIcon />} title="No files to show">
          No tree doc names a file yet. Code references look like src/job.ts#retry.
        </Empty>
      )}
    </div>
  )
}

function Viewer({ path, names, line, symbol, files, onFile }: { path: string; names: Naming[]; line?: number; symbol?: string; files: readonly string[]; onFile: (path: string) => void }) {
  const r = route.value
  const review = r.entry ? reviews.value.get(r.entry) : undefined
  const change = review?.files.find((f) => f.path === path || f.from === path)
  const at = r.entry && r.side && change ? { entry: r.entry, side: r.side } : undefined
  // A file read before draws at once; a new one shows nothing for a moment rather than a spinner, as it rarely takes one
  const [text, setText] = useState<string | undefined | null>(() => fileNow(path, at))
  const [hover, setHover] = useState<number | undefined>()
  // What shows beside the file, kept in this browser
  const [side, setSide] = useState<'outline' | 'none'>(() => kept.get('treefy:files-side', 'outline'))
  useEffect(() => kept.set('treefy:files-side', side), [side])
  const body$ = useRef<HTMLDivElement>(null)
  useEffect(() => {
    let live = true
    setText(fileNow(path, at))
    void readFile(path, at).then((t) => live && setText(t))
    return () => {
      live = false
    }
  }, [path, at?.entry, at?.side])
  const lines = useMemo(() => (text ?? '').replace(/\n$/, '').split('\n'), [text])
  const cover = useMemo(() => {
    const byLine = new Map<number, Naming[]>()
    const whole: Naming[] = []
    if (!text) return { byLine, whole }
    for (const n of names) {
      const span = n.symbol ? symbolLines(text, n.symbol) : n.line ? ([n.line, n.line] as [number, number]) : undefined
      if (!span) {
        whole.push(n)
        continue
      }
      for (let i = span[0]; i <= span[1]; i++) byLine.set(i, [...(byLine.get(i) ?? []), n])
    }
    return { byLine, whole }
  }, [text, names])
  const touched = useMemo(() => {
    const set = new Set<number>()
    if (!change || at?.side === 'base') return set
    for (const h of change.hunks) {
      let n = h.new
      for (const l of body(h.lines)) {
        if (l[0] === '+') set.add(n)
        if (l[0] !== '-') n++
      }
    }
    return set
  }, [change, at?.side])
  // The lines to show: a symbol's, else one line
  const aim = useMemo((): [number, number] | undefined => (symbol && text ? symbolLines(text, symbol) : line ? [line, line] : undefined), [symbol, line, text])
  const toks = useTokens(path, (text ?? '').replace(/\n$/, ''), aim?.[0])
  // Hovering a line renders the file again: its lines' HTML is kept until its tokens change
  const html = useMemo(() => toks.map((l) => paint(l)), [toks])
  useLayoutEffect(() => {
    if (!aim || !text) return
    body$.current?.querySelector(`[data-line="${aim[0]}"]`)?.scrollIntoView({ block: aim[1] > aim[0] ? 'start' : 'center' })
  }, [aim, text])
  // Where `.` opens the editor: the line the pointer was on last, else the one aimed at
  useEffect(() => void (here.value = { path, line: aim?.[0] ?? 1, at }), [path, aim?.[0], at?.side])
  // The file's outline, and the line at the top of the view: the symbols around it are the breadcrumbs, the ones begun above it stick
  const outline = useMemo(() => (text ? outlineOf(path, text) : []), [path, text])
  const [top, setTop] = useState(1)
  const frame = useRef(0)
  const onScroll = () => {
    frame.current ||= requestAnimationFrame(() => {
      frame.current = 0
      const box = body$.current?.getBoundingClientRect()
      const row = box && document.elementsFromPoint(box.left + 70, box.top + 2).find((e) => e.classList.contains('fl'))
      setTop(Number((row as HTMLElement | undefined)?.dataset.line) || 1)
    })
  }
  const around = useMemo(() => outline.filter((s) => s.line <= top && top <= s.end), [outline, top])
  const stuck = around.filter((s) => s.line < top).slice(-4)
  const toLine = (n: number) => body$.current?.querySelector(`.fl[data-line="${n}"]`)?.scrollIntoView({ block: 'start' })
  const tip = hover !== undefined ? cover.byLine.get(hover) : undefined
  // The groups of lines one set of nodes covers, numbered: a hover lights its group by a rule, not by drawing every line again
  const groups = useMemo(() => {
    const out = new Map<Naming[], number>()
    for (const c of cover.byLine.values()) if (!out.has(c)) out.set(c, out.size)
    return out
  }, [cover])
  // The lines, built once a file, in blocks of a hundred the browser skips while they're out of sight; a line number, pressed or
  // dragged over, refers to those lines in the review session
  const pick = (e: PointerEvent) => dragLines(e, path)
  const rows = useMemo(() => {
    const out = []
    for (let from = 0; from < lines.length; from += 100)
      out.push(
        <div class="fchunk" key={from}>
          {lines.slice(from, from + 100).map((l, j) => {
            const n = from + j + 1
            const c = cover.byLine.get(n)
            return (
              <div key={n} data-line={n} data-cov={c ? groups.get(c) : undefined} class={`fl ${c ? 'covered' : ''} ${touched.has(n) ? 'changed' : ''} ${aim && n >= aim[0] && n <= aim[1] ? 'target' : ''}`}>
                <span class="ln" title="Add this line to the review session, or drag for more; shift-click to take the lines up to it" onPointerDown={pick}>
                  {n}
                </span>
                <span class="cov" />
                <span class="src" dangerouslySetInnerHTML={{ __html: html[from + j] ?? escape(l) }} />
              </div>
            )
          })}
        </div>,
      )
    return out
  }, [lines, html, cover, groups, touched, aim, path])
  return (
    <section class="viewer">
      <div class="vhead">
        <Crumbs path={path} files={files} outline={outline} around={around} onFile={onFile} onSymbol={(s) => go({ ...r, view: 'files', file: path, symbol: s.path, line: undefined })} />
        {at && <Badge tone={at.side === 'head' ? 'green' : 'red'}>{at.side === 'head' ? 'after the change' : 'before the change'}</Badge>}
        {!at && <Badge>working tree</Badge>}
        <Badge tone="blue">named by {plural(names.length, 'node')}</Badge>
        <span class="spacer" />
        {change && (
          <button type="button" class="btn small" onClick={() => go({ view: 'review', entry: r.entry, file: change.path, hunk: change.hunks.length ? 0 : -1 })}>
            <Code size={14} /> Show in the review
          </button>
        )}
        {!src.value.snapshot && project.value?.root && (
          <button type="button" class="btn small ghost vact" title="Open in VS Code at the line you're on (.)" onClick={() => void openInEditor()}>
            <External size={13} /> VS Code
          </button>
        )}
        {project.value?.github && (
          <button type="button" class="btn small ghost vact" title="Open this line on GitHub" onClick={() => void openOnGitHub()}>
            <External size={13} /> GitHub
          </button>
        )}
        <button type="button" class={`iconbtn sm ${side === 'outline' ? 'on' : ''}`} aria-pressed={side === 'outline'} title="The file's outline" aria-label="The file's outline" onClick={() => setSide(side === 'outline' ? 'none' : 'outline')}>
          <PanelRight size={15} />
        </button>
      </div>
      <div class="covtip">
        {tip?.length ? (
          tip.map((n) => (
            <button type="button" key={`${n.doc}#${n.id}`} class="chip link" onClick={() => go({ view: 'docs', doc: n.doc, node: n.id })} title={n.title}>
              <Book size={11} /> {n.node}
            </button>
          ))
        ) : cover.whole.length ? (
          <>
            <span>The whole file:</span>
            {cover.whole.map((n) => (
              <button type="button" key={`${n.doc}#${n.id}`} class="chip" onClick={() => go({ view: 'docs', doc: n.doc, node: n.id })}>
                {n.node}
              </button>
            ))}
          </>
        ) : (
          <span class="faint">Hover a line with a blue bar to see the nodes that cover it.</span>
        )}
      </div>
      <div class="vmain">
        <div
          class="vbody"
          data-at={JSON.stringify({ file: path })}
          data-entry={at?.entry}
          data-side={at?.side}
          ref={body$}
          onScroll={onScroll}
          onMouseLeave={() => setHover(undefined)}
          onMouseOver={(e) => {
            // A peek open under a line is its own code, not that line's
            const n = (e.target as Element).closest('.pk-host') ? 0 : Number((e.target as Element).closest<HTMLElement>('.fl')?.dataset.line)
            if (n && here.value?.line !== n) here.value = { path, line: n, at }
            if (n && n !== hover && cover.byLine.has(n)) setHover(n)
          }}
        >
          {tip && <style>{`.vbody .fl[data-cov="${groups.get(tip)}"] { background: var(--accent-soft); }`}</style>}
          {stuck.length > 0 && (
            // The first lines of the scopes the view is inside, held at its top; one pressed scrolls back to it
            <div class="ss" aria-label="The scopes these lines are in">
              <div class="ss-in">
                {stuck.map((s) => (
                  <div key={`${s.path}:${s.line}`} class="ss-l" role="button" tabIndex={0} title={`Back to ${s.path}`} onClick={() => toLine(s.line)} onKeyDown={(e) => e.key === 'Enter' && toLine(s.line)}>
                    <span class="ln">{s.line}</span>
                    <span class="cov" />
                    <span class="src" dangerouslySetInnerHTML={{ __html: html[s.line - 1] ?? '' }} />
                  </div>
                ))}
              </div>
            </div>
          )}
          {text === null ? (
            <Loading text="Reading the file…" />
          ) : text === undefined ? (
            <Empty icon={<FileIcon />} title="Not in this snapshot">
              {path} isn't on {at ? `the ${at.side} side of this change` : 'disk'}{src.value.snapshot ? ', or this page didn’t keep it' : ''}.
            </Empty>
          ) : (
            rows
          )}
        </div>
        {side === 'outline' && text && (
          <aside class="vside" aria-label="Outline">
            <div class="vside-h">Outline</div>
            <Outline outline={outline} names={names} touched={touched} inView={around[around.length - 1]} onSymbol={(s) => go({ ...r, view: 'files', file: path, symbol: s.path, line: undefined })} onNode={(n) => go({ view: 'docs', doc: n.doc, node: n.id })} />
          </aside>
        )}
      </div>
    </section>
  )
}
