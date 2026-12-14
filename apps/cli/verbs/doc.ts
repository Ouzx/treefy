import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, isAbsolute, relative } from "node:path";

import { newDoc, review, setSection, setTitle, setTree } from "@treefy/core";
import { io } from "@treefy/local/shared/io";

import { linkedAt, topOf } from "../shared/repo";

/** The flags the doc verbs report, each with its fix; none refuses a write, as a flow can be written before its code. */
const FIX = {
  stale: "point it at what exists, or drop it",
  orphan: "rename it to a node's label, or remove it",
  unreachable: "link it from a node of a doc the root reaches",
} as const;

/** A path from a folder, as git writes one. */
const from = (top: string, path: string) =>
  relative(top, path).replaceAll("\\", "/");

/**
 * Writes a tree doc in the repo around a folder, its new text made from what it holds (nothing when it's new); a format error
 * refuses, writing nothing. Then the flags the review raises on it, each with its fix: as treefy review reads the uncommitted
 * change of the repo or worktree that holds it, run there, so a worktree under a workspace is read as its own.
 */
async function write(
  dir: string,
  path: string,
  make: (md: string | undefined) => string
) {
  const root = topOf(dir);
  const at = from(root, path);
  let text: string;
  try {
    if (at.startsWith("../") || isAbsolute(at)) {
      throw new Error(`outside the repo at ${root}`);
    }
    text = make(existsSync(path) ? readFileSync(path, "utf-8") : undefined);
  } catch (e) {
    throw new Error(`${at}: ${e instanceof Error ? e.message : e}`, {
      cause: e,
    });
  }
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, text);
  const top = topOf(dirname(path));
  const r = await review(
    io,
    top,
    { kind: "worktree", path: top },
    await linkedAt(top)
  );
  const flags = r.flags.flatMap((f) =>
    (f.kind === "stale" || f.kind === "orphan" || f.kind === "unreachable") &&
    f.doc === from(top, path)
      ? [`- ${f.text} → ${FIX[f.kind]}`]
      : []
  );
  return flags.length
    ? `${[`Wrote ${at}; the review flags it, each with its fix:`, ...flags].join("\n")}\n`
    : `Wrote ${at}.\n`;
}

/** The doc at a path, refused when there is none. */
const existing = (md: string | undefined) => {
  if (md === undefined) {
    throw new Error("no such file: treefy doc add writes a new doc");
  }
  return md;
};

/**
 * treefy doc add (`add`), with a title: a new doc. treefy doc edit: a doc's tree, and its title when one is given, or its title
 * alone with no tree. A tree is given fenced or plain and written as Tidy draws it.
 */
export const docOf = (
  dir: string,
  path: string,
  tree: string,
  title?: string,
  add = false
) =>
  write(dir, path, (md) => {
    if (add) {
      if (md !== undefined) {
        throw new Error("already there: treefy doc edit rewrites its tree");
      }
      return newDoc(title ?? "", tree);
    }
    const doc =
      title !== undefined && !tree.trim()
        ? existing(md)
        : setTree(existing(md), tree);
    return title === undefined ? doc : setTitle(doc, title);
  });

/** treefy section set: a node's section, by its label, set to the words given, or with no label the root's words; no words remove them. */
export const sectionOf = (
  dir: string,
  path: string,
  label: string,
  words: string
) => write(dir, path, (md) => setSection(existing(md), label, words));
