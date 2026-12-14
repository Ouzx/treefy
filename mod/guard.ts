import type { EngineInterface } from "claude-code";

import { home, isTest, treeDoc } from "../packages/core/src";

// The guard: an agent's edit of a tree doc or the store is refused, read by the core here; its first edit of any other file gets the
// tree-doc nodes that name it, and its stop is held once while the change it made has open flags. Those two ask the installed treefy,
// so the guard and the CLI agree on one version; with none, they say nothing.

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

/** The nearest folder there is around a file, "" for the top: a Write makes the folders it needs. */
async function nearest($: EngineInterface, file: string) {
  let dir = file;
  do {
    dir = dir.slice(0, dir.lastIndexOf("/"));
  } while (dir && !(await $.fs.exists(dir)));
  return dir;
}

/** The first treefy with every verb a refusal names (doc edit --title, section set's root words): an older one, or none, refuses nothing. */
const VERBS = [0, 25, 0];

/** Whether the installed treefy, asked in a folder, has those verbs. */
async function hasVerbs($: EngineInterface, cwd: string) {
  const v = (await treefy($, cwd, "--version"))?.trim().split(".").map(Number);
  if (v?.length !== 3 || v.some(Number.isNaN)) {
    return false;
  }
  const i = v.findIndex((n, k) => n !== VERBS[k]);
  return i === -1 || v[i]! > VERBS[i]!;
}

/**
 * Why an agent's edit of a file is refused before it runs, or nothing: a tree doc (a Markdown file that reads as one, or a Write
 * whose new text does) is written through treefy's doc verbs, a file in the store (.git/treefy/ of the outermost repo, the core's
 * `home`) through its notes, tour, prereview and doubt. Anything else passes.
 */
export async function refusal(
  $: EngineInterface,
  edited: string,
  written?: string
) {
  const no = await refused($, edited, written);
  return no &&
    (await hasVerbs($, (await nearest($, edited.replaceAll("\\", "/"))) || "/"))
    ? no
    : undefined;
}

/** What refusal says, before it asks whether the installed treefy has the verbs it names. */
async function refused($: EngineInterface, edited: string, written?: string) {
  const file = edited.replaceAll("\\", "/");
  if (
    /\.md$/i.test(file) &&
    ((written !== undefined && treeDoc(written)) ||
      treeDoc((await $.fs.read(file).catch(() => undefined)) ?? ""))
  ) {
    return `treefy: ${file} is a tree doc, written through treefy, not as a file: its tree with treefy doc edit ${file} (the tree on stdin; --title <title> for its title), a node's section with treefy section set ${file}#<label> (the words on stdin; no label for the root's words), a new doc with treefy doc add <path> <title>; or treefy's MCP tools doc and section.`;
  }
  // The store is a folder named treefy: a path with none is never in it, and asks git nothing
  if (!file.includes("/treefy/")) {
    return undefined;
  }
  const git = async (args: string[]) => {
    const ran = await $.process.run(["git", ...args]);
    if (ran.exitCode > 1) {
      throw new Error(ran.stderr);
    }
    return ran.stdout;
  };
  const { store } = await home({ git }, (await nearest($, file)) || "/");
  return file.startsWith(`${store}/`)
    ? `treefy: ${file} is in treefy's store, which only treefy writes: use treefy notes, tour, prereview and doubt instead.`
    : undefined;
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
  const dir = await nearest($, file);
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

/**
 * The open notes the person left for the agent in the treefy app, handed over as a session starts in a repo with treefy's store: as
 * the installed `treefy notes` prints them, which marks them read; none open, no store or no treefy, nothing (ADR-115).
 */
export async function notesAtStart($: EngineInterface, cwd: string) {
  const git = async (args: string[]) => {
    const ran = await $.process.run(["git", ...args]);
    if (ran.exitCode > 1) {
      throw new Error(ran.stderr);
    }
    return ran.stdout;
  };
  const store = await home({ git }, cwd).then(
    (h) => h.store,
    () => undefined
  );
  if (!store || !(await $.fs.exists(store))) {
    return undefined;
  }
  let open = 0;
  try {
    open = (
      JSON.parse((await treefy($, cwd, "notes", "--json")) ?? "[]") as unknown[]
    ).length;
  } catch {}
  const text = open ? await treefy($, cwd, "notes") : undefined;
  return text?.trim()
    ? `treefy: the person left you open notes in the treefy app's review session; act on them as they ask:\n${text.trimEnd()}`
    : undefined;
}

/** What open flags ask of the agent before it stops. */
export const flagsAsk = (root: string, flags: string[]) =>
  [
    `treefy: the change in ${root} has open flags. Fix the docs or the code each one points at, or answer it in the PR body as "- <flag> → <answer>":`,
    ...flags.map((f) => `- ${f}`),
  ].join("\n");
