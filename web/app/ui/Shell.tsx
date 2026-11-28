import { Fragment, type ComponentChildren } from 'preact'
import { useEffect, useMemo, useRef, useState } from 'preact/hooks'
import { fuzzy, plural } from '../lib/util'
import { model, places } from '../lib/tree'
import { active, cycleTheme, failure, go, helpOpen, name, names, notes, open, sessionOpen, paletteOpen, patch, project, reviews, route, settings, settingsOpen, src, toasts, writeNote, type Route, type View } from '../store'
import type { Entry } from '../types'
import { Atlas } from './Atlas'
import { Avatar, Empty, EntryIcon, Keys, Loading, Menu } from './bits'
import { Files } from './Files'
import { Alert, Book, Branch, Code, Columns, Command, FileIcon, Gear, Keyboard, Logo, Message, Monitor, Moon, Orbit, Plus, Pulse, Search, Sun, Tree, UpDown, Wand, X } from './icons'
import { Mention } from './Mention'
import { PeekKeys } from './Peek'
import { SessionDock } from './Session'
import { Overview } from './Overview'
import { ReviewView, typing } from './Review'
import { SettingsDialog } from './Settings'
import { Wizard } from './Wizard'

const TABS: { view: View; label: string; icon: ComponentChildren }[] = [
  { view: 'overview', label: 'Overview', icon: <Pulse size={15} /> },
  { view: 'review', label: 'Review', icon: <Columns size={15} /> },
  { view: 'wizard', label: 'Wizard', icon: <Wand size={15} /> },
  { view: 'prs', label: 'PRs', icon: <Branch size={15} /> },
  { view: 'files', label: 'Files', icon: <Code size={15} /> },
  { view: 'docs', label: 'Docs', icon: <Orbit size={15} /> },
]

/** The entry a review opens on when none is picked: the first variant, else the newest commit. */
export const firstEntry = (entries: Entry[]) => entries.find((e) => e.target.kind !== 'commit') ?? entries[0]

