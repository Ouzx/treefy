import type { Review } from "@treefy/core";

import { fileTree } from "../../shared/files";
import type { Dir } from "../../shared/files";
import type { Units } from "../../shared/marks";
import { changesFor } from "../review/cards";
import type { Item } from "../review/cards";

/** Paths in the order the file list shows them: each folder's folders first, then its files, as VS Code's explorer. */
const listed = (d: Dir): string[] => [...d.dirs.flatMap(listed), ...d.files];

/**
 * Every change of a review, its files in the order the file list shows them, so the keys walk the cards as the list reads, each
 * file's changes in its order. The code alone: the tree docs it edits are its flows, Review's.
 */
export function diffItems(r: Review): Item[] {
  const at = new Map(
    listed(fileTree(r.files.map((f) => f.path))).map((p, i) => [p, i])
  );
  return changesFor("all", r, undefined, undefined, undefined).sort(
    (a, b) => at.get(a.f.path)! - at.get(b.f.path)!
  );
}

/** The marks a card's check makes: its changes', the same Review's checks make for them. */
export const keysOf = (its: readonly Item[], u: Units) =>
  its.flatMap((x) => u.change.get(x.key) ?? []);
