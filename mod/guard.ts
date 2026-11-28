import type { EngineInterface } from "claude-code";

import {
  docsNaming,
  home,
  idOf,
  isTest,
  review,
  targetOf,
} from "../packages/core/src";
import { ioOf } from "./pane";

/**
 * What the first edit of a file hands over: the tree-doc nodes that name it, as `treefy docs <file>` lists them, to read
 * and update in the same change; where none does, a nudge to name it in its flow (Markdown and tests need no node). And
 * its repo's top folder, for the stop to check, when that repo has tree docs. Outside a repo, git fails, and so does this.
 */
export async function handOver(
  $: EngineInterface,
  file: string
): Promise<{ root?: string; note?: string }> {
  const io = ioOf($);
  // The nearest folder there is: a Write makes the folders it needs
  let dir = file;
  do {
    dir = dir.slice(0, dir.lastIndexOf("/"));
  } while (dir && !(await $.fs.exists(dir)));
  const [root = "", prefix = ""] = (
    await io.git([
      "-C",
      dir || "/",
      "rev-parse",
      "--show-toplevel",
      "--show-prefix",
    ])
  ).split("\n");
  const path = `${prefix}${file.slice(dir.length + 1)}`;
  const named = await docsNaming(io, root, [path]);
  if (named.length) {
    const list = named.flatMap((d) => [
      `${d.path}: ${d.title}`,
      ...d.nodes.map((n) => `- ${n.label} (${n.refs.join(", ")})`),
    ]);
    const head = `treefy: tree docs in ${root} name ${path}. Read them before you change it further, and update their nodes and sections in the same change:`;
    return { root, note: [head, ...list].join("\n") };
  }
  if (!(await docsNaming(io, root, [])).length) {
    return {};
  }
  const nudge = `treefy: no tree-doc node in ${root} names ${path}. If it belongs to a flow, name it in that flow's tree doc.`;
  return {
    root,
    ...(!/\.md$/i.test(path) && !isTest(path) && { note: nudge }),
  };
}

/**
 * What a repo's change still asks before a stop, reviewed as `treefy review` reviews it with no word: its open flags, and,
 * on a branch other than the default one (origin's, else main), a tour when none is saved for it and it holds a change: none of
 * an empty one, as a branch whose work was pushed to main reads.
 */
export async function asks(
  $: EngineInterface,
  root: string
): Promise<string[]> {
  const io = ioOf($);
  const run = async (...args: string[]) =>
    (await io.git(["-C", root, ...args])).trim();
  const target = await targetOf(io, root);
  const { flags, files } = await review(io, root, target);
  const out: string[] = [];
  if (flags.length) {
    const head = `treefy: the change in ${root} has open flags. Fix the docs or the code each one points at, or answer it in the PR body as "- <flag> → <answer>":`;
    out.push([head, ...flags.map((f) => `- ${f.text}`)].join("\n"));
  }
  const branch = await run("symbolic-ref", "-q", "--short", "HEAD");
  const main =
    (await run("symbolic-ref", "-q", "refs/remotes/origin/HEAD")).replace(
      /^refs\/remotes\/origin\//,
      ""
    ) || "main";
  // Tours are kept by the entry's id, encoded as the file's name (apps/local/notes.ts)
  const saved = async () =>
    $.fs.exists(
      `${(await home(io, root)).store}/tours/${encodeURIComponent(idOf(target))}.json`
    );
  if (branch && branch !== main && files.length && !(await saved())) {
    out.push(
      `treefy: no tour is saved for ${idOf(target)}. Write one for its reviewer and save it with: cd "${root}" && bun "${$.plugin.root}/apps/cli/treefy.ts" tour --write <tour.md>`
    );
  }
  return out;
}
