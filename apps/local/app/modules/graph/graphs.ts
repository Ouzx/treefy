import { hues } from "../../shared/graph";
import type { GEdge, GNode } from "../../shared/graph";
import type { OutlineRow } from "../../shared/outline";
import type { Pr, PrGraph, PrLink } from "../../types";

/**
 * The tree docs as a graph: each hangs from its parent in the root tree, cross-links between them; lanes and islands by the area of
 * the root tree each is in, the root's child it hangs under. `lit` holds the docs on the way to a change, and their lines light up.
 */
export function docsGraph(
  rows: OutlineRow[],
  changed: ReadonlySet<string>,
  lit: ReadonlySet<string>,
  cross: { from: string; to: string }[]
) {
  const up: string[] = [];
  const titles = new Map(rows.map((r) => [r.path, r.title]));
  const nodes: GNode[] = rows.map((r) => {
    up[r.depth] = r.path;
    up.length = r.depth + 1;
    const area = titles.get(up[Math.min(1, r.depth)]!) ?? r.title;
    return {
      id: r.path,
      label: r.title,
      sub: r.path,
      state:
        r.depth === 0 && !r.loose
          ? "root"
          : r.loose
            ? "loose"
            : changed.has(r.path)
              ? "chg"
              : lit.has(r.path)
                ? "lit"
                : "plain",
      ...(r.depth > 0 && { parent: up[r.depth - 1] }),
      lane: area,
      group: area,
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
 * The PRs as a graph: each on the one it's stacked on, else on the branch it merges into, the PRs it names, the links you drew. Lanes:
 * a stack's own, else its base's; islands: the flow most of its files are in, so PRs on one flow sit together. Each its line's color,
 * and its checks, a conflict and a parent that moved on, for its marker.
 */
export function prsGraph(
  g: PrGraph,
  links: PrLink[],
  flowOf: (file: string) => string | undefined
) {
  const byId = new Map(g.prs.map((p) => [p.id, p]));
  const top = (id: string): string => {
    const up = byId.get(id)?.parent;
    return up && byId.has(up) ? top(up) : id;
  };
  // On the PR it's stacked on while that one shows, else on the branch it merges into
  const on = (p: Pr) => (p.parent && byId.has(p.parent) ? p.parent : undefined);
  const nodes: GNode[] = g.prs.map((p) => {
    const stacked = !!on(p) || g.prs.some((q) => on(q) === p.id);
    const tally = new Map<string, number>();
    for (const f of p.files) {
      const flow = flowOf(f);
      if (flow) {
        tally.set(flow, (tally.get(flow) ?? 0) + 1);
      }
    }
    const main = [...tally].sort((a, b) => b[1] - a[1])[0]?.[0];
    return {
      id: p.id,
      // A branch with no PR yet by its name, said so, its newest commit beneath; drawn dimmer (.g-node.local)
      label: p.number
        ? `#${p.number} ${p.title}`
        : p.state === "local"
          ? p.head
          : p.title,
      sub:
        p.state === "local"
          ? `no PR yet · ${p.title}`
          : [p.author, p.head].filter(Boolean).join(" · "),
      state: p.state,
      ...(on(p) ? { parent: on(p) } : { base: p.base }),
      time: Date.parse(p.created) || 0,
      lane: stacked
        ? `stack on ${byId.get(top(p.id))!.head}`
        : `into ${p.base}`,
      group: main ?? "No flow",
      marks: {
        ...(p.checks && { checks: p.checks.state }),
        ...((p.merge === "conflicts" || !!p.conflicts?.length) && {
          clash: true,
        }),
        ...(p.restack && { restack: true }),
      },
    };
  });
  const hue = hues(nodes);
  for (const n of nodes) {
    n.hue = hue.get(n.id);
  }
  const edges: GEdge[] = [
    ...g.prs.flatMap((p): GEdge[] =>
      on(p) ? [{ from: p.parent!, to: p.id, kind: "stack" }] : []
    ),
    ...g.prs.flatMap((p) =>
      p.mentions
        .filter((m) => byId.has(m))
        .map((m): GEdge => ({ from: p.id, to: m, kind: "mention" }))
    ),
    ...links
      .filter((l) => byId.has(l.from) && byId.has(l.to))
      .map((l): GEdge => ({ from: l.from, to: l.to, kind: "link" })),
  ];
  return { nodes, edges };
}
