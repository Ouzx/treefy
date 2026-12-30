/**
 * Changes of whitespace alone, which ⇧V hides; moved lines read as GitHub shows them, removed and added, with nothing of their own.
 * Hidden is not read, so only space that can't matter counts, and what's in doubt is a change.
 */

/** Files whose language takes a line's indentation, a blank line and a longer run of spaces for nothing. Python, YAML, Markdown and any other's may mean something. */
const FREE =
  /\.([cm]?[jt]sx?|json[c5]?|java|kts?|go|rs|c|cc|cpp|cxx|h|hh|hpp|hxx|cs|swift|dart|s?css|less)$/i;
/** What may hold a text over several lines, whose every space counts, or joins a line to the next. */
const DOUBT = /`|"""|'''|\\[ \t\r]*$/;

/** Whether a hunk's lines may be a text's, or a line go on in the next: a quote that doesn't close on its line says so too. */
const doubtful = (lines: readonly string[]) =>
  lines.some(
    (l) => l[0] !== "\\" && (DOUBT.test(l) || l.split('"').length % 2 === 0)
  );

/** A line without the space that says nothing: at its ends, and each run of it as one before its first quote or slash. */
const bare = (line: string) => {
  // By hand, as a pattern for the end would try each run of spaces within it from every place
  let end = line.length;
  while (end > 1 && " \t\r".includes(line[end - 1]!)) {
    end--;
  }
  const own = line.slice(1, end).replace(/^[ \t]+/, "");
  const code = own.search(/["'/]/);
  const text = code === -1 ? own.length : code;
  return own.slice(0, text).replaceAll(/[ \t]+/g, " ") + own.slice(text);
};

/** Whether a hunk's changes only move whitespace: its lines before and after, those around it too, the same in the same order but for that and blank ones. */
export function spaceOnly(lines: readonly string[], path: string) {
  if (
    !FREE.test(path) ||
    !lines.some((l) => l[0] === "-" || l[0] === "+") ||
    doubtful(lines)
  ) {
    return false;
  }
  const side = (other: string) =>
    lines.flatMap((l) =>
      l[0] === other || l[0] === "\\" ? [] : bare(l) || []
    );
  const [before, after] = [side("+"), side("-")];
  return (
    before.length === after.length && before.every((l, i) => l === after[i])
  );
}

/**
 * The lines of a hunk that only moved whitespace: in a run of removed lines and the added ones after it, paired in order as words
 * are, each added line that is its removed one but for whitespace, by its place in the hunk's lines, with its removed one's.
 */
export function respaced(
  lines: readonly string[],
  path: string
): Map<number, number> {
  const out = new Map<number, number>();
  if (!FREE.test(path) || doubtful(lines)) {
    return out;
  }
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
      if (bare(lines[i + n]!) === bare(lines[j + n]!)) {
        out.set(j + n, i + n);
      }
    }
    i = k;
  }
  return out;
}
