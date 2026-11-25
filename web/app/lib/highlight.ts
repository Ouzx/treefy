import hljs from 'highlight.js/lib/core'
import bash from 'highlight.js/lib/languages/bash'
import csharp from 'highlight.js/lib/languages/csharp'
import css from 'highlight.js/lib/languages/css'
import go from 'highlight.js/lib/languages/go'
import javascript from 'highlight.js/lib/languages/javascript'
import json from 'highlight.js/lib/languages/json'
import markdown from 'highlight.js/lib/languages/markdown'
import python from 'highlight.js/lib/languages/python'
import rust from 'highlight.js/lib/languages/rust'
import typescript from 'highlight.js/lib/languages/typescript'
import xml from 'highlight.js/lib/languages/xml'
import yaml from 'highlight.js/lib/languages/yaml'

for (const [name, lang] of Object.entries({ bash, csharp, css, go, javascript, json, markdown, python, rust, typescript, xml, yaml })) hljs.registerLanguage(name, lang)

const EXT: Record<string, string> = {
  ts: 'typescript', tsx: 'typescript', mts: 'typescript', cts: 'typescript',
  js: 'javascript', jsx: 'javascript', mjs: 'javascript', cjs: 'javascript',
  json: 'json', md: 'markdown', sh: 'bash', bash: 'bash', zsh: 'bash', css: 'css',
  html: 'xml', xml: 'xml', svg: 'xml', yml: 'yaml', yaml: 'yaml', rs: 'rust', py: 'python', go: 'go', cs: 'csharp',
}

export const escape = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!)

/** The highlight.js language a path's extension names, if one is loaded. */
export const langOf = (path: string) => EXT[/\.([a-z0-9]+)$/i.exec(path)?.[1]?.toLowerCase() ?? '']

const cache = new Map<string, string>()
/** One line of a file as highlighted HTML; plain escaped text where no language fits. */
export function hl(path: string, text: string): string {
  const lang = langOf(path)
  const key = `${lang}\u0000${text}`
  let out = cache.get(key)
  if (out === undefined) {
    out = escape(text)
    if (lang)
      try {
        out = hljs.highlight(text, { language: lang, ignoreIllegals: true }).value
      } catch {}
    if (cache.size > 20000) cache.clear()
    cache.set(key, out)
  }
  return out
}
