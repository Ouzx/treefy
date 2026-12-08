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
  pre: Tour | null | undefined,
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

/** Where calls on lines read among a hunk's rows, from each row's line after the change: under the last row of their lines, else the last. */
export function callRows(
  news: readonly (number | undefined)[],
  calls: readonly TourStep[]
) {
  const out = new Map<number, TourStep[]>();
  for (const c of calls) {
    const [a, b] = c.at.lines ?? [0, -1];
    const k = news.findLastIndex((n) => n !== undefined && n >= a && n <= b);
    const at = k === -1 ? news.length - 1 : k;
    out.set(at, [...(out.get(at) ?? []), c]);
  }
  return new Map([...out].sort(([a], [b]) => a - b));
}

/**
 * The rows a call on lines frames: from the first row of its lines to the last, removed lines between them too, each with its call
 * and whether it heads the frame. A row two calls meet is the first's; a call's frame goes on from there under the next.
 */
export function callSpans(
  news: readonly (number | undefined)[],
  calls: readonly TourStep[]
) {
  const out = new Map<number, { c: TourStep; top: boolean }>();
  for (const c of calls) {
    const l = c.at.lines;
    const inside = (n: number | undefined) =>
      !!l && n !== undefined && n >= l[0] && n <= l[1];
    const a = news.findIndex(inside);
    const b = news.findLastIndex(inside);
    let first = true;
    for (let k = a; a !== -1 && k <= b; k++) {
      if (!out.has(k)) {
        out.set(k, { c, top: first });
        first = false;
      }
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
      f.hunks.flatMap((_, hunk): First[] => {
        const mark = changeMark(f, hunk);
        return must.has(mark) && !marked.has(mark)
          ? [{ kind: "must", file: f.path, hunk, mark }]
          : [];
      })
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
