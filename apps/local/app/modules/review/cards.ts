import type { FileChange, Review } from "@treefy/core";

import { hk } from "../../shared/derive";
import type { DocView } from "../../shared/derive";
import { runs } from "../../shared/util";
import { settings } from "../../store";

/** A change as the changes panel lists it: its file, its hunk's index (-1 for a file with none) and its key. */
export interface Item {
  f: FileChange;
  i: number;
  key: string;
}

/** Whether two changes next to each other in a list read on one card: a file's, but where the Lab splits it by its changes. */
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

const byPath = new WeakMap<Review, ReadonlyMap<string, FileChange>>();
/** A review's file by its path, found once a review: a doc of thousands of nodes asks for each. */
function fileOf(r: Review, path: string) {
  let files = byPath.get(r);
  if (!files) {
    files = new Map(r.files.map((f) => [f.path, f]));
    byPath.set(r, files);
  }
  return files.get(path);
}

/** The changes a scope lists: a file's, the ones no node explains, or all, in the files' order. */
export function changesFor(
  scope: "file" | "all" | "loose",
  r: Review,
  file?: string
): Item[] {
  const every = (f: FileChange): Item[] =>
    (f.hunks.length ? f.hunks.map((_, i) => i) : [-1]).map((i) => ({
      f,
      i,
      key: hk(f.path, i),
    }));
  if (scope === "file") {
    const f = file === undefined ? undefined : fileOf(r, file);
    return f ? every(f) : [];
  }
  const all = r.files.flatMap(every);
  if (scope === "all") {
    return all;
  }
  const linked = new Set(r.links.map((l) => hk(l.file, l.hunk)));
  return all.filter((x) => !linked.has(x.key));
}

/** The changes a node's own line explains, each once. */
export function changesAt(r: Review, v: DocView, node: string): Item[] {
  const out = new Map<string, Item>();
  for (const { file, hunk: i } of v.links.get(node) ?? []) {
    const f = fileOf(r, file);
    if (f) {
      const key = hk(file, i);
      out.set(key, { f, i, key });
    }
  }
  return [...out.values()];
}
