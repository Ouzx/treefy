import { resolveLink } from "@treefy/core";
import type { Catalog, Review } from "@treefy/core";

import { links as linksOf, model, touched } from "../../shared/tree";

/** A node's part in a change, as its dot shows it. */
type Tone = "add" | "del" | undefined;

/** What a review does to the docs: which changed, and in those it reads, each node's part in it. */
export function lighting(r?: Review) {
  return {
    docs: new Map(
      (r?.docs ?? []).map((d) => {
        const m = model(d.tree);
        return [
          d.path,
          m.order.map((id): Tone => {
            const n = m.byId.get(id)!;
            return n.diff === "-" ? "del" : touched(n) ? "add" : undefined;
          }),
        ] as const;
      })
    ),
    changed: new Set(
      (r?.docs ?? []).flatMap((d) => (d.status === "unchanged" ? [] : [d.path]))
    ),
  };
}

/**
 * The sky the docs' atlas draws: each doc a star as big as its tree, a dot for each of its nodes; the docs each attaches; and the
 * links between docs beyond those, once a pair.
 */
export function sky(cat: Catalog, lit: ReturnType<typeof lighting>) {
  const docs = cat.flows.map((f) => f.path);
  const attach = new Map(
    cat.flows.map((f) => [f.path, [...new Set(f.attach.map((a) => a.doc))]])
  );
  const stars = new Map<string, { r: number; dots: Tone[] }>();
  const pairs = new Set(
    [...attach].flatMap(([p, list]) => list.map((d) => `${p}>${d}`))
  );
  const cross: { from: string; to: string }[] = [];
  for (const f of cat.flows) {
    const m = model(f.tree);
    const dots = lit.docs.get(f.path) ?? m.order.map((): Tone => undefined);
    stars.set(f.path, {
      dots: dots.slice(0, 96),
      r:
        f.path === cat.root
          ? 30
          : 15 + Math.min(13, Math.sqrt(dots.length) * 2.1),
    });
    for (const l of [...m.byId.values()].flatMap(linksOf)) {
      const to = resolveLink(docs, l.doc, f.path);
      if (
        to &&
        to !== f.path &&
        !pairs.has(`${f.path}>${to}`) &&
        !pairs.has(`${to}>${f.path}`)
      ) {
        pairs.add(`${f.path}>${to}`);
        cross.push({ from: f.path, to });
      }
    }
  }
  return { attach, cross, stars };
}
