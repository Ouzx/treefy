import type { Tree } from "./parse";
import { rows } from "./tidy";
import type { Row } from "./tidy";

/** One step of an edit script: an item both lists keep (' '), one only the first has ('-'), or one only the second has ('+'). */
export type Step<T> =
  | { op: " "; a: T; b: T }
  | { op: "-"; a: T; b?: undefined }
  | { op: "+"; a?: undefined; b: T };

/**
 * Two lists as one edit script: the fewest items marked (a longest common subsequence), close to the fewest where two long lists differ
 * by more than REACH items; in each run of changes, removed items come first.
 */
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
  const [x, y] = [
    a.slice(start, a.length - end),
    b.slice(start, b.length - end),
  ];
  return kept(0, start, 0).concat(
    x.length * y.length > CELLS ? search(x, y, same) : table(x, y, same),
    kept(a.length - end, a.length, shift)
  );
}

/** The most cells a table has, 16 MB of them: two longer lists are compared by a search of the changes between them. */
const CELLS = 2 ** 22;
/** How many changes the search looks through at once. */
const REACH = 1000;
/** The search's place on a diagonal it doesn't reach: below 0, and so is one more. */
const NONE = -2;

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
 * The edit script of two long lists, by Myers's search: with one more change each round, the furthest in the first list each diagonal
 * (the place in it less the place in the second) gets. Lists that differ little cost little, however long. After REACH changes it
 * keeps the way to the furthest place it got and goes on from there.
 */
function search<T>(
  a: readonly T[],
  b: readonly T[],
  same: (x: T, y: T) => boolean
): Step<T>[] {
  const out: Step<T>[] = [];
  for (let i = 0, j = 0; i < a.length || j < b.length;) {
    const [n, m] = [a.length - i, b.length - j];
    /** Each round's furthest places, the diagonal -d first; below 0 where a diagonal isn't reached. */
    const rounds: Int32Array[] = [];
    const at = (d: number, k: number) =>
      k >= -d && k <= d ? rounds[d]![k + d]! : NONE;
    /** Where a round comes onto a diagonal past an item of the first list, removed; or past one of the second, added. */
    const removed = (d: number, k: number) => {
      const x = at(d - 1, k - 1) + 1;
      return x <= n ? x : NONE;
    };
    const added = (d: number, k: number) => {
      const x = at(d - 1, k + 1);
      return x - k <= m ? x : NONE;
    };
    const onto = (d: number, k: number) =>
      d ? Math.max(removed(d, k), added(d, k)) : 0;
    let best = { d: 0, k: 0, sum: -1 };
    for (let d = 0; d <= REACH && best.sum < n + m; d++) {
      const round = new Int32Array(2 * d + 1).fill(NONE);
      rounds.push(round);
      for (let k = -d; k <= d; k += 2) {
        let x = onto(d, k);
        while (x >= 0 && x < n && x - k < m && same(a[i + x]!, b[j + x - k]!)) {
          x++;
        }
        round[k + d] = x;
        if (x >= 0 && 2 * x - k > best.sum) {
          best = { d, k, sum: 2 * x - k };
        }
      }
    }
    // The way there, walked back
    const way: Step<T>[] = [];
    let { k } = best;
    let x = (best.sum + k) / 2;
    const end = [x, x - k] as const;
    for (let d = best.d; d >= 0; d--) {
      for (const start = onto(d, k); x > start; x--) {
        way.push({ op: " ", a: a[i + x - 1]!, b: b[j + x - k - 1]! });
      }
      if (d && x === removed(d, k)) {
        way.push({ op: "-", a: a[i + x - 1]! });
        [x, k] = [x - 1, k - 1];
      } else if (d) {
        way.push({ op: "+", b: b[j + x - k - 1]! });
        k++;
      }
    }
    for (const step of way.reverse()) {
      out.push(step);
    }
    [i, j] = [i + end[0], j + end[1]];
  }
  return removedFirst(out);
}

/** An edit script with the removed items of each run of changes before its added ones. */
export function removedFirst<T>(steps: Step<T>[]): Step<T>[] {
  const out: Step<T>[] = [];
  let added: Step<T>[] = [];
  for (const s of steps) {
    if (s.op === "+") {
      added.push(s);
      continue;
    }
    if (s.op === " ") {
      for (const x of added) {
        out.push(x);
      }
      added = [];
    }
    out.push(s);
  }
  return out.concat(added);
}

/** Two versions of a plain tree, line by line: compared by what they say and how deep they sit, so re-drawn rails and re-padded leader dots are not changes. */
export const treeSteps = (before: Tree, after: Tree): Step<Row>[] =>
  merge(rows(before), rows(after), (x, y) => x.key === y.key);
/** Those lines as one diff tree, in a diff fence: the tidied tree after the change, with each removed line where it was. */
export const drawSteps = (steps: readonly Step<Row>[]) =>
  `\`\`\`diff\n${steps
    .map((s) => `${`${s.op}${(s.b ?? s.a).text}`.trimEnd()}\n`)
    .join("")}\`\`\`\n`;
/** Two versions of a plain tree as one diff tree. */
export const diff = (before: Tree, after: Tree): string =>
  drawSteps(treeSteps(before, after));
