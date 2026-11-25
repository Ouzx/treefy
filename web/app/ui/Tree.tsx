import type { ComponentChildren } from 'preact'
import type { Span, Tree } from '../../../src'
import type { State } from '../lib/marks'
import { groups, type Group } from '../lib/tree'
import { settings } from '../store'
import { Spans } from './bits'
import { Check, Flag, Message } from './icons'

/** What a node shows beside its words. */
export interface Decor {
  /** How far it is reviewed; undefined when there is nothing of it to review. */
  state?: State
  /** Its line, notes or section changed. */
  changed?: boolean
  /** Its section, and whether its words changed. */
  section?: { changed: boolean }
  /** Whether its section and flags show under it. */
  open?: boolean
  flags?: number
  /** The code changes it explains. */
  codes?: number
  /** Open notes left on it. */
  notes?: number
  /** The nodes a fold hides under it. */
  hidden?: number
}

type Place = { path: string; line?: number; symbol?: string }

export interface TreeProps {
  tree: Tree
  closed?: ReadonlySet<string>
  keep?: (id: string) => boolean
  sel?: string
  linked?: ReadonlySet<string>
  decor?: (id: string) => Decor
  /** What opens under a node: its section, its flags. */
  under?: (id: string) => ComponentChildren
  onPress?: (id: string) => void
  onFold?: (id: string) => void
  onCheck?: (id: string) => void
  onOpen?: (id: string) => void
  onComment?: (id: string) => void
  onRef?: (p: Place) => void
  onWiki?: (l: { doc: string; node?: string }) => void
  dense?: boolean
}

/**
 * A tree as blocks, one a node with its notes, so whatever marks a node (pressed, linked, reviewed) covers its notes too.
 * Modern draws each level's line and a dot a node; classic keeps the text rails the doc holds.
 */
export function FlowTree(props: TreeProps) {
  const classic = settings.value.tree === 'classic'
  const list = groups(props.tree, props.closed, props.keep)
  return (
    <div class={`ftree ${classic ? 'classic' : 'modern'} ${props.dense ? 'dense' : ''}`} role="tree">
      {list.map((g) => (
        <Block key={g.id} g={g} classic={classic} p={props} />
      ))}
    </div>
  )
}

const tone = (d?: string) => (d === '+' ? 'add' : d === '-' ? 'del' : '')
const sign = (d?: string) => (d === '+' ? '+' : d === '-' ? '−' : '')

function Block({ g, classic, p }: { g: Group; classic: boolean; p: TreeProps }) {
  const d = p.decor?.(g.id) ?? {}
  const pressable = !!p.onPress
  const cls = ['grp', g.gap && 'gap', p.sel === g.id && 'sel', p.linked?.has(g.id) && 'linked', d.state === 'done' && 'done', pressable && 'press'].filter(Boolean).join(' ')
  const words = (spans: Span[]) => <Spans spans={spans} onRef={p.onRef} onWiki={p.onWiki} />
  const extra = p.under?.(g.id)
  return (
    <div class={cls} data-node={g.id} style={{ '--d': g.depth }} role="treeitem" aria-selected={p.sel === g.id} onClick={pressable ? () => p.onPress!(g.id) : undefined}>
      {classic && g.gap && (
        <div class={`gl ${tone(g.gap.diff)}`}>
          <span class="gm">{sign(g.gap.diff)}</span>
          <span class="rails">{g.gap.rails}</span>
        </div>
      )}
      <div class={`gl ${tone(g.diff)}`}>
        <span class="gm">{sign(g.diff)}</span>
        {classic && <span class="rails">{g.rails}</span>}
        <span class="gt">{classic ? words(g.lead) : <Words spans={g.spans} words={words} />}</span>
        <Side g={g} d={d} p={p} />
      </div>
      {g.notes.map((n, i) => (
        <div key={i} class={`gn ${tone(n.diff)}`}>
          <span class="gm">{sign(n.diff)}</span>
          {classic && <span class="rails">{n.rails}</span>}
          <span class="gt">{words(n.spans)}</span>
        </div>
      ))}
      {extra && (
        <div class="gx" onClick={(e) => e.stopPropagation()}>
          {extra}
        </div>
      )}
      {!classic && <Guides g={g} d={d} onFold={p.onFold} />}
    </div>
  )
}

/** A node's words, modern: its step as a badge, and a dot where the leader's dots were, its description quieter after it. */
function Words({ spans, words }: { spans: Span[]; words: (s: Span[]) => ComponentChildren }) {
  const fix = (list: Span[]) =>
    list.flatMap((s, j): Span[] => (s.kind === 'step' ? [{ ...s, text: s.text.replace(/\.$/, '') }] : s.kind === 'text' && !s.text.trim() && list[j - 1]?.kind === 'step' ? [] : [s]))
  const i = spans.findIndex((s) => s.kind === 'leader')
  if (i < 0) return <>{words(fix(spans))}</>
  return (
    <>
      {words(fix(spans.slice(0, i)))}
      <span class="s-sep" aria-hidden="true">
        ·
      </span>
      <span class="desc">{words(spans.slice(i + 1))}</span>
    </>
  )
}

/** Where a line sits in a tree, as its guides draw it. */
export type Geo = Pick<Group, 'id' | 'depth' | 'guides' | 'last' | 'kids' | 'open' | 'diff'>

