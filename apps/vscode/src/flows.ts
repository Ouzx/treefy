import {
  catalog,
  crumbs,
  docsNaming,
  label,
  nodes,
  parse,
  symbolLines,
} from "@treefy/core";
import type { Catalog, Io } from "@treefy/core";

/** A node of a tree doc that names a file, as the editor draws it over that file's code. */
export interface Named {
  doc: string;
  title: string;
  /** The node's id in its doc's tree, and its label. */
  id: string;
  label: string;
  /** The reference that names the file, as the doc writes it. */
  ref: string;
  /** The lines it names, from 0: its symbol's, else the lines it gives, else the file's top. */
  lines: [number, number];
  /** The node's line in its doc, from 0. */
  at: number;
  /** Where it hangs: the root tree's title, each node down to its doc, the doc's title, then the nodes down to it. */
  path: string[];
}

/**
 * The nodes that name a file of the repo at `top` (`rel`, from its top), each with the lines of `text` it names and its path from the
 * root tree; the catalog, when given, saves reading the flows again.
 */
export async function namedIn(
  io: Io,
  top: string,
  rel: string,
  text: string,
  cat?: Catalog
): Promise<Named[]> {
  const found = await docsNaming(io, top, [rel]);
  if (!found.length) {
    return [];
  }
  const { flows, root } = cat ?? (await catalog(io, top));
  const docs = new Map(flows.map((f) => [f.path, f]));
  const out: Named[] = [];
  for (const d of found) {
    const source = ((await io.read(`${top}/${d.path}`)) ?? "").split("\n");
    const tree = new Map(nodes(parse(docs.get(d.path)?.tree ?? "")));
    for (const n of d.nodes) {
      // The nodes above it in its doc, its root aside: the doc's title stands for that
      const parts = n.id.split(".");
      const above = parts
        .slice(2)
        .map((_, i) => tree.get(parts.slice(0, i + 2).join(".")));
      const path = [
        ...crumbs(docs, root, d.path),
        ...[...above, ...(n.id === "0" ? [] : [tree.get(n.id)])].flatMap((x) =>
          x ? [label(x)] : []
        ),
      ];
      // Its line in the doc: the root's opens the tree, a node's holds its label after its branch
      const at = Math.max(
        0,
        source.findIndex((l) =>
          n.id === "0"
            ? l.startsWith(n.label)
            : /[├└]── /.test(l) &&
              (l.includes(`── ${n.label}`) || l.includes(` ${n.label} `))
        )
      );
      for (const ref of n.refs) {
        const { a, b, symbol } =
          /^.*?(?::(?<a>\d+)(?:-(?<b>\d+))?|#(?<symbol>.+))?$/.exec(ref)
            ?.groups ?? {};
        const found = symbol ? symbolLines(text, symbol) : undefined;
        const lines: [number, number] = found
          ? [found[0] - 1, found[1] - 1]
          : a
            ? [Number(a) - 1, Number(b ?? a) - 1]
            : [0, 0];
        out.push({
          doc: d.path,
          title: d.title,
          id: n.id,
          label: n.label,
          ref,
          lines,
          at,
          path,
        });
      }
    }
  }
  return out;
}
