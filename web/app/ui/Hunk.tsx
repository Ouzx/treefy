import { pin } from '../lib/lines'
import { noteRefs, sessionOpen } from '../store'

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
