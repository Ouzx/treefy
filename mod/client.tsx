import type { ClientModule } from 'claude-code'
import type { View } from './state'
import { START, view } from './view'

/** A tree block's view on the terminal and the desktop app, its state kept here between redraws. */
const Tree: ClientModule<{ src: string; k: string }, View> = ({ src, k }, surface) =>
  view(surface.elements, src, surface.state ?? START, (fn) => surface.setState(fn(surface.state ?? START)), k)

export default Tree
