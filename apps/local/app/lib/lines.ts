import type { Hunk } from "@treefy/core";

import type { Anchor } from "../types";
import { respaced } from "./moves";

/** A line the change left alone: its number after the change and before it, and its text. */
export interface Ctx {
  old: number;
  new: number;
  text: string;
}

/**
 * The unchanged lines to show around hunk `i` of a file's hunks, `up` above it and `down` below, never into the hunks beside it nor
 * past the file's ends, from the file's lines after the change; and how many more there are above and below.
 */
export function around(
  hunks: readonly Hunk[],
  i: number,
  file: readonly string[],
  up: number,
  down: number
) {
  const h = hunks[i]!;
  const prev = hunks[i - 1];
  const next = hunks[i + 1];
  const top = prev ? prev.new + prev.newLines : 1;
  const bottom = next ? next.new - 1 : file.length;
  const last = h.new + h.newLines - 1;
  const from = Math.max(top, h.new - up);
  const to = Math.min(bottom, last + down);
  const lines = (a: number, b: number, shift: number): Ctx[] =>
    Array.from({ length: Math.max(0, b - a + 1) }, (_, k) => ({
      old: a + k - shift,
      new: a + k,
      text: file[a + k - 1] ?? "",
    }));
  return {
    above: lines(from, h.new - 1, h.new - h.old),
    below: lines(last + 1, to, h.new + h.newLines - h.old - h.oldLines),
    up: from - top,
    down: Math.max(0, bottom - to),
  };
}

/** A line of a hunk: its number before the change and after it, and its place among each side's lines, as each side is highlighted. */
export interface Row {
  old?: number;
  new?: number;
  before?: number;
  after?: number;
}

/** Each line of a hunk's body numbered: a removed line only before the change, an added one only after it, the rest on both sides. */
export function numbered(
  lines: readonly string[],
  old: number,
  start: number
): Row[] {
  let [o, n, b, a] = [old, start, 0, 0];
  return lines.map((l) =>
    l[0] === "-"
      ? { old: o++, before: b++ }
      : l[0] === "+"
        ? { new: n++, after: a++ }
        : { old: o++, new: n++, before: b++, after: a++ }
  );
}

/**
 * A hunk's body old beside new, as rows of a line's place on the left and on the right: a line both sides hold on both, a run of
 * removed lines beside the run of added lines right after it, line by line, and what's left over alone.
 */
export function sideRows(
  lines: readonly string[]
): [number | undefined, number | undefined][] {
  const out: [number | undefined, number | undefined][] = [];
  for (let i = 0; i < lines.length;) {
    if (lines[i]![0] === " ") {
      out.push([i, i++]);
    } else if (lines[i]![0] === "+") {
      out.push([undefined, i++]);
    } else {
      let j = i;
      while (j < lines.length && lines[j]![0] === "-") {
        j++;
      }
      let k = j;
      while (k < lines.length && lines[k]![0] === "+") {
        k++;
      }
      for (let n = 0; n < Math.max(j - i, k - j); n++) {
        out.push([
          i + n < j ? i + n : undefined,
          j + n < k ? j + n : undefined,
        ]);
      }
      i = k;
    }
  }
  return out;
}

/**
 * Whether a hunk is mostly rewritten, so it reads better old beside new: three lines or more gone and three or more come, half the
 * hunk or more, a line only re-indented not counted.
 */
export function rewritten(lines: readonly string[]) {
  const gone = lines.filter((l) => l[0] === "-").length;
  const come = lines.filter((l) => l[0] === "+").length;
  return (
    gone >= 3 &&
    come >= 3 &&
    (gone + come - 2 * respaced(lines).size) * 2 >= lines.length
  );
}

/** Where each line of a hunk's body sits after the change: its own line, or for a removed one, the line it was removed before. */
export function positions(lines: readonly string[], start: number): number[] {
  let n = start;
  return lines.map((l) => (l[0] === "-" ? Math.max(1, n) : n++));
}

/**
 * The places the next note points at, once lines a to b of a file are picked: a place of its own, unless it's there already; with
 * `more` (shift), the last place, when it is lines of that file, stretched from its first line to these, as GitHub's shift-click.
 */
export function pin(
  refs: readonly Anchor[],
  file: string,
  a: number,
  b: number,
  more: boolean
): Anchor[] {
  const last = refs.at(-1);
  if (more && last?.file === file && last.lines && !last.doc && !last.quote) {
    const from = last.lines[0];
    return [
      ...refs.slice(0, -1),
      { ...last, lines: [Math.min(from, a, b), Math.max(from, a, b)] },
    ];
  }
  const lines: [number, number] = [Math.min(a, b), Math.max(a, b)];
  return refs.some(
    (r) =>
      r.file === file &&
      !r.doc &&
      !r.quote &&
      r.lines?.[0] === lines[0] &&
      r.lines[1] === lines[1]
  )
    ? [...refs]
    : [...refs, { file, lines }];
}

/**
 * The runs of lines a peek shows around some lines of a file, in order: each from `above` lines over its line to `below` under it,
 * inside the file, merged where they touch; with the file's length unknown, each line alone.
 */
export function runsOf(
  at: readonly number[],
  total: number | undefined,
  above = 3,
  below = 2
) {
  const runs: [number, number][] = [];
  for (const n of [...at].sort((a, b) => a - b)) {
    const [a, b] =
      total === undefined
        ? [n, n]
        : [Math.max(1, n - above), Math.min(total, n + below)];
    const last = runs.at(-1);
    if (last && a <= last[1] + 1) {
      last[1] = Math.max(last[1], b);
    } else {
      runs.push([a, b]);
    }
  }
  return runs;
}
