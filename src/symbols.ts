/** Words that may lead a definition before its keyword or name. */
const MOD = String.raw`(?:(?:export|default|async|static|public|private|protected|internal|pub(?:\([^)]*\))?|override|abstract|readonly|declare|final|open|inline|unsafe|extern|virtual|const|partial|sealed)\s+)*`
/** Keywords that open a definition, across languages. */
const KEYWORD = String.raw`(?:function\*?|def|fn|fun|func|class|interface|type|enum|struct|trait|impl|module|namespace|const|let|var|val|sub|proc|object|record)`

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
const indent = (line: string) => line.length - line.trimStart().length

/** The line from `from` to `to` that defines `name`, outermost first: after a keyword, else after its type, else as a member, field or assignment at the start of a line, else as a heading. */
function find(lines: string[], name: string, from: number, to: number): number | undefined {
  const n = escape(name)
  const keyword = new RegExp(String.raw`^\s*${MOD}${KEYWORD}\s+(?:\([^)]*\)\s*)?\*?${n}(?![\w$])`)
  // After its type, in C-like languages: `public int send(`; a line that starts with a statement word is a call, and so is
  // JavaScript's `void open(n)`: a bare `void` defines its name only with typed parameters or a block on its line
  const typed = new RegExp(
    String.raw`^\s*(?!void\s+${n}\s*\((?!\s*[\w$.<>[\]]+\s+[\w$]+)(?!.*\{\s*$))${MOD}(?!(?:return|new|else|throw|await|yield|case|delete|typeof|if|elif|while|for|switch|catch|not|assert|raise|del|print|echo)\b)(?:[\w$<](?:[\w$<>[\],.?*&]|::)*\s+)+[*&]*\s*${n}\s*\(`,
  )
  const member = new RegExp(String.raw`^\s*${MOD}(?:get\s+|set\s+|\*\s*)?${n}\??\s*[(<=:]`)
  const call = /^\s*[\w$.]+\s*\(.*\)\s*;?\s*$/
  const heading = new RegExp(String.raw`^#{1,6}\s+${n}\s*#*\s*$`)
  // The outermost match: a local of the same name inside an earlier block doesn't hide a definition
  const at = (test: (l: string) => boolean) => {
    let best: number | undefined
    for (let i = from; i < to; i++) if (test(lines[i]!) && (best === undefined || indent(lines[i]!) < indent(lines[best]!))) best = i
    return best
  }
  return at((l) => keyword.test(l)) ?? at((l) => typed.test(l)) ?? at((l) => member.test(l) && !call.test(l)) ?? at((l) => heading.test(l))
}

/** The last line of the block a definition opens: lines indented deeper, and at its own indent closers or a lone `{`. */
function end(lines: string[], at: number): number {
  let last = at
  for (let j = at + 1; j < lines.length; j++) {
    const l = lines[j]!
    if (!l.trim()) continue
    if (indent(l) > indent(lines[at]!) || (indent(l) === indent(lines[at]!) && /^\s*([)\]}]|\{\s*$)/.test(l))) last = j
    else break
  }
  return last
}

/**
 * Where a symbol is defined in a file, as [first, last] line numbers from 1: `send`, or `Job.run` for `run` inside `Job`.
 * A heuristic across languages: a definition opens on its keyword or its name, and its block runs while lines are indented deeper.
 */
export function symbolLines(text: string, symbol: string): [number, number] | undefined {
  const lines = text.split('\n')
  let [from, to] = [0, lines.length]
  let at: number | undefined
  for (const part of symbol.split('.')) {
    at = find(lines, part, from, to) ?? (from > 0 ? find(lines, part, 0, lines.length) : undefined)
    if (at === undefined) return undefined
    ;[from, to] = [at + 1, end(lines, at) + 1]
  }
  return [at! + 1, end(lines, at!) + 1]
}
