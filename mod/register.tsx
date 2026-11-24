import { atom, read, update } from 'claude-code'
import type { Register, RenderElement } from 'claude-code'
import { isTree } from '../src'
import { START, view } from './view'

const VIEWS = { plugin: 'treefy', key: 'views' } as const

/** A reply's markdown in parts: the prose, and each closed ``` fence that holds a tree. */
export function parts(md: string) {
  const out: { text: string; tree?: true }[] = []
  let prose: string[] = []
  let fence: string[] | undefined
  let pad = ''
  let ticks = 0
  const flush = () => {
    const text = prose.join('\n').replace(/^(?:[ \t]*\n)+/, '').trimEnd()
    if (text) out.push({ text })
    prose = []
  }
  for (const line of md.split('\n')) {
    if (!fence) {
      const open = /^(\s*)(`{3,})/.exec(line)
      if (!open) {
        prose.push(line)
        continue
      }
      fence = [line]
      pad = open[1]!
      ticks = open[2]!.length
      continue
    }
    fence.push(line)
    if ((/^\s*(`{3,})\s*$/.exec(line)?.[1]!.length ?? 0) < ticks) continue
    // A fence indented under a list item: its lines read from the fence's own column.
    const block = fence.map((l) => (l.startsWith(pad) ? l.slice(pad.length) : l.trimStart())).join('\n')
    if (isTree(block)) {
      flush()
      out.push({ text: block, tree: true })
    } else prose.push(...fence)
    fence = undefined
  }
  prose.push(...(fence ?? []))
  flush()
  return out
}

export const register: Register = (on) => {
  // Where code references resolve. Only the terminal opens `file:` links; remote surfaces take `https:` alone.
  let cwd: string | undefined
  on('session.start', ($, e, next) => {
    cwd = e.cwd
    return next(e)
  })

  on('ui.render', { component: 'AssistantMessage' }, async ($, e, next) => {
    const list = parts(e.props.text)
    if (!list.some((p) => p.tree)) return next(e)
    const out: RenderElement[] = []
    let n = 0
    for (const [i, p] of list.entries()) {
      const k = `t${n}`
      if (!p.tree) {
        out.push(await next({ ...e, props: { ...e.props, text: p.text, isFirstOfReply: e.props.isFirstOfReply && i === 0 } }))
        continue
      }
      n++
      const block = { src: p.text, k, ...(e.surface === 'terminal' && cwd !== undefined && { cwd }) }
      if (e.surface === 'terminal' || e.surface === 'desktop') {
        const { Client } = $.ui.resolve(e)
        out.push(<Client key={k} module="./client.tsx" props={block} />)
      } else {
        const ref = atom({ ...VIEWS, id: `${e.requestId}/${k}` }, START)
        out.push(view($.ui.resolve(e), block, await read($, ref), (fn) => void update($, ref, fn)))
      }
    }
    const { Box } = $.ui.resolve(e)
    return <Box flexDirection="column">{out}</Box>
  })
}
