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
  /** The review session the app shows, with every note and its reply: read with the review, and again every few seconds. */
  session?: unknown;
  /** Your review of the entry shown, as the app keeps it in review.json: a `Reviewed` of the core (packages/core/src/marks.ts), as JSON; none when it has none. */
  marks?: unknown;
  /** The tour of the review's entry, or null when it has none. */
  tour?: unknown;
  /** The repo's PRs, as treefy web serves them (mod/prs.ts#Prs), or why they weren't read. */
  prs?: unknown;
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
  /** The tab shown: the change (the default), the review session, the tour, the PRs. */
  tab?: "review" | "session" | "tour" | "prs";
  /** A merge or a restack waiting on its confirm: what it does, in words, and what treefy web is sent. */
  confirm?: {
    kind: "merge" | "restack";
    line: string;
    body: Record<string, unknown>;
  };
  /** The tour's step shown, from 0. */
  step?: number;
  /** The first row the Session, the Tour or the PRs tab shows. */
  list?: number;
};

/** The band above the prompt: the repo the session works in, its open notes and flags, and whether its change has its tour. */
export type Band = {
  root?: string;
  notes?: number;
  flags?: number;
  /** Saved or not; none when no tour is asked of the change. */
  tour?: boolean;
};

declare module "claude-code" {
  interface PluginState {
    treefy: {
      views: StateFamily<View>;
      /** The nodes each edit touched, by its tool call's id: a line a doc, its labels after it. */
      touched: StateFamily<string[]>;
      review: Shaped<PaneData>;
      pane: Shaped<PaneView>;
      band: Shaped<Band>;
    };
  }
}
