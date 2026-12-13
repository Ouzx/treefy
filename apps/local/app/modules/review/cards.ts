import type { FileChange, Link, Review } from "@treefy/core";

import { hk } from "../../shared/derive";
import type { DocView } from "../../shared/derive";
import { nodeLinks } from "../../shared/tree";
import { runs } from "../../shared/util";
import { settings } from "../../store";

/** A change as the changes panel lists it: its file, its hunk's index (-1 for a file with none) and its key. */
export interface Item {
  f: FileChange;
  i: number;
  key: string;
}
export type Scope = "node" | "flow" | "file" | "all" | "loose";

/** Whether two changes next to each other in a list read on one card: a file's, unless the settings split files by their changes. */
export const oneCard = (a: Item, b: Item) =>
  !settings.value.split && a.f.path === b.f.path;

/** A list's cards in order, each with whether it's its file's first: the calls on the whole file read there. */
export const cardsOf = (items: readonly Item[]) => {
  const seen = new Set<string>();
  return runs(items, oneCard).map((its) => {
    const lead = !seen.has(its[0]!.f.path);
    seen.add(its[0]!.f.path);
    return { its, lead };
  });
};

/**
 * The changes a scope lists: a node's (the root's, its whole flow's), a flow's in its nodes' order, a file's, the loose ones, or
 * all. `own` keeps a node to its own line's, the root's too, as a step of the Wizard is.
 */
export function changesFor(
  scope: Scope,
  r: Review,
  cur: DocView | undefined,
  node: string | undefined,
  file: string | undefined,
  own = false
): Item[] {
  const byPath = new Map(r.files.map((f) => [f.path, f]));
  const every = (f: FileChange): Item[] =>
    (f.hunks.length ? f.hunks.map((_, i) => i) : [-1]).map((i) => ({
      f,
      i,
      key: hk(f.path, i),
    }));
  const fromLinks = (list: Link[]) => {
    const order = new Map(cur?.m.order.map((id, k) => [id, k]));
    const seen = new Set<string>();
    const out: Item[] = [];
    for (const l of [...list].sort(
      (a, b) => (order.get(a.node) ?? 0) - (order.get(b.node) ?? 0)
    )) {
      const key = hk(l.file, l.hunk);
      const f = byPath.get(l.file);
      if (f && !seen.has(key)) {
        (seen.add(key), out.push({ f, i: l.hunk, key }));
      }
    }
    return out;
  };
  if (scope === "node" && cur && node !== undefined) {
    return fromLinks(
      own
        ? cur.links.filter((l) => l.node === node)
        : nodeLinks(cur.links, cur.m.order, node)
    );
  }
  if (scope === "flow") {
    return cur ? fromLinks(cur.links) : [];
  }
  if (scope === "file") {
    return file && byPath.has(file) ? every(byPath.get(file)!) : [];
  }
  if (scope === "loose") {
    const linked = new Set(r.links.map((l) => hk(l.file, l.hunk)));
    return r.files.flatMap(every).filter((x) => !linked.has(x.key));
  }
  return r.files.flatMap(every);
}
