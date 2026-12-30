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
 * A stretch of a file its card leaves out: before the card's hunk `at` (its count of hunks: after the last), its lines after the
 * change from `from` to `to` (the file's end when left out), the edges it opens from, and what a line's number after the change
 * is more than before it.
 */
export interface Gap {
  at: number;
  from: number;
  to?: number;
  /** Opens from its top edge, under the card's hunk above it. */
  down: boolean;
  /** Opens from its bottom edge, over the card's hunk below it. */
  up: boolean;
  shift: number;
}

/**
 * The gaps around a card's hunks, `ix` their places among the file's `hunks` in order: above its first, between its hunks, below its
 * last. A hunk of the file the card leaves out bounds the gaps beside it, which then open only from the card's side. A file with no
 * hunk, moved as it is, has none: its card's place is -1.
 */
export function gapsOf(hunks: readonly Hunk[], ix: readonly number[]): Gap[] {
  const gaps: Gap[] = [];
  ix.forEach((i, k) => {
    const h = hunks[i];
    if (!h) {
      return;
    }
    const prev = hunks[i - 1];
    const next = hunks[i + 1];
    if (ix[k - 1] !== i - 1) {
      gaps.push({
        at: k,
        from: prev ? prev.new + prev.newLines : 1,
        to: h.new - 1,
        down: false,
        up: true,
        shift: h.new - h.old,
      });
    }
    // A hunk that leaves no line (+0,0) emptied the file: nothing is below it
    if (h.new) {
      gaps.push({
        at: k + 1,
        from: h.new + h.newLines,
        ...(next && { to: next.new - 1 }),
        down: true,
        up: ix[k + 1] === i + 1,
        shift: h.new + h.newLines - h.old - h.oldLines,
      });
    }
  });
  return gaps.filter((g) => g.to === undefined || g.to >= g.from);
}

/** The file's hunks a card leaves out between its hunk `k` and the one before it, `ix` the card's hunks' places in the file. */
export const between = (ix: readonly number[], k: number) =>
  k > 0
    ? Array.from(
        { length: ix[k]! - ix[k - 1]! - 1 },
        (_, j) => ix[k - 1]! + 1 + j
      )
    : [];

/** A press on a gap opens all of it, from either edge: never twenty lines at a time (round 10). */
export const ALL = Number.MAX_SAFE_INTEGER;

/**
 * What a gap shows before any press: with the whole file (the default setting "Unchanged lines"), every line of it from its top edge,
 * its row gone; around the changes, none till asked.
 */
export const startAsk = (whole: boolean): [number, number] =>
  whole ? [ALL, 0] : [0, 0];

/** How many lines of a function no change is in fold between two of its changes, or past one, but for the ones by them. */
const FAR = 160;
const BY = 20;
/**
 * What a gap shows before any press where a stretch of the file is read whole, as a function is (ADR-164): all of that stretch the gap
 * holds, a far one folded but at its ends. One in the middle of a gap is by no edge of it, so it opens nothing.
 */
export function askFor(
  g: Gap,
  [first, last]: readonly [number, number],
  size: number
): [number, number] {
  const to = g.to ?? size;
  const [a, b] = [Math.max(g.from, first), Math.min(to, last)];
  const n = b - a + 1;
  if (n <= 0) {
    return [0, 0];
  }
  if (a === g.from && b === to) {
    return n > FAR ? [BY, BY] : [n, 0];
  }
  return a === g.from ? [n, 0] : b === to ? [0, n] : [0, 0];
}

/**
 * A gap's lines to show, from the file's lines after the change: `top` from its top edge and `bottom` from its bottom, every line
 * once they meet; and how many stay hidden, unknown while its end is.
 */
export function opened(
  g: Gap,
  file: readonly string[] | undefined,
  top: number,
  bottom: number
): { head: Ctx[]; tail: Ctx[]; hidden?: number } {
  const to = g.to ?? file?.length;
  const size = to === undefined ? undefined : to - g.from + 1;
  if (!file || size === undefined) {
    return { head: [], tail: [], hidden: size };
  }
  const t = Math.min(top, size);
  const b = Math.min(bottom, size - t);
  const rows = (a: number, n: number): Ctx[] =>
    Array.from({ length: n }, (_, k) => ({
      old: a + k - g.shift,
      new: a + k,
      text: file[a + k - 1] ?? "",
    }));
  return {
    head: rows(g.from, t),
    tail: rows(to! - b + 1, b),
    hidden: size - t - b,
  };
}

/**
 * A changed file whole on each side of its change, for the lines a card shows of it to take their colors from (ADR-123), and where
 * the card opens on each side, the first lines colored; a side's text undefined while the file is read.
 */
export interface Sides {
  base?: string;
  head?: string;
  at: [base: number, head: number];
}

/**
 * A file's lines before its change, from its lines after it and the change's hunks: each hunk's removed lines put back where its
 * added lines are. None when the file doesn't hold a hunk's lines where the hunk says, as once it changed since the review read it.
 */
export function baseOf(
  head: readonly string[],
  hunks: readonly Hunk[]
): string[] | undefined {
  const out: string[] = [];
  let at = 0;
  for (const h of hunks) {
    // A hunk with no lines on a side names the line before it there
    const from = h.newLines ? h.new - 1 : h.new;
    if (
      from < at ||
      out.length + from - at !== (h.oldLines ? h.old - 1 : h.old)
    ) {
      return undefined;
    }
    out.push(...head.slice(at, from));
    at = from;
    for (const l of h.lines) {
      if (l[0] !== "-" && l[0] !== "\\" && head[at++] !== l.slice(1)) {
        return undefined;
      }
      if (l[0] === "-" || l[0] === " ") {
        out.push(l.slice(1));
      }
    }
  }
  return [...out, ...head.slice(at)];
}

/** A line of a hunk: its number before the change and after it, and its place among each side's lines, as each side is highlighted. */
export interface Row {
  old?: number;
  new?: number;
  before?: number;
  after?: number;
}

/**
 * What a change did to its lines' ends, in words, where two lines it drew alike differ by that alone: the CR that Windows ends one with,
 * or the last line's own end; none for any other.
 */
export function endsSaid(hunks: readonly Pick<Hunk, "lines">[]) {
  const out = new Set<string>();
  for (const { lines } of hunks) {
    const of = (sign: string) =>
      new Set(lines.flatMap((l) => (l[0] === sign ? [l.slice(1)] : [])));
    const [gone, come] = [of("-"), of("+")];
    const cr = (from: ReadonlySet<string>, to: ReadonlySet<string>) =>
      [...from].some((l) => to.has(`${l}\r`));
    if (cr(gone, come)) {
      out.add("CRLF line ends now");
    }
    if (cr(come, gone)) {
      out.add("LF line ends now");
    }
    // git's note stands under the line that has no end
    const bare = lines.flatMap((l, i) =>
      l[0] === "\\" ? [lines[i - 1]?.[0]] : []
    );
    const last = (sign: string) =>
      lines.findLast((l) => l[0] === sign)?.slice(1);
    if (bare.length === 1 && last("-") === last("+")) {
      out.add(
        bare[0] === "-"
          ? "a newline at its end now"
          : bare[0] === "+"
            ? "no newline at its end now"
            : ""
      );
    }
  }
  out.delete("");
  return [...out].join(", ");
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
  // By how its lines look alone, whatever its language: nothing is hidden by it
  return (
    gone >= 3 &&
    come >= 3 &&
    (gone + come - 2 * respaced(lines, "a.ts").size) * 2 >= lines.length
  );
}

/**
 * A line of a file as it was before its change, as the change's cards have it: one they removed, by the line it was removed before
 * (`gone`); any other by its number after the change.
 */
export function afterOf(
  hunks: readonly Hunk[],
  line: number
): { line: number; gone: boolean } {
  for (const h of hunks) {
    const lines = h.lines.filter((l) => l[0] !== "\\");
    const i = numbered(lines, h.old, h.new).findIndex((r) => r.old === line);
    if (i !== -1) {
      return { line: positions(lines, h.new)[i]!, gone: lines[i]![0] === "-" };
    }
  }
  const shift =
    gapsOf(
      hunks,
      hunks.map((_, i) => i)
    ).find((g) => {
      const n = line + g.shift;
      return n >= g.from && (g.to === undefined || n <= g.to);
    })?.shift ?? 0;
  return { line: line + shift, gone: false };
}

/** Where each line of a hunk's body sits after the change: its own line, or for a removed one, the line it was removed before. */
export function positions(lines: readonly string[], start: number): number[] {
  let n = start;
  return lines.map((l) => (l[0] === "-" ? Math.max(1, n) : n++));
}

/**
 * The places the next note points at, once lines a to b of a file are picked: a place of its own, unless it's there already; with
 * `more` (shift), the last place, when it is lines of that file, stretched from its first line to these, as GitHub's shift-click. The
 * place picked keeps where in the app that was, as `from` says it (store.ts#fromHere).
 */
export function pin(
  refs: readonly Anchor[],
  file: string,
  a: number,
  b: number,
  more: boolean,
  from: (at: Anchor) => Anchor["from"] = () => undefined,
  /** The lines themselves, where the change took them out: no number after it is theirs. */
  gone?: string
): Anchor[] {
  const picked = (at: Anchor): Anchor => {
    const its = from(at);
    return its ? { ...at, from: its } : at;
  };
  const last = refs.at(-1);
  if (gone !== undefined) {
    const lines: [number, number] = [Math.min(a, b), Math.max(a, b)];
    return refs.some(
      (r) => r.file === file && r.quote === gone && r.lines?.[0] === lines[0]
    )
      ? [...refs]
      : [...refs, picked({ file, lines, gone: true, quote: gone })];
  }
  if (more && last?.file === file && last.lines && !last.doc && !last.quote) {
    const start = last.lines[0];
    return [
      ...refs.slice(0, -1),
      picked({
        ...last,
        lines: [Math.min(start, a, b), Math.max(start, a, b)],
      }),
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
    : [...refs, picked({ file, lines })];
}

/**
 * The leading whitespace every line with words on it starts with, the longest such run: a card leaves it out of each line it shows,
 * so deep code reads at the left. Blank lines don't count; a line at the left, or tabs where another has spaces, leaves none.
 */
export function indentOf(texts: Iterable<string>) {
  let common: string | undefined;
  for (const t of texts) {
    const lead = /^[\t ]*/.exec(t)![0];
    if (lead.length === t.length) {
      continue;
    }
    if (common === undefined) {
      common = lead;
      continue;
    }
    let n = 0;
    while (n < common.length && n < lead.length && common[n] === lead[n]) {
      n++;
    }
    common = common.slice(0, n);
    if (!common) {
      break;
    }
  }
  return common ?? "";
}

/** How many columns wide text is, a tab going on to the next multiple of `tab`. */
export function columns(text: string, tab: number) {
  let n = 0;
  for (const c of text) {
    n = c === "\t" ? (Math.floor(n / tab) + 1) * tab : n + 1;
  }
  return n;
}
