/** A changed stretch of a line, as [from, to) character offsets. */
export type Range = [number, number];

const WORD = /\s+|\w+|[^\w\s]/gu;

/**
 * The words two versions of a line differ by, as ranges on each side: the tokens (words, spaces, single marks) outside their longest
 * common run, neighbours merged. Undefined when they share under 40% of the longer line, too unlike to compare word by word.
 */
export function diffWords(
  a: string,
  b: string
): [Range[], Range[]] | undefined {
  const x = [...a.matchAll(WORD)];
  const y = [...b.matchAll(WORD)];
  if (x.length * y.length > 40_000) {
    return undefined;
  }
  // The longest common run of tokens, by the usual table from the end
  const len = Array.from({ length: x.length + 1 }, () =>
    new Array<number>(y.length + 1).fill(0)
  );
  for (let i = x.length - 1; i >= 0; i--) {
    for (let j = y.length - 1; j >= 0; j--) {
      len[i]![j] =
        x[i]![0] === y[j]![0]
          ? len[i + 1]![j + 1]! + 1
          : Math.max(len[i + 1]![j]!, len[i]![j + 1]!);
    }
  }
  const keepX = new Set<number>();
  const keepY = new Set<number>();
  let same = 0;
  for (let i = 0, j = 0; i < x.length && j < y.length;) {
    if (x[i]![0] === y[j]![0]) {
      (keepX.add(i), keepY.add(j), (same += x[i]![0].length), i++, j++);
    } else if (len[i + 1]![j]! >= len[i]![j + 1]!) {
      i++;
    } else {
      j++;
    }
  }
  if (same < 0.4 * Math.max(a.length, b.length)) {
    return undefined;
  }
  const ranges = (list: RegExpExecArray[], keep: Set<number>) =>
    list.reduce<Range[]>((out, m, k) => {
      if (keep.has(k)) {
        return out;
      }
      const last = out.at(-1);
      if (last && last[1] === m.index) {
        last[1] = m.index + m[0].length;
      } else {
        out.push([m.index, m.index + m[0].length]);
      }
      return out;
    }, []);
  return [ranges(x, keepX), ranges(y, keepY)];
}

/**
 * Which lines of a hunk to mark word by word, and where: a run of removed lines pairs with the run of added lines right after it, line by
 * line; a line left over, or too unlike its pair, keeps none. Lines are a hunk's, each with its mark first.
 */
export function wordMarks(lines: readonly string[]): Map<number, Range[]> {
  const out = new Map<number, Range[]>();
  for (let i = 0; i < lines.length;) {
    if (lines[i]![0] !== "-") {
      i++;
      continue;
    }
    let j = i;
    while (j < lines.length && lines[j]![0] === "-") {
      j++;
    }
    let k = j;
    while (k < lines.length && lines[k]![0] === "+") {
      k++;
    }
    for (let n = 0; n < Math.min(j - i, k - j); n++) {
      const d = diffWords(lines[i + n]!.slice(1), lines[j + n]!.slice(1));
      if (d?.[0].length) {
        out.set(i + n, d[0]);
      }
      if (d?.[1].length) {
        out.set(j + n, d[1]);
      }
    }
    i = k;
  }
  return out;
}
