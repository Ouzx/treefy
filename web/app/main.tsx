import { effect } from '@preact/signals'
import { render } from 'preact'
import { api, snapshot } from './source'
import { fromHash, names, open, route, src, toHash } from './store'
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

// The local app keeps its place in the address; a snapshot page (an artifact) keeps it in memory
if (!data) {
  const start = fromHash(location.hash)
  if (start) route.value = start
  effect(() => {
    const h = toHash(route.value)
    if (h !== location.hash) history.replaceState(null, '', h)
  })
  addEventListener('hashchange', () => {
    const r = fromHash(location.hash)
    if (r) route.value = r
  })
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
  if (names.value[0]) await open(names.value[0])
})()
