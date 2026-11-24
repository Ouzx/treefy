/** Where a code reference points: a file, at a line or a symbol. */
export type Target = { path: string; line?: number; symbol?: string }

/**
 * A piece of a line. Leaves hold their exact source text (code without its backticks);
 * groups hold the spans inside them, so textOf always gives the line back.
 */
export type Span =
  | { kind: 'text' | 'quote' | 'marker' | 'ref' | 'arrow' | 'alt' | 'step' | 'leader'; text: string }
  | ({ kind: 'code'; text: string } & Partial<Target>)
  | ({ kind: 'coderef'; text: string } & Target)
  | { kind: 'label' | 'outcome' | 'aside' | 'xref'; spans: Span[] }

const REF = String.raw`[\w./~-]*\.[A-Za-z]\w*(?::\d+(?:-\d+)?|#[A-Za-z_$][\w$]*(?:\.[A-Za-z_$][\w$]*)*)`
const MARK = new RegExp(
  String.raw`(?<code>\`[^\`]+\`)|(?<quote>"[^"]+")|(?<arrow>\s*[→←]\s*)|(?<leader>\s+\.{3,}\s+)|(?<alt>\s│\s)` +
    String.raw`|(?<marker>[①-⑳])|(?<coderef>(?<![\w./:-])${REF})|(?<ref>#\d+\b|\b\d{4,}\b)|(?<paren>[()])`,
  'g',
)
const WHOLE_REF = new RegExp(`^${REF}$`)

const target = (ref: string): Target => {
  const [, path, line, symbol] = /^([^:#]+)(?::(\d+)|#(.+))/.exec(ref)!
  return line ? { path: path!, line: +line } : { path: path!, symbol: symbol! }
}

/** Merges neighbouring text spans. */
const join = (list: Span[]) =>
  list.reduce<Span[]>((acc, s) => {
    const prev = acc.at(-1)
    if (s.kind === 'text' && prev?.kind === 'text') acc[acc.length - 1] = { kind: 'text', text: prev.text + s.text }
    else acc.push(s)
    return acc
  }, [])

/** Dots that are not the line's leader are just text. */
const merge = (list: Span[]) => join(list.map((s) => (s.kind === 'leader' ? { kind: 'text', text: s.text } : s)))

/** The marks of a stretch of text, with asides grouped. */
function tokens(text: string): Span[] {
  const frames = [{ free: false, list: [] as Span[] }]
  const push = (...s: Span[]) => frames.at(-1)!.list.push(...s)
  let at = 0
  for (const m of text.matchAll(MARK)) {
    if (m.index > at) push({ kind: 'text', text: text.slice(at, m.index) })
    at = m.index + m[0].length
    const [kind, value] = Object.entries(m.groups!).find(([, v]) => v !== undefined) as [string, string]
    if (value === '(') {
      frames.push({ free: !/[\p{L}\p{N}_\]]/u.test(text[m.index - 1] ?? ''), list: [{ kind: 'text', text: '(' }] })
    } else if (value === ')' && frames.length > 1) {
      const { free, list } = frames.pop()!
      list.push({ kind: 'text', text: ')' })
      if (free) push({ kind: 'aside', spans: merge(list) })
      else push(...list)
    } else if (kind === 'code') {
      const code = value.slice(1, -1)
      push({ kind: 'code', text: code, ...(WHOLE_REF.test(code) ? target(code) : {}) })
    } else if (kind === 'coderef') push({ kind: 'coderef', text: value, ...target(value) })
    else push({ kind: kind === 'paren' ? 'text' : kind, text: value } as Span)
  }
  if (at < text.length) push({ kind: 'text', text: text.slice(at) })
  while (frames.length > 1) {
    const { list } = frames.pop()!
    push(...list)
  }
  return frames[0]!.list
}

/**
 * A line's text as typed spans: [step] [label leader] condition (→ outcome)* [xref].
 * Steps and leaders count on node lines only.
 */
export function spans(text: string, node = false): Span[] {
  const head: Span[] = []
  const step = node ? /^(\d+\.)(\s+)/.exec(text) : null
  if (step) {
    head.push({ kind: 'step', text: step[1]! }, { kind: 'text', text: step[2]! })
    text = text.slice(step[0].length)
  }
  const list = tokens(text)
  const x = list.findIndex((s) => s.kind === 'arrow' && s.text.includes('←'))
  const tail: Span[] = x < 0 ? [] : [{ kind: 'xref', spans: merge(list.splice(x)) }]
  const l = node ? list.findIndex((s) => s.kind === 'leader') : -1
  if (l > 0) head.push({ kind: 'label', spans: merge(list.splice(0, l)) }, list.shift()!)

  const body: Span[] = []
  let seg: Span[] = []
  let outcome = false
  const flush = () => {
    if (seg.length) body.push(...(outcome ? [{ kind: 'outcome', spans: merge(seg) } as Span] : merge(seg)))
    seg = []
  }
  for (const s of list) {
    if (s.kind === 'arrow') {
      flush()
      body.push(s)
      outcome = true
    } else seg.push(s)
  }
  flush()
  return join([...head, ...body, ...tail])
}

/** The exact text the spans came from. */
export const textOf = (list: Span[]): string =>
  list.map((s) => ('spans' in s ? textOf(s.spans) : s.kind === 'code' ? `\`${s.text}\`` : s.text)).join('')
