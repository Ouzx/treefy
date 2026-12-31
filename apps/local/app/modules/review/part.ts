import { signal } from "@preact/signals";
import type { Hunk } from "@treefy/core";

import { body } from "../../shared/derive";
import { positions } from "../../shared/lines";

/** The part of a file a step reads: a function by its name, or lines after the change. */
export interface FilePart {
  symbol?: string;
  lines?: readonly [first: number, last: number];
  /** What the lines are called, where they have a name. */
  name?: string;
}
/** The change the find goes to, by its key: its card draws all of it, as a line is looked for in that. */
export const sought = signal<string | undefined>(undefined);

/** Fewer lines than this left out aren't worth a row to open them. */
const FEW = 8;

/** Some lines of a hunk as a hunk of its own, numbered as they are in it. */
function slice(h: Hunk, lines: readonly string[], from: number, to: number) {
  if (from === 0 && to === lines.length) {
    return h;
  }
  const count = (some: readonly string[], not: string) =>
    some.filter((l) => l[0] !== not).length;
  const [over, own] = [lines.slice(0, from), lines.slice(from, to)];
  return {
    context: h.context,
    lines: own,
    new: h.new + count(over, "-"),
    newLines: count(own, "-"),
    old: h.old + count(over, "+"),
    oldLines: count(own, "+"),
  };
}

/** A file's changes cut to a part of it. */
export interface Cut {
  /**
   * The hunks that reach it, by their places, each with its lines there; drawn in pieces, what was opened over or under the part apart from
   * it, so its own rows stay the ones they were, and in place.
   */
  kept: { k: number; h: Hunk; pieces: Hunk[] }[];
  /** How many of the changes' lines are left out over and under it; and whether that cuts through a hunk. */
  above: number;
  below: number;
  through: [top: boolean, foot: boolean];
}
/**
 * A file's hunks cut to the lines `first` to `last` after the change, `open` above and below or not; none where nothing changed there, or
 * next to nothing is left out: they're read whole then.
 */
export function cutTo(
  hunks: readonly Hunk[],
  [first, last]: readonly [number, number],
  open: readonly [boolean, boolean]
): Cut | undefined {
  const rows = hunks.flatMap((h, k) => {
    const lines = body(h.lines);
    const at = positions(lines, h.new);
    return lines.map((l, i) => ({
      changed: l[0] !== " ",
      i,
      in: at[i]! >= first && at[i]! <= last,
      k,
    }));
  });
  const from = rows.findIndex((r) => r.in);
  const to = rows.findLastIndex((r) => r.in) + 1;
  if (
    !rows.slice(from, to).some((r) => r.changed && r.in) ||
    from + rows.length - to < FEW
  ) {
    return undefined;
  }
  const [a, b] = [open[0] ? 0 : from, open[1] ? rows.length : to];
  const cut = (k: number, its: { i: number }[]) =>
    slice(hunks[k]!, body(hunks[k]!.lines), its[0]!.i, its.at(-1)!.i + 1);
  const shown = rows.map((r, at) => ({ ...r, at })).slice(a, b);
  const kept = [...Map.groupBy(shown, (r) => r.k)].map(([k, its]) => ({
    h: cut(k, its),
    k,
    pieces: [
      its.filter((r) => r.at < from),
      its.filter((r) => r.at >= from && r.at < to),
      its.filter((r) => r.at >= to),
    ].flatMap((some) => (some.length ? [cut(k, some)] : [])),
  }));
  return {
    above: a,
    below: rows.length - b,
    kept,
    through: [rows[a]!.i > 0, rows[b]?.k === rows[b - 1]!.k],
  };
}

/** An added file's text, from its one hunk. */
export const textOf = (h: Hunk | undefined) =>
  h &&
  body(h.lines)
    .map((l) => l.slice(1))
    .join("\n");
