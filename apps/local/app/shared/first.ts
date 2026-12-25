import { changeMark } from "@treefy/core";
import type {
  Call,
  Doubted,
  FileChange,
  Hunk,
  Tour,
  TourStep,
} from "@treefy/core";

import { byWeight } from "./weigh";
import type { Weight } from "./weigh";

/**
 * A check of many marks (a node's, a flow's, the root tree's, a step's) leaves out the must-read changes: those are marked by their own
 * check alone. What it marks, and how many must-read ones it left open. Unmarking takes every one back.
 */
export function bulk(
  keys: readonly string[],
  on: boolean,
  must: ReadonlySet<string>,
  marked: ReadonlySet<string>
): { keys: string[]; held: number } {
  if (!on || keys.length < 2) {
    return { keys: [...keys], held: 0 };
  }
  return {
    keys: keys.filter((k) => !must.has(k)),
    held: keys.filter((k) => must.has(k) && !marked.has(k)).length,
  };
}

/**
 * Whether a list's Check all has nothing left it may do, so it offers Uncheck all: some of it marked, and all of it but the must-read
 * changes, which only their own check marks (bulk).
 */
export const checkedAll = (
  keys: readonly string[],
  must: ReadonlySet<string>,
  marked: ReadonlySet<string>
) =>
  keys.some((k) => marked.has(k)) &&
  keys.every((k) => marked.has(k) || must.has(k));

/** A pre-review's calls on a node: its steps at that node of that doc. */
export const nodeCalls = (
  pre: Tour | null | undefined,
  doc: string,
  label: string
): TourStep[] =>
  pre?.steps.filter((s) => s.call && s.at.doc === doc && s.at.node === label) ??
  [];

/** Whether lines of a file, first and last after the change, meet a hunk's. */
const meets = (l: readonly [number, number], h: Hunk) =>
  l[0] <= h.new + Math.max(h.newLines, 1) - 1 && l[1] >= h.new;

/**
 * A pre-review's calls on changes of a file, as its card shows them: its steps at code in the file, named by its path from the top or
 * its end; with lines, only those that meet one of the changes; a symbol or the file alone, all of them.
 */
export const codeCalls = (
  pre: { steps: readonly TourStep[] } | null | undefined,
  path: string,
  hs?: readonly Hunk[]
): TourStep[] =>
  pre?.steps.filter((s) => {
    const f = s.at.file;
    if (!s.call || !f || (f !== path && !path.endsWith(`/${f}`))) {
      return false;
    }
    const l = s.at.lines;
    return !l || !hs?.length || hs.some((h) => meets(l, h));
  }) ?? [];

/**
 * Where calls and doubts on lines pin among a hunk's rows, from each row's line after the change: at the first row of their lines,
 * else at the first row, each with the last row its lines reach, removed lines between them too. Those whose lines start on one row
 * share its pin.
 */
export function callPins(
  news: readonly (number | undefined)[],
  calls: readonly TourStep[],
  doubts: readonly Doubted[] = []
) {
  const out = new Map<
    number,
    { calls: TourStep[]; doubts: Doubted[]; to: number }
  >();
  const pin = ([a, b]: readonly [number, number]) => {
    const inside = (n: number | undefined) =>
      n !== undefined && n >= a && n <= b;
    const first = Math.max(0, news.findIndex(inside));
    const to = Math.max(first, news.findLastIndex(inside));
    const p = out.get(first) ?? { calls: [], doubts: [], to };
    p.to = Math.max(p.to, to);
    out.set(first, p);
    return p;
  };
  for (const c of calls) {
    pin(c.at.lines ?? [0, -1]).calls.push(c);
  }
  for (const d of doubts) {
    pin(d.lines).doubts.push(d);
  }
  return new Map([...out].sort(([a], [b]) => a - b));
}

/**
 * The rows the pins cover, each from its own row to the last its lines reach: your agent's edge lights them, hovered or not. Each
 * names its block, "first:last", which a hover on its numbers lights whole and whose mark opens; where blocks overlap, the one
 * pinned last, the nearer.
 */
export function pinnedRows(pins: ReturnType<typeof callPins>) {
  const out = new Map<number, string>();
  for (const [k, p] of pins) {
    for (let i = k; i <= p.to; i++) {
      out.set(i, `${k}:${p.to}`);
    }
  }
  return new Map([...out].sort(([a], [b]) => a - b));
}

