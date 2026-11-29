/** What a reader did to one tree block: kept by its Client on the desktop, in `$.state` on the phone. */
export type View = {
  /** Open to this depth: lines deeper than it start closed (99 opens all). */
  depth: number;
  /** Lines opened or closed by hand since, by id. */
  flip: string[];
  /** The selected line's id. */
  sel?: string;
  /** The search: what to find, any case. */
  q: string;
  /** Which match Enter jumped to last, from 0; -1 before the first. */
  hit: number;
  /** Lines the search opened that were closed by hand while it holds. */
  shut: string[];
  /** Keys type into the search (after `/`), where a Client takes keys. */
  typing?: boolean;
  /** Only the lines with this marker show, and the lines above them. */
  marker?: string;
  /** The text view: the source as written, unfolded. */
  text?: boolean;
  /** The text view shows the canonical form instead. */
  tidy?: boolean;
};

declare module "claude-code" {
  interface PluginState {
    treefy: {
      views: StateFamily<View>;
    };
  }
}
