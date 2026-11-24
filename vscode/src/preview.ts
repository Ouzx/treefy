import { count, parse, textOf, type Node, type Span } from '../../src'

/** Marker badges take the editor theme's chart colors, in turn. */
const COLORS = ['blue', 'purple', 'green', 'orange', 'red', 'yellow']

/** A node of the tree as the view walks it. */
type Item = { node: Node; id: number; depth: number; parent?: Item; kids: Item[] }

/** An element with its class and, when given, its text: tree text only ever lands in textContent. */
function h<K extends keyof HTMLElementTagNameMap>(tag: K, cls: string, text?: string) {
  const el = document.createElement(tag)
  el.className = cls
  if (text !== undefined) el.textContent = text
  return el
}

/** Where a code reference opens: the workspace root unless written relative, at its line. */
const href = (s: { path: string; line?: number }) => (/^[./]/.test(s.path) ? '' : '/') + s.path + (s.line ? `#L${s.line}` : '')

/** How wide a node's leader label is, so siblings' dots line up. */
const wide = (n: Node) => {
  const label = n.spans.find((s) => s.kind === 'label')
  return label ? [...textOf([label])].length : 0
}

/** Every line has a row but a bare root, the one over branches written with no root line. */
const hasRow = (it: Item) => it.depth > 0 || it.node.spans.length > 0

