export type Span = { kind: 'text'; text: string }

/** A line's text as typed spans. */
export const spans = (text: string): Span[] => (text ? [{ kind: 'text', text }] : [])

/** The exact text the spans came from. */
export const textOf = (list: Span[]): string => list.map((s) => s.text).join('')
