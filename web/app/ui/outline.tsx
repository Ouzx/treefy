import { reach, type Catalog } from '../../../src'

/** A tree doc as the outline shows it: its depth under the root, the rails before it, and whether it leads to a change. */
export interface OutlineRow {
  path: string
  title: string
  rails: string
  depth: number
  /** The doc the root tree can't reach. */
  loose: boolean
}

/** Every tree doc as an outline: the root, what each attaches under it (once, the first place it is reached), then the docs it can't reach. */
export function outline(cat: Catalog): OutlineRow[] {
  const flows = new Map(cat.flows.map((f) => [f.path, f]))
  const out: OutlineRow[] = []
  const seen = new Set<string>()
  const walk = (path: string, prefix: string, rails: string, depth: number) => {
    const f = flows.get(path)
    if (!f || seen.has(path)) return
    seen.add(path)
    out.push({ path, title: f.title, rails, depth, loose: false })
    const kids = [...new Set(f.attach.map((a) => a.doc))].filter((d) => flows.has(d) && !seen.has(d))
    kids.forEach((d, i) => {
      const last = i === kids.length - 1
      walk(d, prefix + (last ? '    ' : '│   '), prefix + (last ? '└── ' : '├── '), depth + 1)
    })
  }
  if (cat.root) walk(cat.root, '', '', 0)
  const reached = reach(cat.root, new Map(cat.flows.map((f) => [f.path, f.attach.map((a) => a.doc)])))
  for (const f of [...cat.flows].sort((a, b) => a.path.localeCompare(b.path)))
    if (!seen.has(f.path)) {
      seen.add(f.path)
      out.push({ path: f.path, title: f.title, rails: '', depth: 0, loose: !!cat.root && !reached.has(f.path) })
    }
  return out
}

/** The outline as rows to press: `lit` docs lead to a change (±), `current` is open. */
export function Outline({ rows, current, lit, onOpen }: { rows: OutlineRow[]; current?: string; lit?: ReadonlySet<string>; onOpen: (path: string) => void }) {
  return (
    <div class="navtree" role="tree">
      {rows.map((r) => (
        <div
          key={r.path}
          role="treeitem"
          tabIndex={0}
          aria-current={r.path === current}
          class={`nrow ${r.path === current ? 'cur' : ''}`}
          title={r.path}
          onClick={() => onOpen(r.path)}
          onKeyDown={(e) => e.key === 'Enter' && onOpen(r.path)}
        >
          <span class="rails">{r.rails}</span>
          <span class="lbl" style={r.loose ? { color: 'var(--red)' } : undefined}>
            {r.title}
          </span>
          {lit?.has(r.path) && <span class="lit">±</span>}
        </div>
      ))}
    </div>
  )
}
