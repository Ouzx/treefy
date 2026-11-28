import type { ComponentChildren } from 'preact'
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks'
import { fileTree, type Dir } from '../lib/files'
import { ChevronRight, FileIcon, FoldAll, UpDown } from './icons'

interface Row {
  dir: boolean
  path: string
  name: string
  depth: number
  open?: boolean
}

/** The rows a tree shows: each folder, then what it holds while it is open; then the files. */
function rowsOf(d: Dir, closed: ReadonlySet<string>, all: boolean, depth = 0): Row[] {
  return [
    ...d.dirs.flatMap((x) => {
      const open = all || !closed.has(x.path)
      return [{ dir: true, path: x.path, name: x.name, depth, open }, ...(open ? rowsOf(x, closed, all, depth + 1) : [])]
    }),
    ...d.files.map((f) => ({ dir: false, path: f, name: f.slice(f.lastIndexOf('/') + 1), depth })),
  ]
}

const ext = (name: string) => /\.([a-z0-9]+)$/i.exec(name)?.[1]?.toLowerCase() ?? ''

/**
 * Files as VS Code's explorer lists them: folders that fold, a chain of lone folders as one, folders first, a guide down each level,
 * a file's type in its icon's color, and the arrow keys walking it as they do there.
 */
export function FileTree({
  paths,
  current,
  onPick,
  side,
  rowClass,
  all,
}: {
  paths: readonly string[]
  current?: string
  onPick: (path: string) => void
  /** What a file's row shows at its end. */
  side?: (path: string) => ComponentChildren
  rowClass?: (path: string) => string
  /** Every folder open, as while filtering. */
  all?: boolean
}) {
  const tree = useMemo(() => fileTree(paths), [paths])
  const dirs = useMemo(() => {
    const out: string[] = []
    const walk = (d: Dir) => d.dirs.forEach((x) => (out.push(x.path), walk(x)))
    walk(tree)
    return out
  }, [tree])
  const [closed, setClosed] = useState<ReadonlySet<string>>(new Set())
  // The file shown stays in sight: the folders it is in open
  useEffect(() => {
    if (current) setClosed((c) => ([...c].some((d) => current.startsWith(`${d}/`)) ? new Set([...c].filter((d) => !current.startsWith(`${d}/`))) : c))
  }, [current])
  const rows = rowsOf(tree, closed, !!all)
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => {
    if (current) box.current?.querySelector(`[data-path="${CSS.escape(current)}"]`)?.scrollIntoView({ block: 'nearest' })
  }, [current, tree])
  const flip = (path: string) =>
    setClosed((c) => {
      const n = new Set(c)
      if (!n.delete(path)) n.add(path)
      return n
    })
  // Up and down walk the rows; right opens a folder, then goes into it; left closes it, then goes up to the folder above
  const keys = (e: KeyboardEvent) => {
    const list = [...(e.currentTarget as HTMLElement).querySelectorAll<HTMLElement>('[data-path]')]
    const i = list.indexOf(document.activeElement as HTMLElement)
    const row = rows[i]
    if (i < 0 || !row) return
    const to = (k: number) => list[Math.max(0, Math.min(list.length - 1, k))]?.focus()
    if (e.key === 'ArrowDown') to(i + 1)
    else if (e.key === 'ArrowUp') to(i - 1)
    else if (e.key === 'Home') to(0)
    else if (e.key === 'End') to(list.length - 1)
    else if (e.key === 'ArrowRight' && row.dir) row.open ? to(i + 1) : flip(row.path)
    else if (e.key === 'ArrowLeft') {
      if (row.dir && row.open && !all) flip(row.path)
      else {
        const up = rows.findLastIndex((r, k) => k < i && r.dir && r.depth === row.depth - 1)
        if (up >= 0) to(up)
      }
    } else return
    e.preventDefault()
  }
  return (
    <div class="xtree" role="tree" ref={box} onKeyDown={keys}>
      {dirs.length > 0 && !all && (
        <div class="xbar">
          <button type="button" class="iconbtn" title="Fold every folder" aria-label="Fold every folder" onClick={() => setClosed(new Set(dirs))}>
            <FoldAll size={14} />
          </button>
          <button type="button" class="iconbtn" title="Unfold every folder" aria-label="Unfold every folder" onClick={() => setClosed(new Set())}>
            <UpDown size={14} />
          </button>
        </div>
      )}
      {rows.map((r) =>
        r.dir ? (
          <button type="button" key={`d:${r.path}`} data-path={r.path} class="xr dir" style={{ '--d': r.depth }} role="treeitem" aria-level={r.depth + 1} aria-expanded={r.open} title={r.path} onClick={() => !all && flip(r.path)}>
            <ChevronRight size={14} class={`xchev ${r.open ? 'open' : ''}`} />
            <span class="xn">{r.name}</span>
          </button>
        ) : (
          <button
            type="button"
            key={r.path}
            data-path={r.path}
            data-at={JSON.stringify({ file: r.path })}
            class={`xr file ${r.path === current ? 'on' : ''} ${rowClass?.(r.path) ?? ''}`}
            style={{ '--d': r.depth }}
            role="treeitem"
            aria-level={r.depth + 1}
            aria-selected={r.path === current}
            title={r.path}
            onClick={() => onPick(r.path)}
          >
            <span class="xi" data-ext={ext(r.name)}>
              <FileIcon size={14} />
            </span>
            <span class="xn">{r.name}</span>
            {side && <span class="xs">{side(r.path)}</span>}
          </button>
        ),
      )}
    </div>
  )
}
