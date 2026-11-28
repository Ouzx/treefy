import { textOf } from "../src";
import type { Node, Tree } from "../src";

/** Joins lines, so a tree reads top to bottom in a test. */
export const t = (...lines: string[]) => lines.join("\n");

/** A node as plain data: its text, marks, notes and children; empty parts left out. */
export const shape = (n: Node): object => ({
  text: textOf(n.spans),
  ...(n.diff ? { diff: n.diff } : {}),
  ...(n.gap ? { gap: n.gap.diff ?? true } : {}),
  ...(n.notes.length
    ? { notes: n.notes.map((x) => (x.diff ?? "") + textOf(x.spans)) }
    : {}),
  ...(n.children.length ? { children: n.children.map(shape) } : {}),
});

export const shapes = (tree: Tree) => tree.roots.map(shape);