/** A card's calls in their places: one on lines under the first of its changes they meet, as a comment on them; the rest at its top. */
export function placeCalls(calls: readonly TourStep[], hs: readonly Hunk[]) {
  const top: TourStep[] = [];
  const at = hs.map((): TourStep[] => []);
  for (const c of calls) {
    const l = c.at.lines;
    const k = l ? hs.findIndex((h) => meets(l, h)) : -1;
    (k === -1 ? top : at[k]!).push(c);
  }
  return { top, at };
}

/** A call as a mention: its own place, with its words quoted as the pre-review heads them, so a note says which call it means. */
export const callPlace = (s: TourStep): TourStep["at"] => ({
  ...s.at,
  quote: `${s.call} ${s.title}${s.text ? `\n${s.text}` : ""}`,
});

const CALLS: Call[] = ["✗", "?", "✓"];
/** The call that weighs most among these: ✗, then ?, then ✓. */
export const worst = (calls: readonly (Call | undefined)[]) =>
  CALLS.find((c) => calls.includes(c));

/** Where a step reads in a walk with no tour: ✗ first, then ?, then a doubt or a must-read change, then the rest, ✓ last. */
const tier = (s: { call?: Call; doubt?: boolean; must?: boolean }) =>
  s.call === "✗"
    ? 0
    : s.call === "?"
      ? 1
      : s.doubt || s.must
        ? 2
        : s.call === "✓"
          ? 4
          : 3;

/** The order of a walk with no tour: by tier, then by weight (`byWeight`); ties keep their order. */
export const byReading = (
  a: {
    call?: Call;
    doubt?: boolean;
    must?: boolean;
    kind: Weight;
    weight: number;
  },
  b: {
    call?: Call;
    doubt?: boolean;
    must?: boolean;
    kind: Weight;
    weight: number;
  }
) => tier(a) - tier(b) || byWeight(a, b);

/** What to read before the rest: a pre-review's call, a doubt, or a must-read change not yet checked. */
export type First =
  | { kind: "✗" | "?"; step: TourStep }
  | { kind: "doubt"; d: Doubted }
  | { kind: "must"; file: string; hunk: number; mark: string };

/**
 * What the person reads first, in order: the pre-review's ✗ calls, its ? calls, the doubts by file and line, then the must-read changes,
 * by file; a doubt or a must-read change leaves once its change is checked, a call stays, a verdict to act on. Empty when there's nothing.
 */
export function readFirst(
  pre: Tour | null | undefined,
  doubted: readonly Doubted[],
  files: readonly FileChange[],
  must: ReadonlySet<string>,
  marked: ReadonlySet<string>
): First[] {
  const at = new Map(files.map((f, i) => [f.path, i]));
  const open = (d: Doubted) => {
    const f = files[at.get(d.file) ?? -1];
    return !f || !marked.has(changeMark(f, d.hunk));
  };
  const calls = (c: "✗" | "?"): First[] =>
    (pre?.steps ?? [])
      .filter((s) => s.call === c)
      .map((step) => ({ kind: c, step }));
  return [
    ...calls("✗"),
    ...calls("?"),
    ...doubted
      .filter(open)
      .sort(
        (a, b) =>
          (at.get(a.file) ?? 1e9) - (at.get(b.file) ?? 1e9) ||
          a.lines[0] - b.lines[0]
      )
      .map((d): First => ({ kind: "doubt", d })),
    ...files.flatMap((f) =>
      // A file with no hunk, moved as it is or a binary, is one change
      (f.hunks.length ? f.hunks.map((_, i) => i) : [-1]).flatMap(
        (hunk): First[] => {
          const mark = changeMark(f, hunk);
          return must.has(mark) && !marked.has(mark)
            ? [{ kind: "must", file: f.path, hunk, mark }]
            : [];
        }
      )
    ),
  ];
}

/**
 * What a written tour leaves out, as steps after its own: each step of the walk by weight that holds marks no step before it
 * marks, cut to those marks and their changes. So the Wizard done is the change reviewed, whatever the tour chose to show.
 */
export function leftOut<S extends { keys: string[]; items: unknown[] }>(
  tour: readonly S[],
  rest: readonly S[],
  keyOf: (item: S["items"][number]) => string | undefined
): S[] {
  const seen = new Set(tour.flatMap((s) => s.keys));
  return rest.flatMap((s) => {
    const keys = s.keys.filter((k) => !seen.has(k));
    for (const k of keys) {
      seen.add(k);
    }
    return keys.length
      ? [
          {
            ...s,
            keys,
            items: s.items.filter((x) => keys.includes(keyOf(x) ?? "")),
          },
        ]
      : [];
  });
}
