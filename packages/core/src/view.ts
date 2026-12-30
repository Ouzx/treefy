import type { Node, Tree } from "./parse";
import type { Span } from "./spans";

/** What every viewer computes the same way: counts, markers, search and changes. */

const own = (n: Node) => [n.spans, ...n.notes.map((x) => x.spans)];
const plain = (list: Span[]): string =>
  list.map((s) => ("spans" in s ? plain(s.spans) : s.text)).join("");
const found = (list: Span[]): string[] =>
  list.flatMap((s) =>
    "spans" in s ? found(s.spans) : s.kind === "marker" ? [s.text] : []
  );

/** How many lines a closed line holds: every node under it. */
export const count = (n: Node): number =>
  n.children.reduce((sum, c) => sum + 1 + count(c), 0);

/** The markers on a node's line and its notes, each once. */
export const markers = (n: Node) => [...new Set(own(n).flatMap(found))];

/** A text as a pattern that matches it literally. */
export const escapeRegExp = (s: string) =>
  s.replaceAll(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Where a search query matches a text, in any case, as [start, end) in the text as written:
 * lower-casing can change a text's length (İ), so positions found in a lower-cased copy would drift.
 */
export const hits = (text: string, query: string): [number, number][] =>
  query
    ? [...text.matchAll(new RegExp(escapeRegExp(query), "giu"))].map((m) => [
        m.index,
        m.index + m[0].length,
      ])
    : [];

/** Whether a search query is on a node's line or one of its notes: code without backticks, any case. */
export const matches = (n: Node, query: string) =>
  !query || own(n).some((list) => hits(plain(list), query).length > 0);

/** In a diff tree: whether a line inside the node, below its own line, was added or removed. */
export const changed = (n: Node): boolean =>
  n.notes.some((x) => x.diff) ||
  n.children.some((c) => !!c.diff || !!c.gap?.diff || changed(c));

/** Every node of a tree, top to bottom, with its id: the root's index, then each child's index, joined by dots. */
export const nodes = (tree: Tree): [string, Node][] => {
  const walk = (n: Node, id: string): [string, Node][] => [
    [id, n],
    ...n.children.flatMap((c, i) => walk(c, `${id}.${i}`)),
  ];
  return tree.roots.flatMap((r, i) => walk(r, `${i}`));
};

/** A legend's name for the must-read marker: `must read` or `must-read`, in any case, maybe after another name for it. */
const MUST = /(?:^|·)\s*must[\s-]?read(?![\p{L}\d])/iu;

/**
 * The ids of a tree's must-read nodes: each whose line or notes carry a marker the legend names must read, and every node under
 * it. In a diff tree, one node before the change and after it (`pairs`, as `docDiff` gives them) is must-read where either is. Their
 * changes are read first, and checked where they're read, never by Check all.
 */
export function mustRead(
  tree: Tree,
  pairs: readonly (readonly [string, string])[] = []
): Set<string> {
  const must = new Set(
    Object.keys(tree.legend).filter((m) => MUST.test(tree.legend[m]!))
  );
  const out = new Set<string>();
  const walk = (n: Node, id: string, on: boolean) => {
    const here = on || out.has(id) || markers(n).some((m) => must.has(m));
    if (here) {
      out.add(id);
    }
    n.children.forEach((c, i) => walk(c, `${id}.${i}`, here));
  };
  for (let more = must.size > 0; more;) {
    tree.roots.forEach((r, i) => walk(r, `${i}`, false));
    const half = pairs.filter(([was, now]) => out.has(was) !== out.has(now));
    more = half.length > 0;
    for (const id of half.flat()) {
      out.add(id);
    }
  }
  return out;
}
