import { useEffect, useRef, useState } from 'preact/hooks'
import { createHighlighterCoreSync, type HighlighterCore, type ThemedToken } from 'shiki/core'
import { createJavaScriptRegexEngine } from 'shiki/engine/javascript'
import csharp from 'shiki/dist/langs/csharp.mjs'
import css from 'shiki/dist/langs/css.mjs'
import go from 'shiki/dist/langs/go.mjs'
import html from 'shiki/dist/langs/html.mjs'
import javascript from 'shiki/dist/langs/javascript.mjs'
import json from 'shiki/dist/langs/json.mjs'
import markdown from 'shiki/dist/langs/markdown.mjs'
import python from 'shiki/dist/langs/python.mjs'
import rust from 'shiki/dist/langs/rust.mjs'
import shellscript from 'shiki/dist/langs/shellscript.mjs'
import toml from 'shiki/dist/langs/toml.mjs'
import tsx from 'shiki/dist/langs/tsx.mjs'
import typescript from 'shiki/dist/langs/typescript.mjs'
import xml from 'shiki/dist/langs/xml.mjs'
import yaml from 'shiki/dist/langs/yaml.mjs'
import dark from 'shiki/dist/themes/github-dark-default.mjs'
import light from 'shiki/dist/themes/github-light-default.mjs'
import type { Range } from './words'

// JavaScript's grammar reads JSX too, and HTML's brings it along
const EXT: Record<string, string> = {
  ts: 'typescript', mts: 'typescript', cts: 'typescript', tsx: 'tsx', js: 'javascript', mjs: 'javascript', cjs: 'javascript', jsx: 'javascript',
  json: 'json', md: 'markdown', sh: 'shellscript', bash: 'shellscript', zsh: 'shellscript', css: 'css', html: 'html', xml: 'xml', svg: 'xml',
  yml: 'yaml', yaml: 'yaml', toml: 'toml', rs: 'rust', py: 'python', go: 'go', cs: 'csharp',
}

export const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** The language a path's extension names, if one is loaded. */
export const langOf = (path: string) => EXT[/\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase() ?? '']

/** A token: its text, and its style: a color for both themes, which the page's color-scheme picks. */
export type Tok = { text: string; style?: string }

let shiki: HighlighterCore | undefined
const cache = new Map<string, Tok[][]>()
const keyOf = (path: string, code: string) => `${langOf(path) ?? ''}\u0000${code}`
const plain = (code: string): Tok[][] => code.split('\n').map((text) => [{ text }])
// A token's inline style, its colors as CSS light-dark() and without Shiki's own custom properties
const styleOf = (t: ThemedToken) =>
  Object.entries(t.htmlStyle ?? {})
    .filter(([k]) => !k.startsWith('--'))
    .map(([k, v]) => `${k}:${v}`)
    .join(';') || undefined

/**
 * Code's lines as tokens, highlighted as one block by the language its path names, as VS Code's grammars and GitHub's themes read it,
 * so a comment or a string over several lines stays one; plain text where no language fits, or the code is too long to be quick.
 */
export function tokens(path: string, code: string): Tok[][] {
  const lang = langOf(path)
  if (!lang || code.length > 300_000) return plain(code)
  const key = keyOf(path, code)
  let out = cache.get(key)
  if (!out) {
    shiki ??= createHighlighterCoreSync({
      themes: [light, dark],
      langs: [csharp, css, go, html, javascript, json, markdown, python, rust, shellscript, toml, tsx, typescript, xml, yaml],
      engine: createJavaScriptRegexEngine(),
    })
    try {
      out = shiki
        .codeToTokens(code, { lang, themes: { light: 'github-light-default', dark: 'github-dark-default' }, defaultColor: 'light-dark()' })
        .tokens.map((line) => line.map((t) => ({ text: t.content, style: styleOf(t) })))
    } catch {
      out = plain(code)
    }
    if (cache.size >= 500) cache.delete(cache.keys().next().value!)
    cache.set(key, out)
  }
  return out
}

