import type { Tree } from "./parse";
import { rows } from "./tidy";

/** One step of an edit script: an item both lists keep (' '), one only the first has ('-'), or one only the second has ('+'). */
export type Step<T> =
  | { op: " "; a: T; b: T }
  | { op: "-"; a: T; b?: undefined }
  | { op: "+"; a?: undefined; b: T };

/** Two lists as one edit script: the fewest items marked (a longest common subsequence); in each run of changes, removed items come first. */
export function merge<T>(
  a: readonly T[],
  b: readonly T[],
  same: (x: T, y: T) => boolean
): Step<T>[] {
  // What both lists start and end with is kept as it is: only what lies between needs the table, so an unchanged list costs one pass
  let start = 0;
  while (start < a.length && start < b.length && same(a[start]!, b[start]!)) {
    start++;
  }
  let end = 0;
  while (
    end < a.length - start &&
    end < b.length - start &&
    same(a[a.length - 1 - end]!, b[b.length - 1 - end]!)
  ) {
    end++;
  }
  const kept = (from: number, to: number, shift: number) =>
    a
      .slice(from, to)
      .map((x, i): Step<T> => ({ op: " ", a: x, b: b[from + shift + i]! }));
  const shift = b.length - a.length;
  return [
    ...kept(0, start, 0),
    ...table(
      a.slice(start, a.length - end),
      b.slice(start, b.length - end),
      same
    ),
    ...kept(a.length - end, a.length, shift),
  ];
}

/** The edit script of two lists with no common start or end, by a longest common subsequence table. */
function table<T>(
  a: readonly T[],
  b: readonly T[],
  same: (x: T, y: T) => boolean
): Step<T>[] {
  // shared[i * w + j]: how many items a[i..] and b[j..] have in common, in order
  const w = b.length + 1;
  const shared = new Uint32Array((a.length + 1) * w);
  const at = (i: number, j: number) => shared[i * w + j]!;
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      shared[i * w + j] = same(a[i]!, b[j]!)
        ? at(i + 1, j + 1) + 1
        : Math.max(at(i + 1, j), at(i, j + 1));
    }
  }
  const out: Step<T>[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length || j < b.length) {
    if (i < a.length && j < b.length && same(a[i]!, b[j]!)) {
      out.push({ op: " ", a: a[i++]!, b: b[j++]! });
    } else if (
      j === b.length ||
      (i < a.length && at(i + 1, j) >= at(i, j + 1))
    ) {
      out.push({ op: "-", a: a[i++]! });
    } else {
      out.push({ op: "+", b: b[j++]! });
    }
  }
  return out;
}

/**
 * Two versions of a plain tree as one diff tree, in a diff fence: the tidied tree after
 * the change, with each removed line where it was. Lines are compared by what they say and
 * how deep they sit, so re-drawn rails and re-padded leader dots are not changes.
 */
export function diff(before: Tree, after: Tree): string {
  const out = merge(rows(before), rows(after), (x, y) => x.key === y.key).map(
    (s) => `${s.op}${(s.b ?? s.a).text}`
  );
  return `\`\`\`diff\n${out.map((l) => `${l.trimEnd()}\n`).join("")}\`\`\`\n`;
}
