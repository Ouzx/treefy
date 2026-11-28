import { useEffect, useRef, useState } from 'preact/hooks'
import { render as md } from '../lib/md'
import { model } from '../lib/tree'
import { ago, copy, plural } from '../lib/util'
import { active, dropNote, go, loadNotes, newSessionId, noteAt, notes, openSession, project, putNote, reviews, route, sessionId, sessionList, sessionOpen, src, toast } from '../store'
import type { Anchor, Note } from '../types'
import { Check, CopyIcon, Message, Minus, Plus, Trash, X } from './icons'

/** Where a note points, in words. */
export function anchorWords(a?: Anchor) {
  if (!a || (!a.doc && !a.file && !a.pr)) return 'The whole change'
  const parts: string[] = []
  if (a.pr) parts.push(a.pr.startsWith('pr:') ? `PR #${a.pr.slice(3)}` : `branch ${a.pr.slice(7)}`)
  if (a.doc) parts.push(a.node ? `${a.doc} › ${a.node}` : a.doc)
  if (a.file) parts.push(`${a.file}${a.lines ? (a.lines[0] === a.lines[1] ? `:${a.lines[0]}` : `:${a.lines[0]}–${a.lines[1]}`) : a.symbol ? `#${a.symbol}` : ''}`)
  return parts.join(' · ')
}

/** Goes where a note points, on the change it was written on: its node in the review, its change, else its lines in Files. */
export function goTo(a: Anchor, entry = active.value) {
  if (a.pr) return go({ view: 'atlas', atlas: 'prs', pr: a.pr })
  const r = entry ? reviews.value.get(entry) : undefined
  if (a.doc && a.node) {
    const tree = r?.docs.find((d) => d.path === a.doc)?.tree ?? project.value?.catalog.flows.find((f) => f.path === a.doc)?.tree
    const id = tree ? [...model(tree).names].find(([, n]) => n === a.node)?.[0] : undefined
    return go({ view: 'review', mode: 'split', entry, doc: a.doc, node: id })
  }
  if (a.file) {
    const f = r?.files.find((x) => x.path === a.file)
    if (!f) return go({ view: 'files', entry, file: a.file, line: a.lines?.[0], symbol: a.symbol })
    const i = f.hunks.findIndex((h) => !a.lines || (h.new <= a.lines[1] && h.new + Math.max(h.newLines, 1) - 1 >= a.lines[0]))
    return go({ view: 'review', mode: 'split', entry, file: a.file, hunk: i >= 0 ? i : f.hunks.length ? 0 : -1 })
  }
  go({ view: 'review', mode: 'split', entry, doc: a.doc })
}

const newId = () => `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`

/** The open notes as one prompt an agent acts on: the session, each note in order with its id, change and place, and how to resolve it. */
function asPrompt(id: string, open: Note[]) {
  const one = (n: Note, i: number) => {
    const where = [n.entry && `on ${n.entry}`, (n.at.doc || n.at.file || n.at.pr) && `at ${anchorWords(n.at)}`].filter(Boolean).join(', ')
    const words = n.text ? n.text.split('\n').map((l) => `   ${l}`.trimEnd()) : []
    return [`${i + 1}. [${n.id}]${where ? ` ${where}` : ''}`, ...words].join('\n')
  }
  return `My review notes from treefy web, session ${id}: ${plural(open.length, 'open note')}. Act on each, in order; when one is done, resolve it with what you did: treefy notes --resolve <id> --reply "<what you did>"\n\n${open.map(one).join('\n\n')}\n`
}

/**
 * The review session, floating at the bottom right of every page: your notes, questions and references for your agent in the order
 * you wrote them, its answers beside them. Folded, it's a pill with how many notes wait. The session it shows is the one
 * `treefy notes` reads, so your agent picks up where you are without being told which.
 */
export function SessionDock() {
  const waiting = notes.value.filter((n) => !n.resolved).length
  if (!project.value) return null
  if (!sessionOpen.value)
    return (
      <button type="button" class="dockpill" onClick={() => (sessionOpen.value = true)} title="Review session (N)" aria-label={`Review session: ${waiting} open`}>
        <Message size={15} />
        Review session
        {waiting > 0 && <span class="count">{waiting}</span>}
      </button>
    )
  return <Dock />
}

function Dock() {
  const list = notes.value
  const id = sessionId.value
  const at = noteAt.value
  const s = sessionList.value.find((x) => x.id === id)
  const open = list.filter((n) => !n.resolved)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [copied, setCopied] = useState(0)
  const [menu, setMenu] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  const end = useRef<HTMLDivElement>(null)
  useEffect(() => box.current?.focus(), [at])
  useEffect(() => end.current?.scrollIntoView({ block: 'end' }), [list.length, id])
  // An agent answers while the session is open: read it again now and then
  useEffect(() => {
    const t = setInterval(() => void loadNotes(true), 15000)
    return () => clearInterval(t)
  }, [])
  const add = async () => {
    if ((!text.trim() && !at) || busy) return
    setBusy(true)
    try {
      const entry = route.value.entry
      // Written before the sessions were read: the note starts one
      const session = id ?? (sessionId.value = newSessionId())
      await putNote({ id: newId(), session, ...(entry && { entry }), at: at ?? {}, text: text.trim(), created: new Date().toISOString() })
      setText('')
      noteAt.value = undefined
    } catch (err) {
      toast(`The note wasn't saved: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setBusy(false)
    }
  }
  const copyAll = async () => {
    if (!id) return
    if (await copy(asPrompt(id, open))) setCopied(open.length)
    else toast('Copy failed: your browser blocked the clipboard')
  }
  return (
    <section class="dock" role="dialog" aria-label="Review session">
      <header class="dockh">
        <Message size={15} />
        <button type="button" class="dockt" onClick={() => setMenu(!menu)} aria-expanded={menu} title="Your review sessions">
          <b>Review session</b>
          <span>
            {s?.started ? `started ${ago(s.started)}` : 'new'} · {open.length} open of {list.length}
          </span>
        </button>
        <button type="button" class="iconbtn" onClick={() => void openSession().then(() => setMenu(false))} title="Start a new session" aria-label="Start a new session">
          <Plus size={15} />
        </button>
        <button type="button" class="iconbtn" onClick={() => (sessionOpen.value = false)} title="Fold it away (N)" aria-label="Fold the review session">
          <Minus size={15} />
        </button>
      </header>
      {menu && (
        <div class="dockmenu" role="menu">
          {sessionList.value.map((x) => (
            <button type="button" key={x.id} role="menuitem" class={x.id === id ? 'on' : ''} onClick={() => void openSession(x.id).then(() => setMenu(false))}>
              <span class="dmt">{x.title || 'No notes yet'}</span>
              <span class="faint">
                {x.started ? ago(x.started) : 'new'} · {x.open} open of {x.notes}
              </span>
            </button>
          ))}
        </div>
      )}
      <div class="dockl">
        {list.length ? (
          list.map((n) => <Item key={n.id} n={n} />)
        ) : (
          <p class="dockempty">Your notes, questions and references for your agent, in the order you write them. Press c on a node or a change, a note button, a line number in Files, or write below.</p>
        )}
        <div ref={end} />
      </div>
      {copied > 0 && (
        <div class="dockask">
          <span>Copied {plural(copied, 'open note')}. Start a new session, or keep going in this one?</span>
          <button type="button" class="btn small" onClick={() => void openSession().then(() => setCopied(0))}>
            New session
          </button>
          <button type="button" class="btn small ghost" onClick={() => setCopied(0)}>
            Keep going
          </button>
        </div>
      )}
      <div class="dockc">
        {at && (
          <div class="dockat">
            <span class="anchor mono">{anchorWords(at)}</span>
            <button type="button" class="iconbtn sm" onClick={() => (noteAt.value = undefined)} aria-label="Point at nothing" title="Point at nothing">
              <X size={13} />
            </button>
          </div>
        )}
        <textarea
          ref={box}
          class="input"
          rows={2}
          placeholder={at ? 'Your note on it, or Enter to keep it as a reference' : 'A note or a question for your agent'}
          value={text}
          onInput={(e) => setText(e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
              e.preventDefault()
              void add()
            }
          }}
          aria-label="Your note"
        />
        <div class="dockf">
          <span class="faint">
            {src.value.snapshot ? (
              'Kept in this browser.'
            ) : (
              <>
                Your agent reads it with <span class="mono">treefy notes</span>
              </>
            )}
          </span>
          <button type="button" class="btn small" disabled={!open.length} onClick={() => void copyAll()} title="Copy the open notes as one prompt for your agent">
            <CopyIcon size={13} /> Copy review notes
          </button>
        </div>
      </div>
    </section>
  )
}

function Item({ n }: { n: Note }) {
  const fail = (e: unknown) => toast(e instanceof Error ? e.message : String(e))
  const placed = !!(n.at.doc || n.at.file || n.at.pr)
  return (
    <div class={`dnote ${n.resolved ? 'resolved' : ''}`}>
      <div class="dnh">
        {placed ? (
          <button type="button" class="anchor mono linkish" title="Show it" onClick={() => goTo(n.at, n.entry)}>
            {anchorWords(n.at)}
          </button>
        ) : (
          <span class="faint">To your agent</span>
        )}
        <span class="faint">{ago(n.created)}</span>
        <span class="spacer" />
        {!n.resolved && (
          <button type="button" class="iconbtn sm" title="Mark it resolved yourself" aria-label="Mark resolved" onClick={() => void putNote({ ...n, resolved: new Date().toISOString() }).catch(fail)}>
            <Check size={14} />
          </button>
        )}
        <button type="button" class="iconbtn sm" title="Delete" aria-label="Delete the note" onClick={() => void dropNote(n.id).catch(fail)}>
          <Trash size={14} />
        </button>
      </div>
      {n.text && <div class="prose small" dangerouslySetInnerHTML={{ __html: md(n.text) }} />}
      {n.reply && (
        <div class="reply">
          <span class="who">Agent{n.resolved ? ` · ${ago(n.resolved)}` : ''}</span>
          <div class="prose small" dangerouslySetInnerHTML={{ __html: md(n.reply) }} />
        </div>
      )}
    </div>
  )
}