// Blocks wait their turn, one a task, so a long page paints at once and colors in as each is read
const queue: (() => void)[] = []
const pump = () => {
  queue.shift()?.()
  if (queue.length) setTimeout(pump, 0)
}

// What highlighting has cost this task: a block is read while it paints until that passes a few frames, so what a page shows
// first is colored at once; the blocks past that, mostly out of sight, wait their turn in the queue
const BUDGET = 50
let spent = 0
const charge = (from: number) => {
  if (!spent) setTimeout(() => (spent = 0))
  spent += performance.now() - from || 0.01
}
// A long block is read while it paints only as far as a screen or so past where the view opens; the rest follows in the queue
const HEAD = 240

/**
 * A block's tokens: read while it paints when the task can afford it, a long one up to a screen past line `at`; the rest, or all
 * of it once the task can't, plain until its turn in the queue. What it read is kept, whatever the cache forgets.
 */
export function useTokens(path: string, code: string, at = 0): Tok[][] {
  const key = keyOf(path, code)
  const held = useRef<{ key: string; toks: Tok[][]; whole: boolean } | undefined>(undefined)
  const [, ready] = useState(0)
  const lang = langOf(path)
  if (held.current?.key !== key) held.current = undefined
  if (lang && !held.current) {
    const known = cache.get(key)
    if (known) held.current = { key, toks: known, whole: true }
    else if (spent < BUDGET) {
      const from = performance.now()
      const lines = code.split('\n')
      const head = Math.max(HEAD, at + HEAD / 2)
      const whole = lines.length <= head
      held.current = { key, toks: whole ? tokens(path, code) : [...tokens(path, lines.slice(0, head).join('\n')), ...plain(lines.slice(head).join('\n'))], whole }
      charge(from)
    }
  }
  useEffect(() => {
    if (!lang || held.current?.whole) return
    let live = true
    queue.push(() => {
      if (!live) return
      held.current = { key, toks: tokens(path, code), whole: true }
      ready((n) => n + 1)
    })
    if (queue.length === 1) setTimeout(pump, 0)
    return () => {
      live = false
    }
  }, [key])
  return lang ? (held.current?.toks ?? plain(code)) : plain(code)
}

/** Reads a little of each common language once the page is idle, so the first file opened doesn't pay for its grammar's start. */
export function warm() {
  const sample = `import { a, type B } from './b'\nexport interface C<T> { d?: T[]; e: Record<string, number> }\n/** f */\nexport async function g(h: string, i = 1): Promise<void> {\n  const j = \`\${h}-\${i}\` // k\n  if (!/^x+$/i.test(j)) throw new Error('l')\n  for (const [m, n] of Object.entries({ o: 2 })) await p?.(m, n ?? 0)\n}\nconst q = (r: number) => <div class="s">{r > 2 ? 't' : null}</div>\nexport default class U extends V implements W { #x = 0; get y() { return this.#x } }\n`
  for (const path of ['a.ts', 'a.tsx']) tokens(path, sample)
}

/** A line of tokens as HTML, the ranges given marked as changed words. */
export function paint(line: readonly Tok[], marks: readonly Range[] = []): string {
  let at = 0
  let out = ''
  for (const t of line) {
    const end = at + t.text.length
    const cuts = [...new Set([at, end, ...marks.flat().filter((x) => x > at && x < end)])].sort((p, q) => p - q)
    for (let k = 0; k < cuts.length - 1; k++) {
      const [x, y] = [cuts[k]!, cuts[k + 1]!]
      const hit = marks.some(([a, b]) => x >= a && y <= b)
      const text = escape(t.text.slice(x - at, y - at))
      out += t.style || hit ? `<span${t.style ? ` style="${t.style}"` : ''}${hit ? ' class="wd"' : ''}>${text}</span>` : text
    }
    at = end
  }
  return out
}