/** One node on one line, as the map lists it: its levels' lines, its dot and its words. */
export function TreeLine({ g, d = {}, onPress }: { g: Group; d?: Decor; onPress?: () => void }) {
  const classic = settings.value.tree === 'classic'
  const words = (s: Span[]) => <Spans spans={s} />
  return (
    <div class={`grp one ${d.state === 'done' ? 'done' : ''} ${onPress ? 'press' : ''}`} style={{ '--d': g.depth }} onClick={onPress}>
      <div class={`gl ${tone(g.diff)}`}>
        <span class="gm">{sign(g.diff)}</span>
        {classic && <span class="rails">{g.rails}</span>}
        <span class="gt">{classic ? words(g.lead) : <Words spans={g.spans} words={words} />}</span>
      </div>
      {!classic && <Guides g={g} d={d} />}
    </div>
  )
}

/** The lines of the levels above a node, its connector, the line down to its children, and its dot: a fold button when it has children. */
export function Guides({ g, d, onFold, kind: as }: { g: Geo; d: Decor; onFold?: (id: string) => void; kind?: string }) {
  const kind = d.state === 'done' ? 'done' : (as ?? (g.diff === '+' ? 'add' : g.diff === '-' ? 'del' : d.changed ? 'chg' : d.codes ? 'code' : ''))
  const can = g.kids && !!onFold
  const dot = (
    <>
      {d.state === 'done' && <Check size={9} />}
      {can && (
        <svg class="chev" width="9" height="9" viewBox="0 0 10 10" aria-hidden="true">
          <path d={g.open ? 'M2 3.5 5 6.5 8 3.5' : 'M3.5 2 6.5 5 3.5 8'} fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" />
        </svg>
      )}
    </>
  )
  const cls = `tm ${kind} ${g.depth === 0 ? 'root' : ''} ${can ? 'can' : ''} ${g.kids && !g.open ? 'shut' : ''}`
  return (
    <span class="guides">
      {g.guides.map((on, k) => on && <i key={k} class="gv" style={{ '--k': k }} />)}
      {g.depth > 0 && !g.last && <i class="gv" style={{ '--k': g.depth - 1 }} />}
      {g.depth > 0 && <i class={`ge ${tone(g.diff)}`} style={{ '--k': g.depth - 1 }} />}
      {g.kids && g.open && <i class="gd" style={{ '--k': g.depth }} />}
      {can ? (
        <button type="button" class={cls} style={{ '--k': g.depth }} aria-label={g.open ? 'Fold its children' : 'Unfold its children'} aria-expanded={g.open} onClick={(e) => (e.stopPropagation(), onFold!(g.id))}>
          {dot}
        </button>
      ) : (
        <span class={cls} style={{ '--k': g.depth }}>
          {dot}
        </span>
      )}
    </span>
  )
}

/** What sits at the end of a node's line: its chips, a note button, its check. */
function Side({ g, d, p }: { g: Group; d: Decor; p: TreeProps }) {
  const open = d.section || d.flags
  return (
    <span class="gside">
      {open ? (
        <button
          type="button"
          class={`chip ${d.section?.changed ? 'sec changed' : d.section ? 'sec' : 'flag'} ${d.open ? 'on' : ''}`}
          title={d.open ? 'Close what hangs under it' : `Open ${d.section ? 'its section' : ''}${d.section && d.flags ? ' and ' : ''}${d.flags ? 'its flags' : ''} (o)`}
          aria-expanded={!!d.open}
          onClick={(e) => (e.stopPropagation(), p.onOpen?.(g.id))}
        >
          {d.section ? '§' : null}
          {d.flags ? (
            <>
              <Flag size={11} /> {d.flags}
            </>
          ) : null}
        </button>
      ) : null}
      {d.codes ? (
        <span class="chip link" title="Code changes it explains">
          {d.codes}
        </span>
      ) : null}
      {d.hidden ? <span class="chip">+{d.hidden}</span> : null}
      {p.onComment && (
        <button type="button" class={`cm ${d.notes ? 'has' : ''}`} title="Leave a note for your agent (c)" aria-label="Leave a note for your agent" onClick={(e) => (e.stopPropagation(), p.onComment!(g.id))}>
          <Message size={13} />
          {d.notes ? <span>{d.notes}</span> : null}
        </button>
      )}
      {d.state && p.onCheck ? <CheckButton state={d.state} onClick={() => p.onCheck!(g.id)} label="its changes" /> : null}
    </span>
  )
}

/** A round check: empty, half (some of it reviewed) or full. */
export function CheckButton({ state, onClick, label, size = 18 }: { state: State; onClick: () => void; label: string; size?: number }) {
  return (
    <button
      type="button"
      class={`ck ${state}`}
      style={{ width: `${size}px`, height: `${size}px` }}
      aria-pressed={state === 'done' ? true : state === 'part' ? 'mixed' : false}
      aria-label={state === 'done' ? `Reviewed: mark ${label} not reviewed` : `Mark ${label} reviewed`}
      title={state === 'done' ? 'Reviewed (x to undo)' : state === 'part' ? 'Partly reviewed: mark the rest (x)' : 'Mark reviewed (x)'}
      onClick={(e) => (e.stopPropagation(), onClick())}
    >
      <Check size={Math.round(size * 0.62)} />
    </button>
  )
}