export function Shell() {
  const p = project.value
  const r = route.value
  useEffect(() => {
    let g = false
    const keys = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault()
        paletteOpen.value = !paletteOpen.value
        return
      }
      // Back and forward, as the browser's own Alt+arrows and the mouse's side buttons go, where the app keeps its place in the address
      if (e.altKey && !e.metaKey && !e.ctrlKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight') && !typing(e) && !src.value.snapshot) {
        e.preventDefault()
        if (e.key === 'ArrowLeft') history.back()
        else history.forward()
        return
      }
      if (typing(e) || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === '?') helpOpen.value = !helpOpen.value
      else if (e.key === 'Escape') (paletteOpen.value = false), (helpOpen.value = false), (settingsOpen.value = false), (sessionOpen.value = false)
      else if (e.key === ',') settingsOpen.value = !settingsOpen.value
      else if (e.key === 'N') sessionOpen.value = !sessionOpen.value
      else if (e.key === '/') {
        e.preventDefault()
        paletteOpen.value = true
      } else if (g) {
        g = false
        const view = ({ o: 'overview', r: 'review', w: 'wizard', d: 'docs', p: 'prs', f: 'files' } as Record<string, View>)[e.key]
        if (view) go({ view, entry: route.value.entry })
      } else if (e.key === 'g') {
        g = true
        setTimeout(() => (g = false), 900)
      } else if (e.key === 't') cycleTheme()
    }
    document.addEventListener('keydown', keys)
    return () => document.removeEventListener('keydown', keys)
  }, [])

  const entry = p?.entries.find((e) => e.id === r.entry)
  return (
    <div>
      <header class="topbar">
        <div class="bar">
          <button type="button" class="brand" style={{ border: 0, background: 'none', padding: 0 }} onClick={() => go({ view: 'overview' })} aria-label="treefy, overview">
            <Logo class="brand-mark" />
            treefy
          </button>
          <span class="slash">/</span>
          <Menu
            label="Switch project"
            trigger={() => (
              <button type="button" class="switch">
                <Avatar name={name.value || 'treefy'} />
                <span class="label">{name.value || '…'}</span>
                <UpDown size={14} class="chev" />
              </button>
            )}
          >
            {(close) => <Projects close={close} />}
          </Menu>
          {p && (r.view === 'review' || r.view === 'wizard' || r.view === 'docs' || (r.view === 'files' && r.entry)) && (
            <>
              <span class="slash">/</span>
              <EntryMenu entries={p.entries} current={entry} onPick={(e) => patch({ entry: e.id, doc: undefined, node: undefined, file: undefined, hunk: undefined })} />
            </>
          )}
          <span class="spacer" />
          <button type="button" class="search" onClick={() => (paletteOpen.value = true)} aria-label="Search and run commands">
            <Search size={14} />
            <span class="lbl">Search flows, nodes, files…</span>
            <Keys keys={['⌘', 'K']} />
          </button>
          <ThemeButton />
          <button type="button" class="iconbtn" onClick={() => (settingsOpen.value = true)} aria-label="Settings" title="Settings (,)">
            <Gear />
          </button>
          <button type="button" class="iconbtn" onClick={() => (helpOpen.value = true)} aria-label="Keyboard shortcuts" title="Keyboard shortcuts (?)">
            <Keyboard />
          </button>
        </div>
        <nav class="tabs" aria-label="Views">
          {TABS.map((t) => (
            <button
              type="button"
              key={t.view}
              class="tab"
              aria-current={r.view === t.view ? 'page' : undefined}
              onClick={() => go({ view: t.view, entry: r.entry ?? ((t.view === 'review' || t.view === 'wizard') && p ? firstEntry(p.entries)?.id : undefined) })}
            >
              {t.icon}
              {t.label}
              {t.view === 'review' && p && <span class="count">{p.entries.filter((e) => e.target.kind !== 'commit').length || p.entries.length}</span>}
            </button>
          ))}
        </nav>
      </header>
      <main>
        {p ? (
          <Page view={r.view} />
        ) : failure.value ? (
          <Empty icon={<Alert />} title="This repo can't be read">
            {failure.value}
          </Empty>
        ) : (
          <Loading text="Reading the repo…" />
        )}
      </main>
      {paletteOpen.value && <Palette />}
      {helpOpen.value && <Help />}
      {settingsOpen.value && <SettingsDialog />}
      <SessionDock />
      <Mention />
      <PeekKeys />
      <div class="toasts" aria-live="polite">
        {toasts.value.map((t) => (
          <div key={t.id} class="toast">
            {t.text}
          </div>
        ))}
      </div>
    </div>
  )
}

/** The project switcher's list: each repo, and with the server, a folder's repo connected by its path, or one disconnected. */
function Projects({ close }: { close: () => void }) {
  const [adding, setAdding] = useState(false)
  const [path, setPath] = useState('')
  const [error, setError] = useState<string>()
  const field = useRef<HTMLInputElement>(null)
  useEffect(() => field.current?.focus(), [adding])
  const pick = (n: string) => {
    close()
    if (n !== name.value) {
      go({ view: 'overview' })
      void open(n)
    }
  }
  // Refused: the reason shows in place, under the list
  const run = (act: () => Promise<void>) => {
    setError(undefined)
    act().catch((e: unknown) => setError(e instanceof Error ? e.message : String(e)))
  }
  const s = src.value
  return (
    <>
      <div class="mg">Projects</div>
      {names.value.map((n, i) => (
        <div key={n} style={{ display: 'flex', alignItems: 'center' }}>
          <button type="button" class={`mi ${n === name.value ? 'on' : ''}`} onClick={() => pick(n)}>
            <Avatar name={n} />
            <span>{n}</span>
            {n === name.value && <span class="faint">current</span>}
          </button>
          {i > 0 && s.disconnect && (
            <button
              type="button"
              class="iconbtn sm"
              aria-label={`Disconnect ${n}`}
              title="Disconnect"
              onClick={() =>
                run(async () => {
                  await s.disconnect!(n)
                  names.value = names.value.filter((x) => x !== n)
                  if (n === name.value) pick(names.value[0]!)
                })
              }
            >
              <X size={14} />
            </button>
          )}
        </div>
      ))}
      {s.connect &&
        (adding ? (
          <form
            style={{ display: 'flex', gap: '6px', padding: '6px 4px 2px' }}
            onSubmit={(e) => {
              e.preventDefault()
              run(async () => {
                const n = await s.connect!(path.trim())
                names.value = await s.projects()
                pick(n)
              })
            }}
          >
            <input ref={field} class="input" required placeholder="/path/to/a/repo" value={path} onInput={(e) => setPath(e.currentTarget.value)} aria-label="The folder's absolute path" />
            <button type="submit" class="btn">
              Connect
            </button>
          </form>
        ) : (
          <button type="button" class="mi" onClick={() => setAdding(true)}>
            <Plus size={14} />
            <span>Connect a folder…</span>
          </button>
        ))}
      {error && (
        <div role="alert" style={{ padding: '6px 10px', color: 'var(--red)', fontSize: '12.5px', overflowWrap: 'anywhere' }}>
          {error}
        </div>
      )}
    </>
  )
}

