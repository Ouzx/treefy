import type { FileChange } from "@treefy/core";

import { body, hk } from "./derive";
import { diffWords } from "./words";
import type { Range } from "./words";

/** A line of a block the change moved: where its twin block is, whether it heads its block, and, edited on the way, the words it differs by. */
export interface Move {
  /** '+': this added line came from `file`; '-': this removed line went there. */
  dir: "+" | "-";
  file: string;
  hunk: number;
  /** The twin block's first and last line: before the change where it came from, after it where it went. */
  first: number;
  last: number;
  head: boolean;
  words?: Range[];
}

/** A line of a run of removed or added lines: its hunk, its place in the hunk's body, its line number on its side, and its text unindented. */
interface Line {
  f: FileChange;
  hunk: number;
  j: number;
  n: number;
  raw: string;
  text: string;
}

/** Blocks under this many letters and digits aren't moves: git's --color-moved holds the same. */
const ALNUM = 20;

/** Each hunk's runs of removed or added lines. */
function runs(files: readonly FileChange[], mark: "-" | "+"): Line[][] {
  const out: Line[][] = [];
  for (const f of files) {
    f.hunks.forEach((h, hunk) => {
      let [o, n] = [h.old, h.new];
      let run: Line[] = [];
      body(h.lines).forEach((l, j) => {
        const n0 = l[0] === "-" ? o++ : l[0] === "+" ? n++ : (o++, n++);
        if (l[0] === mark) {
          run.push({
            f,
            hunk,
            j,
            n: n0,
            raw: l.slice(1),
            text: l.slice(1).trim(),
          });
        } else if (run.length) {
          (out.push(run), (run = []));
        }
      });
      if (run.length) {
        out.push(run);
      }
    });
  }
  return out;
}

/**
 * The blocks a change moved, as git's --color-moved pairs them: a run of added lines that a run of removed lines in another hunk or
 * file matches, line by line, indentation aside, with 20 letters and digits at least. A line edited on the way, between lines that
 * match or last in either run, stays in its block with the words it differs by. Each line moved, by its hunk's key and its place in the hunk's body.
 */
export function moves(
  files: readonly FileChange[]
): Map<string, Map<number, Move>> {
  const index = new Map<string, { run: Line[]; k: number }[]>();
  for (const run of runs(files, "-")) {
    run.forEach(
      (l, k) =>
        l.text && index.set(l.text, [...(index.get(l.text) ?? []), { run, k }])
    );
  }
  const used = new Set<Line>();
  const out = new Map<string, Map<number, Move>>();
  const put = (l: Line, m: Move) => {
    const key = hk(l.f.path, l.hunk);
    out.set(key, (out.get(key) ?? new Map()).set(l.j, m));
  };
  for (const run of runs(files, "+")) {
    for (let k = 0; k < run.length;) {
      let best: { src: Line[]; len: number; edits: Set<number> } | undefined;
      // A line as common as a closing brace starts no block: that would compare every one with every other
      const twins = index.get(run[k]!.text) ?? [];
      for (const c of twins.length > 64 ? [] : twins) {
        // A line changed in place, in its own hunk, isn't a move
        if (c.run[0]!.f === run[0]!.f && c.run[0]!.hunk === run[0]!.hunk) {
          continue;
        }
        const edits = new Set<number>();
        let len = 0;
        while (
          k + len < run.length &&
          c.k + len < c.run.length &&
          !used.has(c.run[c.k + len]!)
        ) {
          const [x, y] = [run[k + len]!, c.run[c.k + len]!];
          const after = [run[k + len + 1], c.run[c.k + len + 1]];
          if (
            x.text !== y.text &&
            !(
              (!after[0] || !after[1] || after[0].text === after[1].text) &&
              diffWords(y.raw, x.raw)
            )
          ) {
            break;
          }
          if (x.text !== y.text) {
            edits.add(len);
          }
          len++;
        }
        if (len > (best?.len ?? 0)) {
          best = { src: c.run.slice(c.k, c.k + len), len, edits };
        }
      }
      const block = run.slice(k, k + (best?.len ?? 1));
      if (
        !best ||
        block.reduce(
          (n, l) => n + l.text.replaceAll(/[^A-Za-z0-9]/g, "").length,
          0
        ) < ALNUM
      ) {
        k++;
        continue;
      }
      const [to, from] = [block, best.src];
      to.forEach((l, i) => {
        const d = best.edits.has(i)
          ? diffWords(from[i]!.raw, l.raw)
          : undefined;
        used.add(from[i]!);
        put(l, {
          dir: "+",
          file: from[0]!.f.path,
          hunk: from[0]!.hunk,
          first: from[0]!.n,
          last: from.at(-1)!.n,
          head: i === 0,
          ...(d && { words: d[1] }),
        });
        put(from[i]!, {
          dir: "-",
          file: l.f.path,
          hunk: l.hunk,
          first: to[0]!.n,
          last: to.at(-1)!.n,
          head: i === 0,
          ...(d && { words: d[0] }),
        });
      });
      k += best.len;
    }
  }
  return out;
}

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
