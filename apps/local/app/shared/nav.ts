import type { Route } from "../store";

/**
 * Whether a move goes somewhere, a step back retraces: another view, change, flow or doc, PR, tab or Wizard step, and in Files another
 * file or a symbol's definition. A small move replaces the step on screen: a node or change picked, a line, a side, the commits shown,
 * a search typed.
 */
export function pushes(from: Route, to: Route) {
  const moved = (k: keyof Route) => from[k] !== to[k];
  return (
    (["view", "entry", "doc", "pr", "mode", "step", "id"] as const).some(
      moved
    ) ||
    (to.view === "files" && (moved("file") || moved("symbol")))
  );
}

/** A pane's scroll. */
export interface Spot {
  top: number;
  left: number;
}
export type Spots = Record<string, Spot>;
type Pane = { scrollTop: number; scrollLeft: number };

/**
 * The panes whose scroll a step of history keeps, each the first that matches: the page, Diff's, Files' file, a doc, the Wizard's. Not
 * Review's: its page is drawn as it's read, so its place is a node's, which it keeps itself (modules/review/Panes.tsx).
 */
export const PANES = [
  "html",
  ".diffpanes > .chgpane",
  ".split2 > .side .body",
  ".vbody",
  ".docpanel",
  ".wside",
  ".wmain",
];

/** Each pane there, by its selector, and where it is scrolled. */
export function spotsOf(
  find: (selector: string) => Pane | null | undefined,
  panes = PANES
): Spots {
  const out: Spots = {};
  for (const s of panes) {
    const p = find(s);
    if (p) {
      out[s] = { top: p.scrollTop, left: p.scrollLeft };
    }
  }
  return out;
}

let moves = 0;
/** Counts your scrolls, presses and typing, for what moves a page by itself to end at one. */
export function watchMoves() {
  for (const type of ["wheel", "touchstart", "pointerdown", "keydown"]) {
    addEventListener(type, () => moves++, { capture: true, passive: true });
  }
}
/** Says, once asked, whether you did one since this. */
export const yourMove = () => {
  const at = moves;
  return () => moves !== at;
};

/**
 * Puts each pane back where it was as the page draws it: every frame sets the panes found that aren't there yet, so content drawn
 * late (a review read, a lazy list's lines, a file) gets there in steps. A pane is done once it has held its place for `hold` frames,
 * as lines drawn above it can move it; all of it ends after `tries` frames, or as soon as `stop` says you moved yourself.
 */
export async function restore(
  spots: Spots,
  find: (selector: string) => Pane | null | undefined,
  frame: () => Promise<unknown>,
  opts: {
    tries?: number;
    hold?: number;
    stop?: () => boolean;
    /** Told a pane before it's put back, for a move of its own under way to end. */
    take?: (pane: Pane) => void;
  } = {}
) {
  const { tries = 90, hold = 12, stop = () => false, take } = opts;
  const left = new Map(
    Object.entries(spots).map(([s, at]) => [s, { at, held: 0 }])
  );
  for (let i = 0; i < tries && left.size; i++) {
    await frame();
    if (stop()) {
      return;
    }
    for (const [s, p] of left) {
      const pane = find(s);
      if (!pane) {
        continue;
      }
      if (Math.abs(pane.scrollTop - p.at.top) <= 1) {
        if (++p.held >= hold) {
          left.delete(s);
        }
      } else {
        take?.(pane);
        pane.scrollTop = p.at.top;
        pane.scrollLeft = p.at.left;
        p.held = 0;
      }
    }
  }
}

/** A history kept in memory, as a snapshot page keeps one: its steps, the one on screen, each with an id its scroll is kept under; `to` goes to a new one, dropping what was ahead. */
export class Steps<T> {
  private list: { at: T; id: number }[];
  private pos = 0;
  private next = 0;
  constructor(first: T) {
    this.list = [{ at: first, id: this.next++ }];
  }
  id() {
    return this.list[this.pos]!.id;
  }
  to(at: T) {
    this.list.splice(this.pos + 1, Infinity, { at, id: this.next++ });
    this.pos++;
  }
  replace(at: T) {
    this.list[this.pos]!.at = at;
  }
  back() {
    return this.pos > 0 ? this.list[--this.pos]!.at : undefined;
  }
  forward() {
    return this.pos < this.list.length - 1
      ? this.list[++this.pos]!.at
      : undefined;
  }
}

/**
 * Back and forward, as Alt and the arrows and the mouse's side buttons go: the browser's history, or a snapshot page's in memory.
 * Each says whether it took the step; one it didn't is left to the browser, as at a snapshot's first step.
 */
export const travel = {
  back: (): boolean => (history.back(), true),
  forward: (): boolean => (history.forward(), true),
};
