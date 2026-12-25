import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";

import { blocks, diff, isTree, parse, tidy } from "@treefy/core";

import { misused } from "../shared/command";
import type { Command } from "../shared/command";
import { git } from "../shared/repo";

/** The trees a file holds, tidied: each fenced block that holds one, as CommonMark cuts them, or the whole file when it has no fence. */
export const trees = (path: string, dir = ".") => {
  const file = resolve(dir, path);
  const text = existsSync(file)
    ? readFileSync(file, "utf-8")
    : git("-C", dir, "show", "--end-of-options", path); // a path, or <rev>:<path>
  const fenced = blocks(text).flatMap((block) =>
    block.code === undefined ? [] : [block.code]
  );
  return (fenced.length ? fenced : [text])
    .filter(isTree)
    .map((block) => tidy(parse(block)));
};

/**
 * A diff block for each tree that changed, in the order of the version after: trees both versions hold
 * are left out, the rest pair up by their root line, then in order; what is left was added or removed.
 */
export function compare(before: string[], after: string[]) {
  const left = before.filter((tree) => !after.includes(tree));
  const right = after.filter((tree) => !before.includes(tree));
  const root = (tree: string) =>
    tree.split("\n").find((line) => !line.startsWith("Legend:"));
  const pairs = right.map((tree): [string | undefined, string] => {
    const i = left.findIndex((old) => root(old) === root(tree));
    return [i === -1 ? undefined : left.splice(i, 1)[0], tree];
  });
  for (const pair of pairs) {
    pair[0] ??= left.shift();
  }
  return [...pairs, ...left.map((old) => [old, ""])]
    .map(([a, b]) => diff(parse(a ?? ""), parse(b ?? "")))
    .join("\n");
}

export const diffCommand: Command = {
  name: "diff",
  does: "how a tree changed, as a diff tree: two files, or two versions of one",
  use: ["diff <before> <after>"],
  more: "Each is a file, or <rev>:<path>.",
  async run(words, ctx) {
    const [before, after] = words;
    return before && after && words.length === 2
      ? compare(trees(before, ctx.dir), trees(after, ctx.dir))
      : misused();
  },
};
