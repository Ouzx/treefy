import type { Review } from "@treefy/core";

import type { DocView } from "../../shared/derive";
import { fileTree } from "../../shared/files";
import type { Dir } from "../../shared/files";
import type { Units } from "../../shared/marks";
import type { Route } from "../../store";
import { changesAt, changesFor } from "../review/cards";
import type { Item } from "../review/cards";

/** Paths as a file tree lists them: each folder's folders first, then its files, as VS Code's explorer. */
const listed = (d: Dir): string[] => [...d.dirs.flatMap(listed), ...d.files];

/**
 * Every change of a review, its files as a file tree lists them, so what sits together is read together, each file's changes in its
 * order. The code alone: the tree docs it edits are its flows, Review's.
 */
export function diffItems(r: Review): Item[] {
  const at = new Map(
    listed(fileTree(r.files.map((f) => f.path))).map((p, i) => [p, i])
  );
  return changesFor("all", r).sort(
    (a, b) => at.get(a.f.path)! - at.get(b.f.path)!
  );
}

/**
 * The change a place is read at here: the one it names; else its file's first; else the first of its node's, or, for a node with no
 * code of its own, of the ones under it. None for words alone.
 */
export function itemAt(
  { doc, node, file, hunk }: Pick<Route, "doc" | "node" | "file" | "hunk">,
  r: Review,
  views: readonly DocView[]
): Item | undefined {
  if (file !== undefined) {
    const its = changesFor("file", r, file);
    const it = its.find((x) => x.i === hunk) ?? its[0];
    if (it) {
      return it;
    }
  }
  const v = views.find((x) => x.doc.path === doc);
  const ids =
    v && node !== undefined
      ? [
          node,
          ...[...v.links.keys()].filter((x) => x.startsWith(`${node}.`)).sort(),
        ]
      : [...(v?.links.keys() ?? [])];
  for (const id of ids) {
    const [it] = changesAt(r, v!, id);
    if (it) {
      return it;
    }
  }
  return undefined;
}

/** The marks a card's check makes: its changes', the same Review's checks make for them. */
export const keysOf = (its: readonly Item[], u: Units) =>
  its.flatMap((x) => u.change.get(x.key) ?? []);
