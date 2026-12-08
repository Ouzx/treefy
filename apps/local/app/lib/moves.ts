/** Changes of whitespace alone, which ⇧V hides; moved lines read as GitHub shows them, removed and added, with nothing of their own. */

const bare = (lines: readonly string[]) =>
  lines.join("").replaceAll(/\s+/g, "");

/** Whether a hunk's changes only move whitespace: its removed lines and its added ones the same once it's gone. */
export function spaceOnly(lines: readonly string[]) {
  const [removed, added] = [
    lines.filter((l) => l[0] === "-").map((l) => l.slice(1)),
    lines.filter((l) => l[0] === "+").map((l) => l.slice(1)),
  ];
  return removed.length + added.length > 0 && bare(removed) === bare(added);
}

/**
 * The lines of a hunk that only moved whitespace: in a run of removed lines and the added ones after it, paired in order as words
 * are, each added line that is its removed one but for whitespace, by its place in the hunk's lines, with its removed one's.
 */
export function respaced(lines: readonly string[]): Map<number, number> {
  const out = new Map<number, number>();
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
      if (bare([lines[i + n]!.slice(1)]) === bare([lines[j + n]!.slice(1)])) {
        out.set(j + n, i + n);
      }
    }
    i = k;
  }
  return out;
}
