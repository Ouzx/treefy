import type { Node, Tree } from "./parse";
import { textOf } from "./spans";
import type { Span } from "./spans";

/** One canonical line, keyed by what it says and how deep it sits, not by its rails or leader dots; and the node it is the line of, or a note of. */
export type Row = { key: string; text: string; node?: Node; of?: Node };

const width = (s: string) => [...s].length;

/** How far a node's text runs before its leader dots. */
const reach = (n: Node) => {
  const i = n.spans.findIndex((s) => s.kind === "leader");
  return i === -1 ? 0 : width(textOf(n.spans.slice(0, i)));
};

/** The line's text, its leader dots padded so the description starts `pad` + 5 columns in. */
const line = (list: Span[], pad: number) =>
  list
    .map((s, i) =>
      s.kind === "leader"
        ? ` ${".".repeat(Math.max(3, pad - width(textOf(list.slice(0, i))) + 3))} `
        : textOf([s])
    )
    .join("");

/** The canonical lines of a plain tree, top to bottom. */
export function rows(tree: Tree): Row[] {
  const out: Row[] = [];
  const legend = Object.entries(tree.legend)
    .map(([m, name]) => `${m} ${name}`.trim())
    .join(" · ");
  if (legend) {
    out.push({ key: `L ${legend}`, text: `Legend: ${legend}` });
  }
  const notes = (n: Node, depth: number, rail: string) => {
    for (const note of n.notes) {
      out.push({
        key: `n${depth} ${textOf(note.spans)}`,
        text: `${rail}     ${textOf(note.spans)}`,
        of: n,
      });
    }
  };
  const walk = (kids: Node[], prefix: string, depth: number) => {
    const pad = kids.reduce((most, n) => Math.max(most, reach(n)), 0);
    kids.forEach((n, i) => {
      const last = i === kids.length - 1;
      if (n.gap) {
        out.push({ key: `G${depth}`, text: `${prefix}│` });
      }
      out.push({
        key: `N${depth} ${line(n.spans, 0)}`,
        text: `${prefix}${last ? "└── " : "├── "}${line(n.spans, pad)}`.trimEnd(),
        node: n,
      });
      notes(n, depth, prefix + (last ? " " : "│"));
      walk(n.children, prefix + (last ? "    " : "│   "), depth + 1);
    });
  };
  tree.roots.forEach((root, i) => {
    if (i) {
      out.push({ key: "B", text: "" });
    }
    if (root.spans.length) {
      const text = line(root.spans, 0);
      out.push({ key: `N0 ${text}`, text, node: root });
    }
    notes(root, 0, root.children.length ? "│" : " ");
    walk(root.children, "", 1);
  });
  return out;
}

/** Rewrites a plain tree in the canonical form. */
export const tidy = (tree: Tree) =>
  rows(tree)
    .map((r) => `${r.text}\n`)
    .join("");
