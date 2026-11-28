import { effect } from '@preact/signals'
import { render } from 'preact'
import { warm } from './lib/highlight'
import { api, snapshot } from './source'
import { store as kept } from './lib/util'
import { fromHash, isFilling, listen, names, open, route, src, toHash } from './store'
import type { Snapshot } from './types'
import { Shell } from './ui/Shell'
import './styles.css'

declare global {
  interface Window {
    TREEFY_SNAPSHOT?: Snapshot
  }
}

const data = window.TREEFY_SNAPSHOT
src.value = data ? snapshot(data) : api()

// The local app keeps its place in the address, each move a step of the browser's history; a snapshot page (an artifact) keeps it in memory
if (!data) {
  const start = fromHash(location.hash)
  if (start) route.value = start
  let first = true
  effect(() => {
    const h = toHash(route.value)
    if (h !== location.hash) history[first || isFilling() ? 'replaceState' : 'pushState'](null, '', h)
    first = false
  })
  const back = () => {
    const r = fromHash(location.hash)
    if (r && toHash(r) !== toHash(route.value)) route.value = r
  }
  addEventListener('popstate', back)
  addEventListener('hashchange', back)
}

void (async () => {
  try {
    names.value = await src.value.projects()
  } catch (e) {
    names.value = []
    document.getElementById('app')!.textContent = `treefy couldn't reach its server: ${e instanceof Error ? e.message : String(e)}`
    return
  }
  render(<Shell />, document.getElementById('app')!)
  // ?perf: each move's time against 100 ms, in a corner
  if (new URLSearchParams(location.search).has('perf')) void import('./ui/Perf').then((perf) => perf.start())
  // The project open before this load, while the server still serves it; else the one it started with
  const last = kept.get<string>('treefy:project', '')
  const first = names.value.includes(last) ? last : names.value[0]
  if (first) await open(first)
  listen()
  // The grammars start once the page is idle, not when the first file opens
  setTimeout(warm, 1200)
})()
