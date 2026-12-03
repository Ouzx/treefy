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

/**
 * A pre-review's calls on a change: its steps at code in the change's file, named by its path from the top or its end; with lines, only
 * those that meet the change's; a symbol or the file alone, every change of the file.
 */
export const codeCalls = (
  pre: Tour | null | undefined,
  path: string,
  h?: Hunk
): TourStep[] =>
  pre?.steps.filter((s) => {
    const f = s.at.file;
    if (!s.call || !f || (f !== path && !path.endsWith(`/${f}`))) {
      return false;
    }
    const l = s.at.lines;
    return (
      !l || !h || (l[0] <= h.new + Math.max(h.newLines, 1) - 1 && l[1] >= h.new)
    );
  }) ?? [];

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
