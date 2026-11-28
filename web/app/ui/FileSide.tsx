import { useLayoutEffect, useRef } from 'preact/hooks'
import type { Definition } from '../../../src'
import { plural } from '../lib/util'
import { Kind } from './Crumbs'
import type { Naming } from './Files'

/**
 * A file's outline, as VS Code's Outline view lists it: its symbols by their nesting, each with the nodes that name it and a dot
 * where the change touches it; the symbol the view is in lit, and kept in sight as the file scrolls.
 */
export function Outline({ outline, names, touched, inView, onSymbol, onNode }: { outline: Definition[]; names: Naming[]; touched: ReadonlySet<number>; inView?: Definition; onSymbol: (s: Definition) => void; onNode: (n: Naming) => void }) {
  const box = useRef<HTMLDivElement>(null)
  useLayoutEffect(() => box.current?.querySelector('.ol-r.on')?.scrollIntoView({ block: 'nearest' }), [inView])
  if (!outline.length) return <p class="ol-none faint">No symbols here: the outline lists what opens on a keyword, a class's members, and a Markdown file's headings.</p>
  return (
    <div class="ol" ref={box} role="tree" aria-label="The file's symbols">
      {outline.map((s) => {
        const by = names.filter((n) => n.symbol === s.path)
        let hit = false
        for (let i = s.line; i <= s.end && !hit; i++) hit = touched.has(i)
        return (
          <div key={`${s.path}:${s.line}`} class={`ol-r ${s === inView ? 'on' : ''}`} style={{ '--d': s.depth }} role="treeitem" aria-level={s.depth + 1} aria-current={s === inView || undefined}>
            <button type="button" class="ol-b" title={`${s.path}, lines ${s.line}–${s.end}`} onClick={() => onSymbol(s)}>
              <Kind kind={s.kind} />
              <span class="ol-n">{s.name}</span>
              {hit && <span class="ol-dot" title="The change touches it" />}
              <span class="ol-l num">{s.line}</span>
            </button>
            {by.length > 0 && (
              <div class="ol-nodes">
                {by.slice(0, 3).map((n) => (
                  <button type="button" key={`${n.doc}#${n.id}`} class="chip link" title={`${n.title} › ${n.node}`} onClick={() => onNode(n)}>
                    {n.node}
                  </button>
                ))}
                {by.length > 3 && <span class="faint">{plural(by.length - 3, 'more node')}</span>}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}
