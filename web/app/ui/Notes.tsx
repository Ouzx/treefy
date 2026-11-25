import { useEffect, useRef, useState } from 'preact/hooks'
import { render as md } from '../lib/md'
import { model } from '../lib/tree'
import { ago, copy } from '../lib/util'
import { active, dropNote, go, loadNotes, noteAt, notes, notesOpen, project, putNote, reviews, src, toast } from '../store'
import type { Anchor, Note } from '../types'
import { Badge, Keys } from './bits'
import { Check, CopyIcon, Message, Trash, X } from './icons'

/** Where a note points, in words. */
export function anchorWords(a?: Anchor) {
  if (!a || (!a.doc && !a.file)) return 'The whole change'
  const parts: string[] = []
  if (a.doc) parts.push(a.node ? `${a.doc} › ${a.node}` : a.doc)
  if (a.file) parts.push(`${a.file}${a.lines ? (a.lines[0] === a.lines[1] ? `:${a.lines[0]}` : `:${a.lines[0]}–${a.lines[1]}`) : a.symbol ? `#${a.symbol}` : ''}`)
  return parts.join(' · ')
}

/** Goes where a note points: its node in the review, the change in its file, or the review itself. */
export function goTo(a: Anchor) {
  const entry = active.value
  const r = entry ? reviews.value.get(entry) : undefined
  if (a.doc && a.node) {
    const tree = r?.docs.find((d) => d.path === a.doc)?.tree ?? project.value?.catalog.flows.find((f) => f.path === a.doc)?.tree
    const id = tree ? [...model(tree).names].find(([, n]) => n === a.node)?.[0] : undefined
    return go({ view: 'review', mode: 'split', entry, doc: a.doc, node: id })
  }
  if (a.file) {
    const f = r?.files.find((x) => x.path === a.file)
    const i = f?.hunks.findIndex((h) => !a.lines || (h.new <= a.lines[1] && h.new + Math.max(h.newLines, 1) - 1 >= a.lines[0])) ?? -1
    return go({ view: 'review', mode: 'split', entry, file: a.file, hunk: i >= 0 ? i : f?.hunks.length ? 0 : -1 })
  }
  go({ view: 'review', mode: 'split', entry, doc: a.doc })
}

const newId = () => `n${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`

/** The notes drawer: write your agent a note on what you were looking at, and read what it did about the last ones. */
export function NotesDrawer() {
  const list = notes.value
  const at = noteAt.value
  const entry = active.value
  const e = project.value?.entries.find((x) => x.id === entry)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const box = useRef<HTMLTextAreaElement>(null)
  useEffect(() => box.current?.focus(), [at])
  // An agent answers while the drawer is open: read again now and then
  useEffect(() => {
    const t = setInterval(() => void loadNotes(true), 15000)
    return () => clearInterval(t)
  }, [])
  const open = list.filter((n) => !n.resolved).reverse()
  const done = list.filter((n) => n.resolved).reverse()
  const close = () => (notesOpen.value = false)
  const save = async () => {
    if (!text.trim() || !entry || busy) return
    setBusy(true)
    try {
      await putNote({ id: newId(), entry, at: at ?? {}, text: text.trim(), created: new Date().toISOString() })
      setText('')
      noteAt.value = undefined
      toast('Saved for your agent')
    } catch (err) {
      toast(`The note wasn't saved: ${err instanceof Error ? err.message : String(err)}`)
    } finally {
      setBusy(false)
    }
  }
  const prompt = () => {
    const lines = open.map((n) => `- ${anchorWords(n.at)}: ${n.text.replace(/\n+/g, ' ')}`)
    void copy(`Notes I left on ${e?.label ?? entry} for you to act on:\n\n${lines.join('\n')}\n`).then((ok) => toast(ok ? 'Copied: paste it into Claude' : 'Copy failed: your browser blocked the clipboard'))
  }
  return (
    <div class="scrim side" onMouseDown={(ev) => ev.target === ev.currentTarget && close()}>
      <div class="sheet notes" role="dialog" aria-label="Notes for your agent">
        <div class="mh">
          <Message />
          <div style={{ minWidth: 0 }}>
            <h2>Notes for your agent</h2>
            <div class="faint mono" style={{ fontSize: '12px', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
              {e?.label ?? entry}
            </div>
          </div>
          <span class="spacer" />
          <button type="button" class="iconbtn" onClick={close} aria-label="Close the notes">
            <X />
          </button>
        </div>
        <div class="sbody">
          <div class="composer">
            <div class="on">
              <span class="faint">On</span>
              <span class="anchor mono">{anchorWords(at)}</span>
              {at && (
                <button type="button" class="linkish" onClick={() => (noteAt.value = undefined)}>
                  the whole change instead
                </button>
              )}
            </div>
            <textarea
              ref={box}
              class="input"
              rows={4}
              placeholder="What should your agent change, check or explain?"
              value={text}
              onInput={(ev) => setText(ev.currentTarget.value)}
              onKeyDown={(ev) => (ev.metaKey || ev.ctrlKey) && ev.key === 'Enter' && void save()}
              aria-label="Your note"
            />
            <div class="cact">
              <span class="faint">
                {src.value.snapshot ? (
                  'This page keeps notes in this browser.'
                ) : (
                  <>
                    Your agent reads them with <span class="mono">treefy notes</span> and answers here.
                  </>
                )}
              </span>
              <button type="button" class="btn primary small" disabled={!text.trim() || busy} onClick={() => void save()}>
                Save <Keys keys={['⌘', '↵']} />
              </button>
            </div>
          </div>
          <div class="nlist">
            <div class="nhead">
              <span>
                Open <Badge>{open.length}</Badge>
              </span>
              {open.length > 0 && (
                <button type="button" class="btn small ghost" onClick={prompt} title="Copy the open notes as one prompt">
                  <CopyIcon size={13} /> Copy as a prompt
                </button>
              )}
            </div>
            {open.length ? open.map((n) => <NoteItem key={n.id} n={n} />) : <p class="faint" style={{ fontSize: '13px' }}>No open notes. Leave one on a node or a change with its note button, or press c in the review.</p>}
            {done.length > 0 && (
              <details class="resolved">
                <summary>
                  Resolved <Badge tone="green">{done.length}</Badge>
                </summary>
                {done.map((n) => (
                  <NoteItem key={n.id} n={n} />
                ))}
              </details>
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

function NoteItem({ n }: { n: Note }) {
  const resolve = () => putNote({ ...n, resolved: new Date().toISOString() }).catch((e: unknown) => toast(e instanceof Error ? e.message : String(e)))
  return (
    <div class={`note ${n.resolved ? 'resolved' : ''}`}>
      <div class="nh">
        <button type="button" class="anchor mono linkish" title="Show it" onClick={() => ((notesOpen.value = false), goTo(n.at))}>
          {anchorWords(n.at)}
        </button>
        <span class="faint">{ago(n.created)}</span>
        <span class="spacer" />
        {!n.resolved && (
          <button type="button" class="iconbtn sm" title="Mark resolved yourself" aria-label="Mark resolved" onClick={() => void resolve()}>
            <Check size={14} />
          </button>
        )}
        <button type="button" class="iconbtn sm" title="Delete" aria-label="Delete the note" onClick={() => void dropNote(n.id).catch((e: unknown) => toast(e instanceof Error ? e.message : String(e)))}>
          <Trash size={14} />
        </button>
      </div>
      <div class="prose small" dangerouslySetInnerHTML={{ __html: md(n.text) }} />
      {n.reply && (
        <div class="reply">
          <span class="who">Agent{n.resolved ? ` · ${ago(n.resolved)}` : ''}</span>
          <div class="prose small" dangerouslySetInnerHTML={{ __html: md(n.reply) }} />
        </div>
      )}
    </div>
  )
}
