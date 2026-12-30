import { review } from "@treefy/core";
import { definitions, grep } from "@treefy/local/modules/code/code";
import { io } from "@treefy/local/shared/io";

import { misused, read, show } from "../shared/command";
import type { Command } from "../shared/command";
import { fromTop, pathAt, targetIn, topOf } from "../shared/repo";

/** Where a name of code is defined and used, as the app's peek finds them: in the working tree, or in a change as it leaves the code. */
async function symbolOf(dir: string, name: string, from?: string, of?: string) {
  const top = topOf(dir);
  const at =
    of === undefined
      ? undefined
      : {
          review: await review(io, top, await targetIn(top, of, dir)),
          side: "head" as const,
        };
  const near = from && fromTop(top, await pathAt(dir, from));
  const [{ defs, cut: missed }, { hits, cut }] = await Promise.all([
    definitions(io, top, name, near, at),
    // Words that hold the name are no use of it
    grep(top, { pattern: name, word: true, case: true, paths: [":!*.md"] }, at),
  ]);
  return {
    definitions: defs.map(({ path, lines, text }) => ({ path, lines, text })),
    uses: hits.filter(
      (h) =>
        !defs.some(
          (d) =>
            d.path === h.path && h.line >= d.lines[0] && h.line <= d.lines[1]
        )
    ),
    // More lines hold it than are listed
    ...((cut || missed) && { cut: true }),
  };
}

export const symbol: Command = {
  name: "symbol",
  does: "where a name of code is defined, and every line of code that uses it",
  use: ["symbol <name> [--from <file>] [--of <change>] [--json]"],
  more: "In code alone, never Markdown. --from puts the definitions nearest that file first. --of reads the code as a change leaves it.\n--json: definitions (path, lines, text), uses (path, line, text), and cut, true when more lines hold it than are listed.",
  async run(words, ctx) {
    const { values: v, rest } = read(words, {
      from: { type: "string" },
      of: { type: "string" },
    });
    if (!rest[0]) {
      return misused();
    }
    const found = await symbolOf(ctx.dir, rest[0], v.from, v.of);
    return show(v.json, found, () =>
      found.definitions.length || found.uses.length
        ? [
            ...found.definitions.map(
              (d) => `defined ${d.path}:${d.lines.join("-")}\n`
            ),
            ...found.uses.map(
              (u) => `used ${u.path}:${u.line}: ${u.text.trim()}\n`
            ),
            ...(found.cut
              ? ["…and more lines hold it: git grep has them\n"]
              : []),
          ].join("")
        : `Nothing here is called ${rest[0]}.\n`
    );
  },
};
