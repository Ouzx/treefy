import { docsNaming } from "@treefy/core";
import { io } from "@treefy/local/shared/io";

import { docsMarkdown } from "../shared/body";
import { read, show } from "../shared/command";
import type { Command } from "../shared/command";
import { fromTop, pathAt, topOf } from "../shared/repo";

/** The tree docs in the repo around a folder; given files, only the docs whose nodes name one, each with those nodes and the references that name them. */
export const docs: Command = {
  name: "docs",
  does: "every tree doc; given files, the docs and nodes that name them, to read before you change them",
  use: ["docs [<file>...] [--json]"],
  more: "--json: each doc's path and title, and given files its nodes that name one: at (the node's name), refs (how), and must, true when it's must-read.",
  async run(words, ctx) {
    const { values, rest } = read(words, {}, Infinity);
    const top = topOf(ctx.dir);
    const found = await docsNaming(
      io,
      top,
      await Promise.all(
        rest.map(async (p) => fromTop(top, await pathAt(ctx.dir, p, top)))
      )
    );
    return show(
      values.json,
      found.map(({ path, title, nodes }) => ({
        path,
        title,
        ...(rest.length > 0 && { nodes }),
      })),
      () => docsMarkdown(found)
    );
  },
};
