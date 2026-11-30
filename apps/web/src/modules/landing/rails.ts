/** A row's rails, as Tidy draws them: whether it is the last of its siblings (└), the columns whose line passes it, and whether
 * the row under it is its child (a line runs down from its dot). */
export interface Rails {
  kids: boolean;
  last: boolean;
  pass: number[];
}

/** Whether a row at `depth` shows after row `i` before one sits higher: a line at that depth runs on past `i`. */
const continues = (depths: number[], i: number, depth: number) => {
  for (const d of depths.slice(i + 1)) {
    if (d <= depth) {
      return d === depth;
    }
  }
  return false;
};

/**
 * The rails of the rows a tree shows, from their depths alone (the root's 0), as the Claude plugin draws them again whenever a fold
 * or a filter hides some (mod/view.tsx#layout): so a line ends at the last row that still shows.
 */
export const railsOf = (depths: number[]): Rails[] =>
  depths.map((depth, i) => ({
    kids: (depths[i + 1] ?? -1) > depth,
    last: depth === 0 || !continues(depths, i, depth),
    pass: Array.from({ length: Math.max(0, depth - 1) }, (_, k) => k).filter(
      (k) => continues(depths, i, k + 1)
    ),
  }));
