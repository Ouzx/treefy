/** What a reader did to one tree block: kept by its Client on terminal and desktop, in `$.state` elsewhere. */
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

/** What the review pane shows: read by /treefy-review, and by the variant picker. */
export type PaneData = {
  /** The repo's top folder. */
  root?: string;
  /** What there is to review here, and every flow: a `Catalog` of the core (packages/core/src/review.ts), as JSON. */
  catalog?: unknown;
  /** The change shown: a `Review` of the core, as JSON. */
  review?: unknown;
  /** What is being read, while it is. */
  loading?: string;
  /** Why the last read failed. */
  error?: string;
};

/** Where the review pane stands: the flow shown, each column's first row, what is open and selected. */
export type PaneView = {
  /** The flow shown: a doc of the review, by path. */
  doc?: string;
  /** The first row each column shows: the root tree, the flow's tree diff, the code. */
  nav: number;
  tree: number;
  code: number;
  /** The column the scroll keys move: the one scrolled or clicked last. */
  col: "nav" | "tree" | "code";
  /** Nodes whose section is open, by id. */
  open: string[];
  /** Root-tree lines whose attached tree was opened or closed by hand. */
  flip: string[];
  /** What was clicked last: a node of the flow, or a hunk of a file (-1 for a file with none). */
  sel?: { node: string } | { file: string; hunk: number };
};

declare module "claude-code" {
  interface PluginState {
    treefy: {
      views: StateFamily<View>;
      review: Shaped<PaneData>;
      pane: Shaped<PaneView>;
    };
  }
}
