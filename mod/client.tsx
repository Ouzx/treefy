import type { ClientModule } from 'claude-code'
import type { View } from './state'
import { keys, START, view, type Act, type Block } from './view'

/** A tree block's view on the terminal and the desktop app: its state kept here between redraws, and the keys. */
const Tree: ClientModule<Block, View> = (block, surface) => {
  const act: Act = (fn) => surface.setState(fn(surface.state ?? START))
  surface.onKey((key) => act((s) => keys(block.src, s, key)))
  return view(surface.elements, block, surface.state ?? START, act)
}

export default Tree