function Page({ view }: { view: View }) {
  if (view === 'review') return <ReviewView />
  if (view === 'wizard') return <Wizard />
  if (view === 'docs') return <Atlas kind="docs" />
  if (view === 'prs') return <Atlas kind="prs" />
  if (view === 'files') return <Files />
  return <Overview />
}

function EntryMenu({ entries, current, onPick }: { entries: Entry[]; current?: Entry; onPick: (e: Entry) => void }) {
  const groups: [string, Entry[]][] = [
    ['Branches and worktrees', entries.filter((e) => e.target.kind !== 'commit')],
    ['Commits', entries.filter((e) => e.target.kind === 'commit')],
  ]
  return (
    <Menu
      label="Switch the change under review"
      trigger={() => (
        <button type="button" class="switch">
          <EntryIcon entry={current} />
          <span class="label mono" style={{ fontSize: '13px' }}>
            {current?.label ?? 'Pick a change'}
          </span>
          <UpDown size={14} class="chev" />
        </button>
      )}
    >
      {(close) =>
        groups.map(([title, list]) =>
          list.length ? (
            <div key={title}>
              <div class="mg">{title}</div>
              {list.map((e) => (
                <button
                  key={e.id}
                  type="button"
                  class={`mi ${e.id === current?.id ? 'on' : ''}`}
                  onClick={() => {
                    close()
                    onPick(e)
                  }}
                >
                  <EntryIcon entry={e} />
                  <span style={{ minWidth: 0 }}>
                    <span class="mono" style={{ fontSize: '12.5px' }}>
                      {e.label}
                    </span>
                    {e.subject && <span class="sub">{e.subject}</span>}
                  </span>
                  <span />
                </button>
              ))}
            </div>
          ) : null,
        )
      }
    </Menu>
  )
}

function ThemeButton() {
  const t = settings.value.theme
  const next = t === 'system' ? 'light' : t === 'light' ? 'dark' : 'system'
  return (
    <button type="button" class="iconbtn" onClick={cycleTheme} aria-label={`Theme: ${t}. Switch to ${next}`} title={`Theme: ${t} (t)`}>
      {t === 'system' ? <Monitor /> : t === 'light' ? <Sun /> : <Moon />}
    </button>
  )
}

interface Item {
  group: string
  label: string
  hint?: string
  icon: ComponentChildren
  run: () => void
}

