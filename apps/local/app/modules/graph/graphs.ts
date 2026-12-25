import { hues } from "../../shared/graph";
import type { GEdge, GNode } from "../../shared/graph";
import type { OutlineRow } from "../../shared/outline";
import type { Pr, PrGraph } from "../../types";

/**
 * The tree docs as a graph: each hangs from its parent in the root tree, cross-links between them. `lit` holds the docs on the way to a
 * change, and their lines light up.
 */
export function docsGraph(
  rows: OutlineRow[],
  changed: ReadonlySet<string>,
  lit: ReadonlySet<string>,
  cross: { from: string; to: string }[]
) {
  const up: string[] = [];
  const nodes: GNode[] = rows.map((r) => {
    up[r.depth] = r.path;
    up.length = r.depth + 1;
    return {
      id: r.path,
      label: r.title,
      state:
        r.depth === 0 && !r.loose
          ? "root"
          : changed.has(r.path)
            ? "chg"
            : lit.has(r.path)
              ? "lit"
              : "plain",
      ...(r.depth > 0 && { parent: up[r.depth - 1] }),
    };
  });
  const edges: GEdge[] = [
    ...nodes.flatMap((n): GEdge[] =>
      n.parent
        ? [
            {
              from: n.parent,
              to: n.id,
              kind: "tree",
              ...(lit.has(n.parent) && lit.has(n.id) && { lit: true }),
            },
          ]
        : []
    ),
    ...cross.map((c): GEdge => ({ ...c, kind: "cross" })),
  ];
  return { nodes, edges };
}

/**
 * The PRs as a graph: each on the one it's stacked on, else on the branch it merges into; each its line's color, and its checks, a
 * conflict and a parent that moved on, for its marker.
 */
export function prsGraph(g: PrGraph) {
  const byId = new Map(g.prs.map((p) => [p.id, p]));
  // On the PR it's stacked on while that one shows, else on the branch it merges into
  const on = (p: Pr) => (p.parent && byId.has(p.parent) ? p.parent : undefined);
  const nodes = g.prs.map((p): GNode => ({
    id: p.id,
    // A branch with no PR yet by its name, said so; drawn dimmer (.g-node.local)
    label: p.number
      ? `#${p.number} ${p.title}`
      : p.state === "local"
        ? p.head
        : p.title,
    ...(p.state === "local" && { sub: "no PR yet" }),
    state: p.state,
    ...(on(p) ? { parent: on(p) } : { base: p.base }),
    time: Date.parse(p.created) || 0,
    marks: {
      // Passing ones ask for nothing
      ...(p.checks && p.checks.state !== "pass" && { checks: p.checks.state }),
      ...((p.merge === "conflicts" || !!p.conflicts?.length) && {
        clash: true,
      }),
      ...(p.restack && { restack: true }),
    },
  }));
  const hue = hues(nodes);
  for (const n of nodes) {
    n.hue = hue.get(n.id);
  }
  const edges = g.prs.flatMap((p): GEdge[] =>
    on(p) ? [{ from: p.parent!, to: p.id, kind: "stack" }] : []
  );
  return { nodes, edges };
}
