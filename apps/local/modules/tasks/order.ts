import type { FileChange, Lane } from "@treefy/core";

import type { Task } from "../../app/types";

/** From what costs its reviewer least to what costs most. */
export const LANES: Lane[] = ["quick", "look", "sample", "deep"];

type Placed = Pick<Task, "id" | "lane" | "size" | "after">;

/**
 * The order tasks are best merged in: each after the ones it waits on, and of those free to go, the simplest first, by lane, then by
 * the code to read. Tasks that wait on each other come as if they didn't.
 */
export function ordered<T extends Placed>(tasks: readonly T[]): T[] {
  const left = [...tasks].sort(
    (a, b) =>
      LANES.indexOf(a.lane) - LANES.indexOf(b.lane) ||
      a.size.code - b.size.code ||
      (a.id < b.id ? -1 : 1)
  );
  const out: T[] = [];
  while (left.length) {
    const free = left.findIndex(
      (t) => !t.after.some((id) => left.some((x) => x !== t && x.id === id))
    );
    out.push(...left.splice(Math.max(0, free), 1));
  }
  return out;
}

/** A migration's folder and number, by its path: `db/migrations/0042_add_a_column.sql`. */
const numberOf = (path: string) =>
  /^(.*\b(?:migrations?|migrate|drizzle|alembic|versions)\b.*\/)(\d{2,})[_\-.][^/]+$/i.exec(
    path
  );

/** The migrations `a` adds whose number, in the same folder, another file `b` adds has too: merged both, one of them never runs, or out of order. */
export function numbered(
  a: readonly FileChange[],
  b: readonly FileChange[]
): string[] {
  const added = (files: readonly FileChange[]) =>
    files.flatMap((f) => {
      const m = f.status === "added" ? numberOf(f.path) : null;
      return m ? [{ path: f.path, at: `${m[1]}${Number(m[2])}` }] : [];
    });
  const theirs = added(b);
  return added(a)
    .filter((x) => theirs.some((y) => y.at === x.at && y.path !== x.path))
    .map((x) => x.path);
}
