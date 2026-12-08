import type { EngineInterface } from "claude-code";

import { isTest } from "../packages/core/src";

// The guard: an agent's first edit of a file gets the tree-doc nodes that name it, and its stop is held once while the change it
// made has open flags. Both ask the installed treefy, so the guard and the CLI agree on one version; with none, the guard says nothing.

/** Runs the installed treefy with the words after it: on the PATH or where its installer puts it; exit 127 when there's none. */
export const TREEFY = `for t in treefy "$HOME/.local/bin/treefy"; do
  if command -v "$t" >/dev/null 2>&1; then exec "$t" "$@"; fi
done
exit 127`;

/** What treefy prints in a folder, or nothing when it isn't there or fails. */
async function treefy($: EngineInterface, cwd: string, ...words: string[]) {
  const ran = await $.process
    .run(["sh", "-c", TREEFY, "treefy", ...words], { cwd })
    .catch(() => undefined);
  return ran?.exitCode === 0 ? ran.stdout : undefined;
}

/**
 * What the first edit of a file hands over: the tree-doc nodes that name it, as `treefy docs <file>` lists them, to read and update in
 * the same change, and a word on doubts when one is must-read; where none does, a nudge to name it in its flow (Markdown and tests
 * need no node). And its repo's top folder, for the stop to check, when that repo has tree docs. Outside a repo, nothing.
 */
export async function handOver(
  $: EngineInterface,
  edited: string
): Promise<{ root?: string; note?: string }> {
  // Windows paths use \, git and the folder math here use /
  const file = edited.replaceAll("\\", "/");
  // The nearest folder there is: a Write makes the folders it needs
  let dir = file;
  do {
    dir = dir.slice(0, dir.lastIndexOf("/"));
  } while (dir && !(await $.fs.exists(dir)));
  const top = await $.process
    .run([
      "git",
      "-C",
      dir || "/",
      "rev-parse",
      "--show-toplevel",
      "--show-prefix",
    ])
    .catch(() => undefined);
  if (top?.exitCode !== 0) {
    return {};
  }
  const [root = "", prefix = ""] = top.stdout.split("\n");
  const path = `${prefix}${file.slice(dir.length + 1)}`;
  const named = await treefy($, root, "docs", path);
  if (named?.trim()) {
    const must = named.includes(", must read\n")
      ? [
          "Some are must-read: the person reads their changes first, one at a time. Where you guess there, say so with treefy doubt <file>:<first>[-<last>] <why>.",
        ]
      : [];
    return {
      root,
      note: [
        `treefy: tree docs in ${root} name ${path}. Read them before you change it further, and update their nodes and sections in the same change:`,
        named.trimEnd(),
        ...must,
      ].join("\n"),
    };
  }
  // No tree docs at all: treefy isn't set up in this repo, and there's nothing to keep true
  if (!(await treefy($, root, "docs"))?.trim()) {
    return {};
  }
  return {
    root,
    ...(!/\.md$/i.test(path) &&
      !isTest(path) && {
        note: `treefy: no tree-doc node in ${root} names ${path}. If it belongs to a flow, name it in that flow's tree doc.`,
      }),
  };
}

/**
 * The open flags of the change in a repo, as `treefy review` reads it with no word (the branch's own commits, else the uncommitted
 * changes): `treefy check` on an empty body lists each one unanswered, a line each, whatever the size of the change's diff.
 */
export async function flagsOf($: EngineInterface, root: string) {
  const ran = await $.process
    .run(["sh", "-c", TREEFY, "treefy", "check", "/dev/null"], { cwd: root })
    .catch(() => undefined);
  if (
    ran?.exitCode !== 1 ||
    !ran.stderr.includes(" leaves these flags unanswered")
  ) {
    return [];
  }
  return ran.stderr
    .split("\n")
    .slice(1)
    .flatMap((l) => (l.startsWith("- ") ? [l.slice(2)] : []));
}

/** What open flags ask of the agent before it stops. */
export const flagsAsk = (root: string, flags: string[]) =>
  [
    `treefy: the change in ${root} has open flags. Fix the docs or the code each one points at, or answer it in the PR body as "- <flag> → <answer>":`,
    ...flags.map((f) => `- ${f}`),
  ].join("\n");
