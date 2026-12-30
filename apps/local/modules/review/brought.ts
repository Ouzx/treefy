import type { FileChange } from "@treefy/core";

/** A file's changed lines as drawn, git's no-newline notes left out: its runs of lines added or taken out, each with the place of its first. */
function runsOf(f: FileChange | undefined) {
  const runs: { at: number; lines: string[] }[] = [];
  let at = 0;
  for (const h of f?.hunks ?? []) {
    let on = false;
    for (const l of h.lines.filter((x) => x[0] !== "\\")) {
      const changed = l[0] !== " ";
      if (changed && !on) {
        runs.push({ at, lines: [] });
      }
      if (changed) {
        runs.at(-1)!.lines.push(l);
      }
      on = changed;
      at++;
    }
  }
  return runs;
}

/**
 * Of what changed in a branch's files between two of its heads, the lines that came with its base (`base`, what changed there), by
 * file, each by its place among the file's lines: a run of changed lines whole, as the base's change of that file has it. One line of
 * your agent's that only reads like one of the base's elsewhere, as a lone `}`, is its own; and where more read like one of the base's than the base has, which are its can't be told, and none is.
 */
export function brought(
  files: readonly FileChange[],
  base: readonly FileChange[]
): Record<string, number[]> {
  const text = (lines: string[]) => `\n${lines.join("\n")}\n`;
  return Object.fromEntries(
    files.flatMap((f) => {
      const theirs = runsOf(base.find((x) => x.path === f.path)).map((r) =>
        text(r.lines)
      );
      const runs = Map.groupBy(runsOf(f), (r) => text(r.lines));
      const its = [...runs].flatMap(([run, all]) => {
        const has = theirs.reduce(
          (n, t) =>
            n +
            (all[0]!.lines.length > 1 ? t.split(run).length - 1 : +(t === run)),
          0
        );
        return all.length <= has ? all : [];
      });
      return its.length
        ? [
            [
              f.path,
              its
                .flatMap((r) => r.lines.map((_, i) => r.at + i))
                .sort((a, b) => a - b),
            ],
          ]
        : [];
    })
  );
}
