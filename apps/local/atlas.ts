import { resolveLink } from "@treefy/core";
import type { Catalog, Review } from "@treefy/core";

import { docView } from "./app/lib/derive";
import { units } from "./app/lib/marks";
import { headOf } from "./app/lib/prs";
import { links as linksOf, model, places, touched } from "./app/lib/tree";

/** A node's part in a change, as the docs atlas rings a doc's star with it. */
export type Tone = "add" | "del" | "flag";

/**
 * What the atlases read off the tree docs with the core's parser, as the web app reads it in the page (apps/local/app/ui/Atlas.tsx#layout,
 * #lighting, Prs.tsx#PrSide), for an app that draws them without the core: each doc's count of nodes, the docs its nodes link to and the
 * code they name; what an entry's review does to each doc it touches; and that review's every change to mark, and the head it read.
 */
export interface AtlasFacts {
  /** The catalog's docs, then any only the review has: its nodes, the docs its nodes' wikilinks open (in order, each as often as named), the files they name. */
  docs: { path: string; nodes: number; links: string[]; files: string[] }[];
  /** Each doc the review touches: how, and each of its nodes' part, in order. */
  lit: { path: string; status: string; tones: (Tone | null)[] }[];
  /** Every change of the review to mark: all of them marked, it's reviewed here. */
  units: string[];
  /** The head the review read in its own repo, which marks here are for. */
  head: string | null;
}

/** Each catalog's own facts, made once: a project kept is the same object until it's read again; a doc's links as written. */
const made = new WeakMap<
  Catalog,
  Map<string, { nodes: number; named: string[]; files: string[] }>
>();

export function atlasFacts(cat: Catalog, r?: Review): AtlasFacts {
  const lit = (r?.docs ?? []).map((d) => {
    const m = model(d.tree);
    const flagged = new Set(
      r!.flags.flatMap((f) =>
        "doc" in f && f.doc === d.path && "node" in f ? [f.node] : []
      )
    );
    return {
      path: d.path,
      status: d.status,
      tones: m.order.map((id): Tone | null => {
        const n = m.byId.get(id)!;
        return flagged.has(id)
          ? "flag"
          : n.diff === "+"
            ? "add"
            : n.diff === "-"
              ? "del"
              : touched(n)
                ? "add"
                : null;
      }),
    };
  });
  let own = made.get(cat);
  if (!own) {
    own = new Map(
      cat.flows.map((f) => {
        const m = model(f.tree);
        const files: string[] = [];
        const named: string[] = [];
        for (const n of m.byId.values()) {
          for (const pl of places(n)) {
            if (!files.includes(pl.path)) {
              files.push(pl.path);
            }
          }
          if (f.tree) {
            named.push(...linksOf(n).map((l) => l.doc));
          }
        }
        return [f.path, { nodes: f.tree ? m.order.length : 0, named, files }];
      })
    );
    made.set(cat, own);
  }
  // A doc only the review has resolves links too, as the page's atlas lists it among the docs
  const paths = [
    ...cat.flows.map((f) => f.path),
    ...lit
      .map((d) => d.path)
      .filter((p) => !cat.flows.some((f) => f.path === p)),
  ];
  const docs = paths.map((path) => {
    const mine = own.get(path) ?? { nodes: 0, named: [], files: [] };
    return {
      path,
      nodes: mine.nodes,
      links: mine.named.flatMap((l) => resolveLink(paths, l, path) ?? []),
      files: mine.files,
    };
  });
  return {
    docs,
    lit,
    units: r
      ? units(
          r,
          r.docs.map((d) => docView(r, d))
        ).all
      : [],
    head: headOf(r) ?? null,
  };
}
