import type { EngineInterface } from "claude-code";

import { home, isTest, treeDoc } from "../packages/core/src";

// The guard: an agent's edit of a tree doc or the store is refused, read by the core here; its first edit of any other file gets the
// tree-doc nodes that name it, and its stop is held once with what's left of the change it made. Those two ask the installed treefy,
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

/** Git for the core: what it prints, its exit 1 a "no", a failure thrown. */
function gitOf($: EngineInterface) {
  return async (args: string[]) => {
    const ran = await $.process.run(["git", ...args]);
    if (ran.exitCode > 1) {
      throw new Error(ran.stderr);
    }
    return ran.stdout;
  };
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

/** Whether the installed treefy, asked in a folder, has those verbs: a pre-release (0.30.0-rc.1) by its first three numbers. */
async function hasVerbs($: EngineInterface, cwd: string) {
  const v = /^(\d+)\.(\d+)\.(\d+)/
    .exec((await treefy($, cwd, "--version"))?.trim() ?? "")
    ?.slice(1)
    .map(Number);
  if (!v) {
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

/** Where a path lands: its own real path, or its nearest folder's and the rest, with . and .. folded, as a Write makes them. */
async function landing($: EngineInterface, file: string) {
  const real = async (p: string) =>
    (
      await $.fs.stat(p, { resolve: true }).catch(() => undefined)
    )?.realPath?.replaceAll("\\", "/");
  const own = await real(file);
  if (own) {
    return own;
  }
  const dir = await nearest($, file);
  const base = (await real(dir || "/")) ?? dir;
  const out: string[] = [];
  for (const p of `${base}/${file.slice(dir.length)}`.split("/")) {
    // Its root, "" or a drive's, stays, as .. there is the root again
    if (p === ".." && out.length > 1) {
      out.pop();
    } else if (p !== ".." && p !== "." && (p || !out.length)) {
      out.push(p);
    }
  }
  return out.join("/");
}

/**
 * Whether the repo around a file uses treefy: its home has a store, or its top a root doc (index.md or docs/index.md, a tree doc).
 * Outside a repo, it doesn't.
 */
async function usesTreefy($: EngineInterface, file: string) {
  const dir = (await nearest($, file)) || "/";
  const top = await $.process
    .run(["git", "-C", dir, "rev-parse", "--show-toplevel"])
    .catch(() => undefined);
  if (top?.exitCode !== 0) {
    return false;
  }
  if (await $.fs.exists((await home({ git: gitOf($) }, dir)).store)) {
    return true;
  }
  for (const doc of ["index.md", "docs/index.md"]) {
    const at = `${top.stdout.trim()}/${doc}`;
    if (treeDoc((await $.fs.read(at).catch(() => undefined)) ?? "")) {
      return true;
    }
  }
  return false;
}

/** What refusal says, before it asks whether the installed treefy has the verbs it names. */
async function refused($: EngineInterface, edited: string, written?: string) {
  const file = edited.replaceAll("\\", "/");
  if (
    /\.md$/i.test(file) &&
    ((written !== undefined && treeDoc(written)) ||
      treeDoc((await $.fs.read(file).catch(() => undefined)) ?? "")) &&
    (await usesTreefy($, file))
  ) {
    return `treefy: ${file} is a tree doc, written through treefy, not as a file: its tree with treefy doc edit ${file} (the tree on stdin; --title <title> for its title), a node's section with treefy section set ${file}#<label> (the words on stdin; no label for the root's words), a new doc with treefy doc add <path> <title>; or treefy's MCP tools doc and section.`;
  }
  // The store is a folder named treefy: a path that lands in none is never in it, and asks git nothing
  const real = await landing($, file);
  if (!real.includes("/treefy/")) {
    return undefined;
  }
  const { store } = await home(
    { git: gitOf($) },
    (await nearest($, real)) || "/"
  );
  return real.startsWith(`${store}/`)
    ? `treefy: ${file} is in treefy's store, which only treefy writes: use treefy notes, tour, prereview and doubt instead.`
    : undefined;
}

/** The repos, by their top folder, that have tree docs, as `treefy docs` lists them: a repo keeps them, so each is asked once. */
const docful = new Set<string>();

/**
 * Whether agents write through treefy around a repo with no tree doc: its home's store holds a tour, a pre-review or a line of the
 * merge order. A store alone says only that the app opened the repo once.
 */
async function reviewed($: EngineInterface, dir: string) {
  const { store } = await home({ git: gitOf($) }, dir);
  for (const kind of ["tours", "prereviews", "lines"]) {
    if (await $.fs.exists(`${store}/${kind}`)) {
      return true;
    }
  }
  return false;
}

/**
 * What the first edit of a file hands over: the tree-doc nodes that name it, as `treefy docs <file>` lists them, to read and update in
 * the same change, and a word on doubts when one is must-read; where none does, a nudge to name it in its flow (Markdown and tests
 * need no node), or, in a repo reviewed with treefy that has no tree doc on this branch, to draw one, as its review would show empty
 * trees. And its repo's top folder, for the stop to check, when treefy is used there. Outside a repo, nothing.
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
  const code = !/\.md$/i.test(path) && !isTest(path);
  // No tree docs at all: treefy isn't set up in this repo, or not on this branch. One that has them is asked once
  if (!docful.has(root)) {
    const docs = await treefy($, root, "docs");
    if (docs === undefined || (!docs.trim() && !(await reviewed($, root)))) {
      return {};
    }
    if (!docs.trim()) {
      return {
        root,
        ...(code && {
          note: `treefy: ${root} has no tree doc on this branch, so the person's review of ${path} would show empty trees. In this same change, draw the flow it's part of, naming this code: treefy init starts the docs, treefy doc edit writes the flow.`,
        }),
      };
    }
    docful.add(root);
  }
  return {
    root,
    ...(code && {
      note: `treefy: no tree-doc node in ${root} names ${path}. If it belongs to a flow, name it in that flow's tree doc.`,
    }),
  };
}

/** A shell command that ends a piece of work: a commit, or a PR written. */
export const ENDS =
  /\bgit(?:\s+-[cC]\s+(?:"[^"]*"|'[^']*'|\S+)|\s+--?[\w-]+(?:=\S+)?)*\s+commit(?![\w-])|\bgh\s+pr\s+(?:create|edit|ready)\b/;
/** Where a command goes: each cd, and git's -C. */
const INTO = /\b(cd|git\s+-C)\s+(?:"([^"]+)"|'([^']+)'|([^\s;&|]+))/g;

/**
 * The repo a shell command run in `cwd` ended a piece of work in, by its top folder, for the stop to check: one reviewed with treefy,
 * or with tree docs. An agent that edits through the shell has no edit seen here.
 */
export async function endedIn(
  $: EngineInterface,
  command: string,
  cwd: string
) {
  const end = ENDS.exec(command);
  if (!end) {
    return undefined;
  }
  // Each cd before it, then the -C of its own git
  let dir = cwd;
  for (const m of command.slice(0, end.index + end[0].length).matchAll(INTO)) {
    const to = m[2] ?? m[3] ?? m[4]!;
    if (m[1] === "cd" || m.index >= end.index) {
      dir = /^(\/|[A-Za-z]:)/.test(to) ? to : `${dir}/${to}`;
    }
  }
  const top = await $.process
    .run(["git", "-C", dir, "rev-parse", "--show-toplevel"])
    .catch(() => undefined);
  const root = top?.exitCode === 0 ? top.stdout.trim() : "";
  return root &&
    ((await reviewed($, root)) || (await treefy($, root, "docs"))?.trim())
    ? root
    : undefined;
}

/** The lines of what's left an agent is told, at most. */
const SHOWN = 60;

/**
 * What an agent is told as it stops after a change in a repo, or nothing when nothing's left: once the change is a branch's own
 * commits, all `treefy ready` lists; before that, the open flags of what isn't committed, as a tour is asked of no half-done work.
 */
export async function leftAsk($: EngineInterface, root: string) {
  const ran = await $.process
    .run(["sh", "-c", TREEFY, "treefy", "ready"], {
      cwd: root,
      timeoutMs: 60_000,
    })
    .catch(() => undefined);
  const [head = "", ...lines] = (ran?.stdout ?? "").trimEnd().split("\n");
  const entry = /^(?:Left|Nothing left) in branch:(.+?):/.exec(head)?.[1];
  if (entry !== undefined) {
    return ran!.exitCode === 1
      ? [
          `treefy: before you say ${entry} is done, settle what treefy ready lists for it in ${root}, then run treefy ready there again. If you stop on purpose with it unfinished, tell the person so, and what is left:`,
          ...lines.slice(0, SHOWN),
          ...(lines.length > SHOWN
            ? [`…and ${lines.length - SHOWN} more: treefy ready lists them all`]
            : []),
        ].join("\n")
      : undefined;
  }
  const flags = await flagsOf($, root);
  return flags.length ? flagsAsk(root, flags) : undefined;
}

/**
 * The open flags of the change in a repo, as `treefy review` reads it with no word (the branch's own commits, else the uncommitted
 * changes): `treefy check` on an empty body lists each one unanswered, a line each, whatever the size of the change's diff.
 */
async function flagsOf($: EngineInterface, root: string) {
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
  const store = await home({ git: gitOf($) }, cwd).then(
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
const flagsAsk = (root: string, flags: string[]) =>
  [
    `treefy: the change in ${root} has open flags. Fix the docs or the code each one points at, or answer it in the PR body as "- <flag> → <answer>":`,
    ...flags.map((f) => `- ${f}`),
  ].join("\n");
