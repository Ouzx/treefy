import { resolve } from "node:path";

import { docsNaming } from "@treefy/core";
import { io } from "@treefy/local/shared/io";

import { docsMarkdown } from "../shared/body";
import { read, show } from "../shared/command";
import type { Command } from "../shared/command";
import { fromTop, topOf } from "../shared/repo";

/** The tree docs in the repo around a folder; given files, only the docs whose nodes name one, each with those nodes and the references that name them. */
export const docs: Command = {
  name: "docs",
  does: "every tree doc; given files, the docs and nodes that name them, to read before you change them",
  use: ["docs [<file>...] [--json]"],
  async run(words, ctx) {
    const { values, rest } = read(words, {}, Infinity);
    const top = topOf(ctx.dir);
    const found = await docsNaming(
      io,
      top,
      rest.map((p) => fromTop(top, resolve(ctx.dir, p)))
    );
    return show(values.json, found, () => docsMarkdown(found));
  },
};
