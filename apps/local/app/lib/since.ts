/** A line of a hunk compared then and now: the same, gone since, or new since; `base` when it's a line around the change, which moves only with the base (a rebase). */
export interface Since {
  kind: "same" | "gone" | "new";
  line: string;
  base: boolean;
}

/** How many lines two lists share in order: the usual table, from the end. */
function table(a: readonly string[], b: readonly string[]) {
  const len = Array.from({ length: a.length + 1 }, () =>
    new Array<number>(b.length + 1).fill(0)
  );
  for (let i = a.length - 1; i >= 0; i--) {
    for (let j = b.length - 1; j >= 0; j--) {
      len[i]![j] =
        a[i] === b[j]
          ? len[i + 1]![j + 1]! + 1
          : Math.max(len[i + 1]![j]!, len[i]![j + 1]!);
    }
  }
  return len;
}

/**
 * What changed in a hunk since you reviewed it: its lines then and now, compared line by line, marks included, each line the same,
 * gone or new. A line around the change (' ') that differs came with the base, as a rebase brings it; the rest are the change's own.
 */
export function since(
  then: readonly string[],
  now: readonly string[]
): Since[] {
  const len = table(then, now);
  const out: Since[] = [];
  let [i, j] = [0, 0];
  while (i < then.length || j < now.length) {
    if (i < then.length && j < now.length && then[i] === now[j]) {
      out.push({ kind: "same", line: now[j++]!, base: (i++, false) });
    } else if (
      j >= now.length ||
      (i < then.length && len[i + 1]![j]! >= len[i]![j + 1]!)
    ) {
      out.push({ kind: "gone", line: then[i]!, base: then[i++]![0] === " " });
    } else {
      out.push({ kind: "new", line: now[j]!, base: now[j++]![0] === " " });
    }
  }
  return out;
}

/**
 * The earlier version of a hunk you reviewed, of the hunks reviewed in its file: the one sharing most of its lines after the change,
 * half of them at least, the newest on a tie.
 */
export function lastReviewed<T extends { lines: string[]; at: string }>(
  now: readonly string[],
  reviewed: readonly T[]
): T | undefined {
  const after = (lines: readonly string[]) => lines.filter((l) => l[0] !== "-");
  const mine = after(now);
  let best: { r: T; shared: number } | undefined;
  for (const r of reviewed) {
    const theirs = after(r.lines);
    const shared = table(theirs, mine)[0]![0]!;
    if (shared * 2 < Math.max(theirs.length, mine.length) || !shared) {
      continue;
    }
    if (
      !best ||
      shared > best.shared ||
      (shared === best.shared && r.at > best.r.at)
    ) {
      best = { r, shared };
    }
  }
  return best?.r;
}