/** ⌘K: every place worth going and every command, fuzzy matched. */
function Palette() {
  const [q, setQ] = useState('')
  const [at, setAt] = useState(0)
  const input = useRef<HTMLInputElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const p = project.value
  const reviewsNow = reviews.value
  const items = useMemo<Item[]>(() => {
    if (!p) return []
    const out: Item[] = []
    const close = () => (paletteOpen.value = false)
    const to = (r: Route) => () => (close(), go(r))
    const views: [View, string, ComponentChildren][] = [
      ['overview', 'Overview', <Pulse />],
      ['review', 'Review', <Columns />],
      ['wizard', 'Wizard', <Wand />],
      ['prs', 'PRs', <Branch />],
      ['files', 'Files', <Code />],
      ['docs', 'Docs', <Orbit />],
    ]
    for (const [view, label, icon] of views) out.push({ group: 'Go to', label, icon, run: to({ view, entry: route.value.entry ?? (view === 'review' || view === 'wizard' ? firstEntry(p.entries)?.id : undefined) }) })
    for (const e of p.entries) out.push({ group: 'Changes', label: e.label, hint: e.subject, icon: <EntryIcon entry={e} />, run: to({ view: 'review', entry: e.id }) })
    const seenFiles = new Set<string>()
    for (const f of p.catalog.flows) {
      out.push({ group: 'Flows', label: f.title, hint: f.path, icon: <Book />, run: to({ view: 'docs', doc: f.path }) })
      const m = model(f.tree)
      for (const [id, n] of m.byId) {
        const nm = m.names.get(id)
        if (nm) out.push({ group: 'Nodes', label: nm, hint: f.title, icon: <Tree />, run: to({ view: 'docs', doc: f.path, node: id }) })
        for (const pl of places(n))
          if (!seenFiles.has(pl.path)) {
            seenFiles.add(pl.path)
            out.push({ group: 'Files', label: pl.path, icon: <FileIcon />, run: to({ view: 'files', file: pl.path }) })
          }
      }
    }
    const cur = route.value.entry && reviewsNow.get(route.value.entry)
    if (cur)
      for (const f of cur.files)
        if (!seenFiles.has(f.path)) {
          seenFiles.add(f.path)
          out.push({ group: 'Files', label: f.path, hint: 'changed', icon: <FileIcon />, run: to({ view: 'files', file: f.path, entry: route.value.entry, side: 'head' }) })
        }
    const act = (label: string, icon: ComponentChildren, run: () => void, hint?: string) => out.push({ group: 'Commands', label, icon, hint, run: () => (close(), run()) })
    act('Switch theme', <Monitor />, cycleTheme, 't')
    act('Settings', <Gear />, () => (settingsOpen.value = true), ',')
    act('Write in the review session', <Message />, () => writeNote(), 'N')
    act('Keyboard shortcuts', <Keyboard />, () => (helpOpen.value = true), '?')
    if (route.value.view === 'review') {
      act('Show the flags and the PR body', <Command />, () => patch({ mode: 'flags' }), 'f')
      act('Show the coverage map', <Command />, () => patch({ mode: 'map' }), 'm')
      act('Show flows beside code', <Command />, () => patch({ mode: 'split' }), 's')
    }
    return out
  }, [p, reviewsNow])

  const shown = useMemo(() => {
    if (!q.trim()) {
      const order = ['Go to', 'Changes', 'Flows', 'Commands']
      return items.filter((i) => order.includes(i.group)).map((i) => ({ i, hits: [] as number[] }))
    }
    return items
      .map((i) => ({ i, m: fuzzy(q.trim(), i.label) }))
      .filter((x): x is { i: Item; m: { score: number; hits: number[] } } => !!x.m)
      .sort((a, b) => b.m.score - a.m.score)
      .slice(0, 60)
      .map((x) => ({ i: x.i, hits: x.m.hits }))
  }, [q, items])

  useEffect(() => input.current?.focus(), [])
  useEffect(() => setAt(0), [q])
  useEffect(() => list.current?.querySelector('.pi.on')?.scrollIntoView({ block: 'nearest' }), [at])

  const keys = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown') (e.preventDefault(), setAt(Math.min(at + 1, shown.length - 1)))
    else if (e.key === 'ArrowUp') (e.preventDefault(), setAt(Math.max(at - 1, 0)))
    else if (e.key === 'Enter') (e.preventDefault(), shown[at]?.i.run())
    else if (e.key === 'Escape') paletteOpen.value = false
  }
  let last = ''
  return (
    <div class="scrim" onMouseDown={(e) => e.target === e.currentTarget && (paletteOpen.value = false)}>
      <div class="palette" role="dialog" aria-label="Command menu">
        <div class="pin">
          <Search size={18} />
          <input ref={input} value={q} onInput={(e) => setQ(e.currentTarget.value)} onKeyDown={keys} placeholder="Search changes, flows, nodes, files, commands…" aria-label="Search" />
          <kbd>esc</kbd>
        </div>
        <div class="plist" ref={list} role="listbox">
          {shown.length === 0 && <div class="empty">Nothing matches “{q}”.</div>}
          {shown.map(({ i, hits }, n) => {
            const head = i.group !== last ? i.group : ''
            last = i.group
            return (
              <div key={`${i.group}:${i.label}:${i.hint ?? ''}:${n}`}>
                {head && <div class="pg">{head}</div>}
                <div class={`pi ${n === at ? 'on' : ''}`} role="option" aria-selected={n === at} onMouseMove={() => n !== at && setAt(n)} onClick={() => i.run()}>
                  <span class="pic">{i.icon}</span>
                  <span class="pl">{mark(i.label, hits)}</span>
                  {i.hint && <span class="ph">{i.hint}</span>}
                </div>
              </div>
            )
          })}
        </div>
        <div class="pf">
          <span>
            <Keys keys={['↑', '↓']} /> move
          </span>
          <span>
            <Keys keys={['↵']} /> open
          </span>
          <span style={{ marginLeft: 'auto' }}>{plural(shown.length, 'result')}</span>
        </div>
      </div>
    </div>
  )
}

