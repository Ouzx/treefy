import { readFileSync, statSync } from "node:fs";
import { dirname, isAbsolute, resolve } from "node:path";

import { idOf, titleOf, treeDoc, treesIn } from "@treefy/core";
import { io } from "@treefy/local/shared/io";
import { home } from "@treefy/local/shared/notes";

import { read } from "../shared/command";
import type { Command } from "../shared/command";
import { changeAt, fromTop, topOf } from "../shared/repo";
import { appAt, askApp, portOf } from "./app";

/**
 * The file a word names, as a path from here, from this repo's top or from its home's: that home (a submodule's or a worktree's
 * workspace) and the app's route to the file. None outside a repo, or when there is no such file.
 */
export async function fileOf(word: string) {
  // A file that is there as given belongs to the repo it sits in, wherever we are; a name is looked for from this repo's top or home
  const given = resolve(word);
  const root = await home(
    io,
    statSync(given, { throwIfNoEntry: false })?.isFile() ? dirname(given) : "."
  ).then(
    (h) => h.root,
    () => undefined
  );
  if (!root) {
    return undefined;
  }
  const at = [
    () => given,
    () => resolve(topOf("."), word),
    () => resolve(root, word),
  ]
    .map((p) => {
      try {
        return p();
      } catch {
        return "";
      }
    })
    .find((p) => p && statSync(p, { throwIfNoEntry: false })?.isFile());
  const path = at && fromTop(root, at);
  if (!path || path.startsWith("../") || isAbsolute(path)) {
    return undefined;
  }
  // A tree doc on its page in Docs, any other file in Files
  const doc =
    /\.md$/i.test(path) && treeDoc(readFileSync(at, "utf-8")) !== undefined;
  return {
    root,
    route: `${doc ? "docs?doc=" : "files?file="}${encodeURIComponent(path)}`,
  };
}

/**
 * The change a tree's name points at: `review`, the one treefy review reads here, or `review <branch | worktree | commit>`, as it
 * reads that word. Its home and the app's route to its review; none for any other name, or a word that names no change.
 */
export async function changeOf(name: string) {
  const word = /^review(?:\s+(\S+))?$/.exec(name);
  const at = word && (await changeAt(".", word[1]).catch(() => undefined));
  return at
    ? {
        root: at.root,
        route: `review?entry=${encodeURIComponent(idOf(at.target))}`,
      }
    : undefined;
}

export const draw: Command = {
  name: "draw",
  does: "a tree on a page of its own in the app, or the file or change it names",
  use: ["draw [<file>] [--port <n>]"],
  more: "A file of a repo opens in the app. Else the trees in a file from elsewhere, or on stdin, are drawn; a lone one that came in opens the file its fence names, or the change it names as review.",
  async run(words, ctx) {
    const {
      values,
      rest: [file],
    } = read(words, { port: { type: "string" } });
    const given = file === undefined ? undefined : await fileOf(file);
    const text = given
      ? ""
      : file === undefined
        ? await ctx.stdin()
        : readFileSync(file, "utf-8");
    const trees = treesIn(text);
    // A name that points at nothing draws the tree
    const name =
      file === undefined && trees.length === 1 ? titleOf(trees[0]!) : undefined;
    const at =
      name === undefined
        ? given
        : ((await changeOf(name)) ?? (await fileOf(name)));
    if (!(at || trees.length)) {
      throw new Error(
        "no tree in it: a tree's lines start with ├── or └──, fenced or not"
      );
    }
    const port = portOf(values.port);
    if (at) {
      const { url } = await appAt(port, at.root, true, at.route);
      return `${url}#${at.route}\n`;
    }
    // A plain tree: given to the app, served with no repo when none runs, and shown on a page of its own
    const app = await appAt(port, undefined, false);
    const drawn = await askApp(app.port, "draw", { text });
    if (!drawn.ok) {
      throw new Error(((await drawn.json()) as { error: string }).error);
    }
    const { id } = (await drawn.json()) as { id: string };
    await askApp(app.port, "open", { route: `draw?id=${id}` });
    return `${app.url}#draw?id=${id}\n`;
  },
};
