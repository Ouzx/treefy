import type { ClientModule } from 'claude-code'
import type { View } from './state'
import { keys, START, view, type Act } from './view'

/** A tree block's view on the terminal and the desktop app: its state kept here between redraws, the keys too. */
const Tree: ClientModule<{ src: string; k: string }, View> = ({ src, k }, surface) => {
  const act: Act = (fn) => surface.setState(fn(surface.state ?? START))
  surface.onKey((key) => act((s) => keys(src, s, key)))
  return view(surface.elements, src, surface.state ?? START, act, k)
}

export default Tree