const mark = (s: string, hits: number[]) => {
  if (!hits.length) return s
  const set = new Set(hits)
  const out: ComponentChildren[] = []
  let run = ''
  let on = false
  for (let i = 0; i <= s.length; i++) {
    const h = set.has(i)
    if (i === s.length || h !== on) {
      if (run) out.push(on ? <mark key={i}>{run}</mark> : run)
      run = ''
      on = h
    }
    if (i < s.length) run += s[i]
  }
  return out
}

function Help() {
  const groups: [string, [string, string[]][]][] = [
    ['Anywhere', [['Command menu', ['⌘', 'K']], ['Search', ['/']], ['Shortcuts', ['?']], ['Settings', [',']], ['Open or fold the review session', ['⇧', 'N']], ['Switch theme', ['t']], ['Go to Overview, Review, Wizard, Docs, PRs, Files', ['g', 'o r w d p f']], ['Back or forward, as the mouse’s side buttons', ['Alt', '←', '→']]]],
    ['Review', [['Next or previous node to review', ['j', 'k']], ['Next or previous change', ['n', 'p']], ['Mark what you picked reviewed', ['x']], ['Open or close its section and flags', ['o']], ['Add what you picked to the review session', ['c']], ['Next or previous flow', [']', '[']], ['Back to the whole flow', ['esc']], ['Flows, map, flags', ['s', 'm', 'f']], ['Hide or show whitespace-only changes', ['w']]]],
    ['Wizard', [['Next or previous step', ['→', '←']], ['Mark the step reviewed and go on', ['x']], ['Add the step to the review session', ['c']]]],
  ]
  return (
    <div class="scrim" onMouseDown={(e) => e.target === e.currentTarget && (helpOpen.value = false)}>
      <div class="modal" role="dialog" aria-label="Keyboard shortcuts">
        <div class="mh">
          <Keyboard />
          <h2>Keyboard shortcuts</h2>
          <span class="spacer" />
          <kbd>esc</kbd>
        </div>
        <div class="mb">
          {groups.map(([title, rows]) => (
            <Fragment key={title}>
              <h4>{title}</h4>
              {rows.map(([label, keys]) => (
                <div class="krow" key={label}>
                  <span>{label}</span>
                  <Keys keys={keys} />
                </div>
              ))}
            </Fragment>
          ))}
        </div>
      </div>
    </div>
  )
}

