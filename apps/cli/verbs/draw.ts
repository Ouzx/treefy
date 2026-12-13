import { readFileSync, statSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve, sep } from "node:path";

import { idOf, treeDoc } from "@treefy/core";
import { io } from "@treefy/local/shared/io";
import { home } from "@treefy/local/shared/notes";

import { targetIn, topOf } from "../shared/repo";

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
  const path = at && relative(root, at).split(sep).join("/");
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
  const root =
    word &&
    (await home(io, ".").then(
      (h) => h.root,
      () => undefined
    ));
  const target =
    root && (await targetIn(topOf("."), word[1]).catch(() => undefined));
  return target
    ? {
        root,
        route: `review?entry=${encodeURIComponent(idOf(target))}`,
      }
    : undefined;
}
