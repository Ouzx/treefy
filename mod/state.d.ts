/** What a reader did to one tree block: kept by its Client on terminal and desktop, in `$.state` elsewhere. */
export type View = {
  /** Open to this depth: lines deeper than it start closed (99 opens all). */
  depth: number
  /** Lines opened or closed by hand since, by id. */
  flip: string[]
  /** The selected line's id. */
  sel?: string
}

declare module 'claude-code' {
  interface PluginState {
    treefy: { views: StateFamily<View> }
  }
}