/** Draws a tree block in place of its code block, from the source the markdown-it plugin left on it. */
export function mount(block: HTMLElement) {
  const src = block.dataset.treefy!
  block.removeAttribute('data-treefy')
  const { legend, roots } = parse(src)
  const items: Item[] = []
  const add = (node: Node, depth: number, parent?: Item): Item => {
    const it: Item = { node, id: items.length, depth, parent, kids: [] }
    items.push(it)
    it.kids = node.children.map((c) => add(c, depth + 1, it))
    return it
  }
  const tops = roots.map((r) => add(r, 0))

  const closed = new Set<Item>()
  let selected: Item | undefined
  const openTo = (level: number) => {
    closed.clear()
    for (const it of items) if (it.kids.length && it.depth >= level) closed.add(it)
  }

  const marks = (parent: Element, list: Span[]) => {
    for (const s of list) {
      if ('spans' in s) marks(parent.appendChild(h('span', `tf-${s.kind}`)), s.spans)
      else if (s.kind === 'text') parent.append(s.text)
      else if (s.kind === 'marker') {
        const n = s.text.charCodeAt(0) - 0x245f
        const badge = parent.appendChild(h('span', 'tf-marker', String(n)))
        badge.title = legend[s.text] ?? ''
        badge.style.setProperty('--tf-marker', `var(--vscode-charts-${COLORS[(n - 1) % COLORS.length]})`)
      } else if ('path' in s && s.path) {
        const link = parent.appendChild(h('a', 'tf-link'))
        link.setAttribute('href', href(s as { path: string; line?: number }))
        link.append(h(s.kind === 'code' ? 'code' : 'span', `tf-${s.kind}`, s.text))
      } else parent.append(h(s.kind === 'code' ? 'code' : 'span', `tf-${s.kind}`, s.text))
    }
  }

  const build = (it: Item, width = 0): HTMLElement => {
    const { node, depth } = it
    const open = !closed.has(it)
    const el = h('div', `tf-node tf-d${Math.min(depth, 3)}${node.gap ? ' tf-gap' : ''}`)
    if (!hasRow(it)) el.classList.add('tf-bare')
    else {
      const row = el.appendChild(h('div', 'tf-row'))
      row.dataset.id = String(it.id)
      row.setAttribute('role', 'treeitem')
      row.setAttribute('aria-level', String(depth + 1))
      if (it.kids.length) row.setAttribute('aria-expanded', String(open))
      if (it === selected) row.classList.add('tf-sel')
      row.append(h('span', it.kids.length ? 'tf-caret tf-fold' : 'tf-caret'))
      const [first, ...rest] = node.spans
      if (first?.kind === 'step') row.append(h('span', 'tf-step', first.text.slice(0, -1)))
      marks(row.appendChild(h('span', 'tf-txt')), first?.kind === 'step' ? rest : node.spans)
      row.querySelector<HTMLElement>('.tf-label')?.style.setProperty('min-width', `${width}ch`)
      if (!open) row.append(h('span', 'tf-count', String(count(node))))
    }
    if (node.notes.length) {
      const notes = el.appendChild(h('div', 'tf-notes'))
      for (const note of node.notes) marks(notes.appendChild(h('div', 'tf-note')), note.spans)
    }
    if (it.kids.length && open) {
      const kids = el.appendChild(h('div', 'tf-kids'))
      kids.setAttribute('role', 'group')
      const w = Math.max(...node.children.map(wide))
      for (const c of it.kids) kids.append(build(c, w))
    }
    return el
  }

  const view = h('div', 'tf')
  const bar = view.appendChild(h('div', 'tf-bar'))
  const levels = bar.appendChild(h('span', 'tf-levels', 'Open to'))
  for (const [label, level] of [['1', 1], ['2', 2], ['3', 3], ['All', Infinity]] as const) {
    levels.appendChild(h('button', '', label)).onclick = () => {
      openTo(level)
      draw()
    }
  }
  const path = view.appendChild(h('nav', 'tf-path'))
  path.setAttribute('aria-label', 'Path')
  const tree = view.appendChild(h('div', 'tf-tree'))
  tree.setAttribute('role', 'tree')
  tree.tabIndex = 0
  const draw = () => {
    tree.replaceChildren(...tops.map((it) => build(it)))
    const parts: Item[] = []
    for (let p = selected; p; p = p.parent) if (hasRow(p)) parts.unshift(p)
    path.replaceChildren(
      ...parts.map((p) => {
        const part = h('button', '', textOf(p.node.spans))
        part.dataset.id = String(p.id)
        part.title = part.textContent!
        return part
      }),
    )
  }
  const toggle = (it: Item) => it.kids.length && (closed.has(it) ? closed.delete(it) : closed.add(it))
  /** The lines on screen, top to bottom. */
  const visible = () => {
    const out: Item[] = []
    const walk = (it: Item) => {
      if (hasRow(it)) out.push(it)
      if (!closed.has(it)) it.kids.forEach(walk)
    }
    tops.forEach(walk)
    return out
  }
  const select = (it: Item) => {
    selected = it
    draw()
    tree.querySelector('.tf-sel')?.scrollIntoView({ block: 'nearest' })
    tree.focus()
  }

  tree.onclick = (e) => {
    const row = (e.target as Element).closest<HTMLElement>('.tf-row')
    if (!row || (e.target as Element).closest('a') || String(getSelection())) return
    const it = items[+row.dataset.id!]!
    toggle(it)
    select(it)
  }
  path.onclick = (e) => {
    const part = (e.target as Element).closest<HTMLElement>('button')
    if (part) select(items[+part.dataset.id!]!)
  }
  tree.onkeydown = (e) => {
    const it = selected
    const lines = visible()
    const at = it ? lines.indexOf(it) : -1
    const go = (i: number) => lines[Math.max(0, Math.min(lines.length - 1, i))]
    let next = it
    if (e.key === 'ArrowDown') next = go(at + 1)
    else if (e.key === 'ArrowUp') next = go(at - 1)
    else if (e.key === 'Home') next = go(0)
    else if (e.key === 'End') next = go(lines.length - 1)
    else if (!it) return
    else if (e.key === 'ArrowRight' && closed.has(it)) closed.delete(it)
    else if (e.key === 'ArrowRight' && it.kids.length) next = it.kids[0]
    else if (e.key === 'ArrowLeft' && it.kids.length && !closed.has(it)) closed.add(it)
    else if (e.key === 'ArrowLeft' && it.parent && hasRow(it.parent)) next = it.parent
    else return
    e.preventDefault()
    if (next) select(next)
  }
  // a double click toggles twice: keep it from also sending VS Code to the editor
  view.ondblclick = (e) => e.stopPropagation()

  openTo(2)
  draw()
  block.replaceChildren(view)
}

/** VS Code's preview adds its content after load, then morphs it on each edit and says so. */
const all = () => document.querySelectorAll<HTMLElement>('[data-treefy]').forEach((block) => mount(block))
window.addEventListener('load', all)
window.addEventListener('vscode.markdown.updateContent', all)
all()
