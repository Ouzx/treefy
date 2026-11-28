import type { Review } from '../../../src'
import { paint, useTokens } from '../lib/highlight'
import { pin, type Ctx } from '../lib/lines'
import { moves, type Move } from '../lib/moves'
import { plural, splitPath } from '../lib/util'
import { noteRefs, patch, sessionOpen } from '../store'

const moved = new WeakMap<Review, ReturnType<typeof moves>>()
/** The blocks a review moved, found once a review. */
export function movesIn(r: Review) {
  let m = moved.get(r)
  if (!m) moved.set(r, (m = moves(r.files)))
  return m
}

/** Above a block a change moved: where it came from or went, its lines there, a press away. */
export function MovedFrom({ m }: { m: Move }) {
  return (
    <div class={`mvl ${m.dir === '+' ? 'in' : 'out'}`}>
      <span class="mva">{m.dir === '+' ? '↳' : '↱'}</span>
      {m.dir === '+' ? 'moved from' : 'moved to'}
      <button type="button" class="linkish mono" title={`Show it: ${m.file}`} onClick={() => patch({ mode: 'split', file: m.file, hunk: m.hunk })}>
        {splitPath(m.file).name} {m.first === m.last ? m.first : `${m.first}–${m.last}`}
      </button>
      {m.dir === '+' && <span class="faint">only what changed on the way is marked</span>}
    </div>
  )
}

/** A row that shows more of what the change left alone above or below a hunk, twenty lines a press; gone once there's none left. */
export function MoreLines({ dir, left, onMore }: { dir: 'up' | 'down'; left?: number; onMore: () => void }) {
  if (left === 0) return null
  return (
    <button type="button" class={`cmore ${dir}`} onClick={onMore} title={`Show the file's lines ${dir === 'up' ? 'above' : 'below'} this change`}>
      <span class="cma">{dir === 'up' ? '↑' : '↓'}</span>
      {left === undefined || left > 20 ? '20 more lines' : plural(left, 'more line')}
      {left !== undefined && left > 20 && <span class="faint">of {left}</span>}
    </button>
  )
}

/** Lines the change left alone, shown around a hunk: numbered on both sides, highlighted as one block, each line pickable as the hunk's are. */
export function CtxRows({ path, rows, pick }: { path: string; rows: Ctx[]; pick: (e: PointerEvent) => void }) {
  const toks = useTokens(path, rows.map((r) => r.text).join('\n'))
  return (
    <>
      {rows.map((r, k) => (
        <div key={r.new} class="cl xtra" data-line={r.new} data-pos={r.new}>
          <span class="ln" onPointerDown={pick}>
            {r.old}
          </span>
          <span class="ln" onPointerDown={pick}>
            {r.new}
          </span>
          <span class="mk" />
          <span class="src" dangerouslySetInnerHTML={{ __html: paint(toks[k] ?? [{ text: r.text }]) }} />
        </div>
      ))}
    </>
  )
}

/**
 * A press on a line number picks lines for the review session: dragging over more takes them all, lit as it goes, and letting go
 * puts them in as one place, which glows a moment; shift takes the lines from the place picked last in that file. A row names its
 * line in data-pos, else data-line. Only classes change as it moves, so nothing renders again until it ends.
 */
export function dragLines(e: PointerEvent, file: string) {
  const rowAt = (el: Element | null) => el?.closest<HTMLElement>('[data-pos], [data-line]') ?? undefined
  const lineOf = (row: HTMLElement) => Number(row.dataset.pos ?? row.dataset.line)
  const knob = e.currentTarget as HTMLElement
  const first = rowAt(knob)
  const box = first?.parentElement?.closest<HTMLElement>('.lines, .vbody')
  if (!first || !box || e.button !== 0) return
  e.preventDefault()
  const a = lineOf(first)
  let b = a
  const lit = new Set<HTMLElement>()
  const light = (lo: number, hi: number, cls = 'lpick') => {
    for (const r of lit) if (!(lineOf(r) >= lo && lineOf(r) <= hi)) (r.classList.remove(cls), lit.delete(r))
    for (let n = lo; n <= hi; n++) for (const r of box.querySelectorAll<HTMLElement>(`[data-pos="${n}"], [data-line="${n}"]`)) if (!lit.has(r)) (r.classList.add(cls), lit.add(r))
  }
  const move = (m: PointerEvent) => {
    const r = rowAt(document.elementFromPoint(m.clientX, m.clientY))
    if (r && box.contains(r) && lineOf(r) !== b) (b = lineOf(r), light(Math.min(a, b), Math.max(a, b)))
  }
  const up = () => {
    knob.removeEventListener('pointermove', move)
    document.documentElement.classList.remove('picking')
    for (const r of lit) r.classList.remove('lpick')
    lit.clear()
    noteRefs.value = pin(noteRefs.value, file, a, b, e.shiftKey)
    sessionOpen.value = true
    // What went in glows a moment, the lines a shift stretched to included
    const [lo, hi] = noteRefs.value[noteRefs.value.length - 1]?.lines ?? [a, b]
    light(lo, hi, 'lpinned')
    const glowing = [...lit]
    setTimeout(() => glowing.forEach((r) => r.classList.remove('lpinned')), 700)
  }
  knob.setPointerCapture(e.pointerId)
  knob.addEventListener('lostpointercapture', up, { once: true })
  if (e.shiftKey) return
  light(a, a)
  document.documentElement.classList.add('picking')
  knob.addEventListener('pointermove', move)
}
