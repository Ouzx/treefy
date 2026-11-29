import type { EngineInterface } from "claude-code";

import {
  docsNaming,
  home,
  idOf,
  isTest,
  review,
  targetOf,
} from "../packages/core/src";
import { ioOf } from "./io";

/**
 * What the first edit of a file hands over: the tree-doc nodes that name it, as `treefy docs <file>` lists them, to read
 * and update in the same change; where none does, a nudge to name it in its flow (Markdown and tests need no node). And
 * its repo's top folder, for the stop to check, when that repo has tree docs; and the nodes in a line each doc, for the edit's
 * row. Outside a repo, git fails, and so does this.
 */
export async function handOver(
  $: EngineInterface,
  file: string
): Promise<{ root?: string; note?: string; nodes?: string[] }> {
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
    // Each doc once, its nodes after it: what an edit's row says it touched
    const nodes = named.map(
      (d) => `${d.path} › ${d.nodes.map((n) => n.label).join(", ")}`
    );
    return { root, note: [head, ...list].join("\n"), nodes };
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
 * Where a repo's change stands, reviewed as `treefy review` reviews it with no word: its open flags, its entry, and, on a branch
 * other than the default one (origin's, else main) that holds a change, whether a tour is saved for it; none is asked of an
 * empty change, as a branch whose work was pushed to main reads, nor of the default branch, where people commit straight to it.
 */
export async function standing(
  $: EngineInterface,
  root: string
): Promise<{ flags: string[]; entry: string; tour?: boolean }> {
  const io = ioOf($);
  const run = async (...args: string[]) =>
    (await io.git(["-C", root, ...args])).trim();
  const target = await targetOf(io, root);
  const { flags, files } = await review(io, root, target);
  const entry = idOf(target);
  const branch = await run("symbolic-ref", "-q", "--short", "HEAD");
  const main =
    (await run("symbolic-ref", "-q", "refs/remotes/origin/HEAD")).replace(
      /^refs\/remotes\/origin\//,
      ""
    ) || "main";
  const out = { flags: flags.map((f) => f.text), entry };
  if (!branch || branch === main || !files.length) {
    return out;
  }
  // Tours are kept by the entry's id, encoded as the file's name (apps/local/notes.ts)
  const tour = await $.fs.exists(
    `${(await home(io, root)).store}/tours/${encodeURIComponent(entry)}.json`
  );
  return { ...out, tour };
}

/** What open flags ask of the agent before it stops. */
export const flagsAsk = (root: string, flags: string[]) =>
  [
    `treefy: the change in ${root} has open flags. Fix the docs or the code each one points at, or answer it in the PR body as "- <flag> → <answer>":`,
    ...flags.map((f) => `- ${f}`),
  ].join("\n");

/** What a missing tour asks of the agent when its writer can't be started. */
export const tourAsk = (root: string, entry: string) =>
  `treefy: no tour is saved for ${entry}, and its writer couldn't be started. Write one for its reviewer and save it with treefy's tour tool (mcp__treefy__tour), on the repo "${root}" and the target "${entry}".`;

/** The tour writer's task: the entry, its repo, and the tool to save it with. */
export const writerTask = (root: string, entry: string) =>
  `Write the tour of ${entry} in the repo ${root} for its reviewer, and save it with mcp__treefy__tour (repo "${root}", target "${entry}").`;

/** The tour writer: a subagent the stop starts for a change with no tour, so the session it came from goes on. */
export const WRITER = {
  name: "tour-writer",
  description:
    "Writes a tour of a change for its reviewer and saves it with treefy's tour tool. treefy starts it when a branch's change has no tour.",
  prompt: [
    "You write tours: a reviewer's walk through a change, in the order its flows run, and you save each with treefy's tour tool, mcp__treefy__tour.",
    "",
    "1. Read the change with mcp__treefy__review, on the repo and target you are given: each tree doc it touches, its flags, and the nodes each hunk belongs to. Read the code and the tree docs it names where the review is not enough.",
    '2. Write the tour in Markdown: "# <title>" saying what the change does, an optional intro of why, then one "## <step title>" for each node or change worth reading, in flow order. Right under a step\'s heading, "at: <tree doc path> › <node label>" names a node and "code: <path>[:<first>-<last> | #<symbol>]" a file; both are optional, and paths are from the repo\'s top. Each step says why it is there and what to check, in a few sentences.',
    "3. Save it with mcp__treefy__tour, giving repo, target and markdown. It checks every anchor against the change and lists each problem without saving: fix them and save again.",
    "",
    "Change no file of the repo: the tour is all you write. End with the tour's title, in one line.",
  ].join("\n"),
  tools: [
    "Read",
    "Bash",
    "mcp__treefy__review",
    "mcp__treefy__docs",
    "mcp__treefy__tour",
  ],
};
