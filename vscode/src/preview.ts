import { parse, textOf, type Node, type Span } from '../../src'

/** Marker badges take the editor theme's chart colors, in turn. */
const COLORS = ['blue', 'purple', 'green', 'orange', 'red', 'yellow']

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

/** Draws a tree block in place of its code block, from the source the markdown-it plugin left on it. */
export function mount(block: HTMLElement) {
  const src = block.dataset.treefy!
  block.removeAttribute('data-treefy')
  const { legend, roots } = parse(src)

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

  const build = (node: Node, depth: number, width = 0): HTMLElement => {
    const el = h('div', `tf-node tf-d${Math.min(depth, 3)}${node.gap ? ' tf-gap' : ''}`)
    if (!depth && !node.spans.length) el.classList.add('tf-bare')
    else {
      const row = el.appendChild(h('div', 'tf-row'))
      row.setAttribute('role', 'treeitem')
      row.setAttribute('aria-level', String(depth + 1))
      row.append(h('span', 'tf-caret'))
      const [first, ...rest] = node.spans
      if (first?.kind === 'step') row.append(h('span', 'tf-step', first.text.slice(0, -1)))
      marks(row.appendChild(h('span', 'tf-txt')), first?.kind === 'step' ? rest : node.spans)
      row.querySelector<HTMLElement>('.tf-label')?.style.setProperty('min-width', `${width}ch`)
    }
    if (node.notes.length) {
      const notes = el.appendChild(h('div', 'tf-notes'))
      for (const note of node.notes) marks(notes.appendChild(h('div', 'tf-note')), note.spans)
    }
    if (node.children.length) {
      const kids = el.appendChild(h('div', 'tf-kids'))
      kids.setAttribute('role', 'group')
      const w = Math.max(...node.children.map(wide))
      for (const c of node.children) kids.append(build(c, depth + 1, w))
    }
    return el
  }

  const tree = h('div', 'tf-tree')
  tree.setAttribute('role', 'tree')
  tree.append(...roots.map((r) => build(r, 0)))
  const view = h('div', 'tf')
  view.append(tree)
  block.replaceChildren(view)
}

/** VS Code's preview adds its content after load, then morphs it on each edit and says so. */
const all = () => document.querySelectorAll<HTMLElement>('[data-treefy]').forEach((block) => mount(block))
window.addEventListener('load', all)
window.addEventListener('vscode.markdown.updateContent', all)
all()
