import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join, relative, resolve } from "node:path";
import { parseArgs } from "node:util";

import {
  catalog,
  doubtsIn,
  idOf,
  parts,
  quiet,
  review,
  targetOf,
  titleOf,
  treesIn,
  unanswered,
} from "@treefy/core";
import { io } from "@treefy/local/shared/io";
import {
  active,
  doubts,
  home,
  markRead,
  notes,
  resolveNote,
  sessionList,
  sessions,
} from "@treefy/local/shared/notes";

import pkg from "./package.json";
import { elsewhereOf, linkedAt, prsOf, targetIn, topOf } from "./shared/repo";
import { appAt, askApp, portOf } from "./verbs/app";
import { cardOf } from "./verbs/card";
import { cleanOf, removeOf, terminal } from "./verbs/clean";
import { commitFlags } from "./verbs/commit";
import { compare, trees } from "./verbs/diff";
import { docOf, sectionOf } from "./verbs/doc";
import { docs } from "./verbs/docs";
import { doubtOf, dropOf } from "./verbs/doubt";
import { changeOf, fileOf } from "./verbs/draw";
import { files, into } from "./verbs/files";
import { initOf } from "./verbs/init";
import { linkOf } from "./verbs/link";
import { mcp } from "./verbs/mcp";
import { messageOf } from "./verbs/message";
import { nextOf, nextText } from "./verbs/next";
import { mineText, notesText } from "./verbs/notes";
import { proofOf, proofsText } from "./verbs/proof";
import { readyOf } from "./verbs/ready";
import { reviewText } from "./verbs/review";
import { taskText } from "./verbs/task";
import { tourOf } from "./verbs/tour";

const [command, ...args] = process.argv.slice(2);

/** The unanswered flags treefy check lists, at most. */

const SHOWN = 40;

/** `treefy review`'s modes; any other word names what to review. */
const mode = (arg: string) => arg === "--json" || arg === "--body";

/**
 * The PR body and the comments its flows continue in, for what a word names in the repo around here (ADR-128): its doubts, and on a
 * branch across a workspace, each other repo with a PR of its own for it left to that PR, as treefy ready reads them.
 */
async function prPartsOf(word?: string) {
  const root = topOf(".");
  const r = await review(
    io,
    root,
    await targetIn(root, word),
    await linkedAt(root)
  );
  const { store } = await home(io, root);
  const t = r.target;
  return parts(
    r,
    doubtsIn(r.files, doubts(store)),
    t.kind === "branch"
      ? elsewhereOf(
          prsOf(
            root,
            r.repos.filter((x) => x.path),
            t.name
          )
        )
      : {}
  );
}

try {
  if (command === "--version" && !args.length) {
    process.stdout.write(`${pkg.version}\n`);
  } else if (command === "diff" && args.length === 2) {
    process.stdout.write(compare(trees(args[0]!), trees(args[1]!)));
  } else if (command === "files" && (args.length === 2 || args.length === 3)) {
    const tree = files(args[0]!, args[1]!);
    if (args[2]) {
      into(args[2], tree);
    } else {
      process.stdout.write(tree);
    }
  } else if (command === "docs") {
    const top = topOf(".");
    process.stdout.write(
      await docs(
        top,
        args.map((p) => relative(top, resolve(p)).replaceAll("\\", "/"))
      )
    );
  } else if (
    command === "review" &&
    args[0] === "--comments" &&
    (args.length === 2 || args.length === 3)
  ) {
    // Each comment the PR's flows continue in, a file in the folder: their paths, none when the body holds them all
    const { comments } = await prPartsOf(args[2]);
    mkdirSync(args[1]!, { recursive: true });
    for (const [i, text] of comments.entries()) {
      const file = join(args[1]!, `flow-${i + 1}.md`);
      writeFileSync(file, text);
      process.stdout.write(`${file}\n`);
    }
  } else if (command === "review" && args.filter((a) => !mode(a)).length <= 1) {
    const word = args.find((a) => !mode(a));
    const root = topOf(".");
    const of = async () =>
      review(io, root, await targetIn(root, word), await linkedAt(root));
    if (args.includes("--json")) {
      process.stdout.write(
        `${JSON.stringify({ ...(await of()), ...(await catalog(io, root)) }, null, 2)}\n`
      );
    } else if (args.includes("--body")) {
      process.stdout.write((await prPartsOf(word)).body);
    } else {
      process.stdout.write(await reviewText(".", word));
    }
  } else if (command === "next") {
    // What to do now, in one call: the open notes, the doubts, what treefy ready lists, each with its command
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: { json: { type: "boolean" } },
    });
    if (positionals.length > 1) {
      throw new Error(`too many words: ${positionals.slice(1).join(" ")}`);
    }
    const { entry, next } = await nextOf(".", positionals[0]);
    process.stdout.write(
      values.json
        ? `${JSON.stringify({ entry, next }, null, 2)}\n`
        : nextText(entry, next)
    );
  } else if (command === "ready" && args.length <= 1) {
    const { entry, left, spare } = await readyOf(".", args[0]);
    process.stdout.write(
      `${[
        ...(left.length
          ? [`Left in ${entry}:`, ...left]
          : [
              `Nothing left in ${entry}: no open flag, its card, tour and pre-review current, no open note.`,
            ]),
        ...spare,
      ].join("\n")}\n`
    );
    if (left.length) {
      process.exitCode = 1;
    }
  } else if (
    command === "check" &&
    args[0] === "--commit" &&
    args.length === 2
  ) {
    // The commit-msg hook: what the commit holds, its flags fixed or answered in its message
    const open = await commitFlags(".", args[1]!);
    if (open.length) {
      throw new Error(
        `This commit leaves these flags neither fixed nor answered. Fix each, or answer it in the message: a "Flags answered:" paragraph, a line each naming its place (a file, or a doc › node), then ": " and why:\n${open
          .slice(0, SHOWN)
          .map((f) => `- ${quiet(f.text)}`)
          .join(
            "\n"
          )}${open.length > SHOWN ? `\n- …and ${open.length - SHOWN} more` : ""}`
      );
    }
  } else if (command === "check" && (args.length === 1 || args.length === 2)) {
    // A word names what the body is for, as review takes one: a stacked PR's commits since its own base, commit:<base>..<head>
    const root = topOf(".");
    const open = unanswered(
      await review(
        io,
        root,
        await targetIn(root, args[1]),
        await linkedAt(root)
      ),
      readFileSync(args[0]!, "utf-8")
    );
    // Forty at most: past that, it's mostly files no node explains in a folder git should ignore, and the agent's stop says so
    if (open.length) {
      const more = open.length - SHOWN;
      throw new Error(
        `${args[0]} leaves these flags unanswered; answer each as "- <flag> → <answer>":\n${open
          .slice(0, SHOWN)
          .map((f) => `- ${quiet(f.text)}`)
          .join("\n")}${
          more > 0
            ? `\n- …and ${more} more; many files no node explains often means a folder .gitignore should leave out`
            : ""
        }`
      );
    }
  } else if (command === "app") {
    const { values } = parseArgs({
      args,
      options: {
        port: { type: "string" },
        "no-open": { type: "boolean" },
        review: { type: "boolean" },
      },
    });
    // The outermost repo around here: a submodule's or a worktree's workspace, whose store the agents' notes and tours share; none
    // outside a repo, as from a menu
    const here = await home(io, ".").then(
      (h) => h.root,
      () => undefined
    );
    const port = portOf(values.port);
    // --review: the app opens at the change treefy review reads here, a branch's own commits, else the uncommitted changes
    const route =
      values.review && here
        ? `review?entry=${encodeURIComponent(idOf(await targetOf(io, topOf("."))))}`
        : undefined;
    process.stdout.write(
      `${(await appAt(port, here, !values["no-open"], route)).url}\n`
    );
  } else if (command === "draw") {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: { port: { type: "string" } },
    });
    if (positionals.length > 1) {
      throw new Error(`too many words: ${positionals.slice(1).join(" ")}`);
    }
    // A file, else what comes in: a reply's Markdown, or a tree on its own
    const text = readFileSync(positionals[0] ?? 0, "utf-8");
    const trees = treesIn(text);
    // A path opens that file in the app: the one given, else the one a lone tree's fence names, or the change it names as review;
    // a file in no repo here, or a name that points at nothing, draws the trees
    const name = trees.length === 1 ? titleOf(trees[0]!) : undefined;
    const at =
      positionals[0] === undefined
        ? name === undefined
          ? undefined
          : ((await changeOf(name)) ?? (await fileOf(name)))
        : await fileOf(positionals[0]);
    if (!(at || trees.length)) {
      throw new Error(
        "no tree in it: a tree's lines start with ├── or └──, fenced or not"
      );
    }
    const port = portOf(values.port);
    if (at) {
      const { url } = await appAt(port, at.root, true, at.route);
      process.stdout.write(`${url}#${at.route}\n`);
    } else {
      // A plain tree: given to the app, served with no repo when none runs, and shown on a page of its own
      const app = await appAt(port, undefined, false);
      const drawn = await askApp(app.port, "draw", { text });
      if (!drawn.ok) {
        throw new Error(((await drawn.json()) as { error: string }).error);
      }
      const { id } = (await drawn.json()) as { id: string };
      await askApp(app.port, "open", { route: `draw?id=${id}` });
      process.stdout.write(`${app.url}#draw?id=${id}\n`);
    }
  } else if (command === "notes") {
    const { values, positionals } = parseArgs({
      // A reply may start with a dash: parseArgs takes only --reply=<value> as one
      args: args.flatMap((x, i) =>
        args[i - 1] === "--reply"
          ? []
          : x === "--reply" && i + 1 < args.length
            ? [`--reply=${args[i + 1]}`]
            : [x]
      ),
      allowPositionals: true,
      options: {
        all: { type: "boolean" },
        json: { type: "boolean" },
        session: { type: "string" },
        sessions: { type: "boolean" },
        resolve: { type: "string" },
        reply: { type: "string" },
        mine: { type: "boolean" },
      },
    });
    if (positionals.length) {
      throw new Error(`too many words: ${positionals.join(" ")}`);
    }
    const { store } = await home(io, ".");
    if (values.resolve) {
      resolveNote(store, values.resolve, values.reply);
    } else if (values.mine) {
      process.stdout.write(await mineText("."));
    } else if (values.sessions) {
      process.stdout.write(sessionList(store));
    } else if (values.json) {
      // The session the app shows, unless another is named: the agent reads where the person left off
      const id = values.session ?? active(store);
      const open = sessions(store)
        .filter((x) => values.all || x.id === id)
        .flatMap((x) => notes(store, x.id).filter((n) => !n.resolved));
      markRead(
        store,
        sessions(store)
          .filter((x) => values.all || x.id === id)
          .map((x) => x.id)
      );
      process.stdout.write(`${JSON.stringify(open, null, 2)}\n`);
    } else {
      process.stdout.write(await notesText(".", values));
    }
  } else if (command === "tour") {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: { write: { type: "string" } },
    });
    if (positionals.length > 1) {
      throw new Error(`too many words: ${positionals.slice(1).join(" ")}`);
    }
    // A tour written prints nothing, as a command that worked; treefy mcp says it was saved. With -, it comes on stdin: no file to write first
    const out = await tourOf(
      ".",
      positionals[0],
      values.write === undefined
        ? undefined
        : readFileSync(values.write === "-" ? 0 : values.write, "utf-8")
    );
    if (values.write === undefined) {
      process.stdout.write(out);
    }
  } else if (command === "prereview") {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: { write: { type: "string" } },
    });
    if (positionals.length > 1) {
      throw new Error(`too many words: ${positionals.slice(1).join(" ")}`);
    }
    const out = await tourOf(
      ".",
      positionals[0],
      values.write === undefined
        ? undefined
        : readFileSync(values.write === "-" ? 0 : values.write, "utf-8"),
      true
    );
    if (values.write === undefined) {
      process.stdout.write(out);
    }
  } else if (command === "message") {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: { write: { type: "string" } },
    });
    if (positionals.length > 1) {
      throw new Error(`too many words: ${positionals.slice(1).join(" ")}`);
    }
    // A message written prints nothing, as a tour does; without --write, the one saved
    const out = await messageOf(
      ".",
      positionals[0],
      values.write === undefined
        ? undefined
        : readFileSync(values.write === "-" ? 0 : values.write, "utf-8")
    );
    if (values.write === undefined) {
      process.stdout.write(out);
    }
  } else if (command === "card") {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: { write: { type: "string" } },
    });
    if (positionals.length > 1) {
      throw new Error(`too many words: ${positionals.slice(1).join(" ")}`);
    }
    // A card written prints nothing, as a tour does; without --write, the one saved
    const out = await cardOf(
      ".",
      positionals[0],
      values.write === undefined
        ? undefined
        : readFileSync(values.write === "-" ? 0 : values.write, "utf-8")
    );
    if (values.write === undefined) {
      process.stdout.write(out);
    }
  } else if (command === "task") {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: { with: { type: "string" }, alone: { type: "boolean" } },
    });
    if (positionals.length > 1 || (values.with && values.alone)) {
      usage();
    }
    process.stdout.write(
      await taskText(".", positionals[0], {
        other: values.with,
        alone: values.alone,
      })
    );
  } else if (command === "proof") {
    // The words after -- are the command, as written; without it, the runs kept
    const at = args.indexOf("--");
    const [names, words] =
      at === -1 ? [args, []] : [args.slice(0, at), args.slice(at + 1)];
    if (names.length > 1 || (at !== -1 && !words.length)) {
      usage();
    }
    if (at === -1) {
      process.stdout.write(await proofsText(".", names[0]));
    } else {
      const { code, said } = await proofOf(".", words, names[0]);
      console.error(said);
      process.exitCode = code;
    }
  } else if (command === "doubt") {
    // Only a leading --drop is an option: the words after the place are why, quoted or not, whatever they look like
    const drop =
      args[0] === "--drop" ? args[1] : /^--drop=(.*)$/.exec(args[0] ?? "")?.[1];
    const [place, ...why] = drop === undefined ? args : [];
    process.stdout.write(
      drop
        ? await dropOf(".", drop)
        : await doubtOf(".", place, place && why.join(" "))
    );
  } else if (command === "link") {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: { remove: { type: "string" } },
    });
    // No words lists them; a name and a path link one; --remove alone unlinks one
    const n = positionals.length;
    if (values.remove === undefined ? n !== 0 && n !== 2 : n !== 0) {
      usage();
    }
    process.stdout.write(
      await linkOf(".", positionals[0], positionals[1], values.remove)
    );
  } else if (
    command === "doc" &&
    ((args[0] === "add" && args.length === 3) ||
      (args[0] === "edit" &&
        (args.length === 2 || (args.length === 4 && args[2] === "--title"))))
  ) {
    // The tree on stdin, fenced or plain; doc add's title writes a new doc, doc edit's sets the title, with no tree too: typed in a
    // terminal, with nothing piped in, it doesn't wait for a tree
    const add = args[0] === "add";
    const titleAlone = !add && args.length === 4 && process.stdin.isTTY;
    process.stdout.write(
      await docOf(
        ".",
        resolve(args[1]!),
        titleAlone ? "" : readFileSync(0, "utf-8"),
        add ? args[2] : args[3],
        add
      )
    );
  } else if (
    command === "section" &&
    args[0] === "set" &&
    args.length === 2 &&
    /^[^#]+#/.test(args[1]!)
  ) {
    // <path>#<label>: the path ends at the first #, as a wikilink's does, and no label is the root's words; the words on stdin
    const at = args[1]!.indexOf("#");
    process.stdout.write(
      await sectionOf(
        ".",
        resolve(args[1]!.slice(0, at)),
        args[1]!.slice(at + 1),
        readFileSync(0, "utf-8")
      )
    );
  } else if (
    (command === "clean" || command === "remove") &&
    (!args.length || (args.length === 1 && args[0] === "--yes"))
  ) {
    // remove asks on a terminal, unless --yes; with neither, it refuses
    const yes = args[0] === "--yes";
    process.stdout.write(
      command === "clean"
        ? await cleanOf(".", yes)
        : await removeOf(".", yes, process.stdin.isTTY ? terminal : undefined)
    );
  } else if (command === "init" && !args.length) {
    process.stdout.write(await initOf("."));
  } else if (command === "mcp" && !args.length) {
    await mcp();
  } else {
    usage();
  }
} catch (e) {
  console.error(`treefy: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
}

/** How to call each command, said when a call fits none of them. */
function usage(): never {
  console.error(
    [
      "usage: treefy --version",
      "       treefy diff <before> <after>",
      "       treefy files <base> <url> [<body.md>]",
      "       treefy docs [<path>...]",
      "       treefy review [<branch> | <worktree> | <commit>] [--json | --body]",
      "       treefy review --comments <folder> [<branch> | <worktree> | <commit>]   (the comments a PR's flows continue in past its body, a file each: their paths)",
      "       treefy check <body.md> [<branch> | <worktree> | <commit>]   (a stacked PR: commit:<its base>..<its head>)",
      '       treefy check --commit <message file>   (the commit-msg hook: the flags of what\'s staged, each fixed or answered under "Flags answered:")',
      "       treefy next [<branch> | <worktree> | <commit>] [--json]   (what to do now: the open notes, the doubts, what treefy ready lists, each with the command that settles it)",
      "       treefy ready [<branch> | <worktree> | <commit>]   (what's left before the change is ready to merge: open flags, its PR body's flows, its tour, pre-review and task card, the card's runs, the ✗ calls, its open notes)",
      "       treefy app [--port N] [--no-open] [--review]   (the app, on the outermost repo around here: a submodule's workspace)",
      "       treefy draw [<file>] [--port N]   (a tree on a page of its own in treefy app; a file of a repo, or the file or review a lone tree's fence names, opened in the app)",
      "       treefy notes [--session <id> | --all] [--json]   (the review session open in treefy app)",
      "       treefy notes --mine   (the open notes on every change whose card this Claude session wrote)",
      "       treefy notes --sessions",
      "       treefy notes --resolve <id> [--reply <text>]",
      "       treefy tour [<branch> | <worktree> | <commit>] [--write <tour.md> | --write -]   (-: on stdin)",
      "       treefy card [<branch> | <worktree> | <commit>] [--write <card.md> | --write -]   (the task card, the first thing its reviewer reads: what it does, does it work, needs you, merge order; without --write, the one saved, or the format)",
      "       treefy proof [<branch> | <worktree> | <commit>] -- <command>   (runs it and keeps what it said with the code it ran on, for the card's proven lines; without --, the runs kept)",
      "       treefy task [<branch>] [--with <branch> | --alone]   (the branches that are one task: the same name in every repo is one already; --with makes this branch part of that one's task, --alone a task of its own again)",
      "       treefy message [<branch> | <worktree> | <commit>] [--write <message.md> | --write -]   (the review message, Markdown: shown in treefy app's PR view in place of the PR's description)",
      "       treefy prereview [<branch> | <worktree> | <commit>] [--write <prereview.md> | --write -]   (a fresh agent's ✓ ? ✗ on each place; -: on stdin)",
      "       treefy doubt [<file>:<first>[-<last>] <why> | --drop <id>]   (where you were unsure; with no words, the change's)",
      "       treefy link [<name> <path> | --remove <name>]   (the repos this project's tree docs link into, each by the first folder of the links into it; kept out of the repo)",
      "       treefy init   (a repo with no tree doc: its root tree, a first flow and the store; whether the treefy plugin is on in Claude Code)",
      "       treefy doc add <path> <title>   (a new tree doc: its title, then the tree on stdin, fenced or plain, as Tidy draws it)",
      "       treefy doc edit <path> [--title <title>]   (the doc's tree from stdin, as Tidy draws it; its words and sections kept, its title too unless given; a title alone with nothing on stdin)",
      "       treefy section set <path>#[<label>]   (the node's section, or with no label the root's words, on stdin; nothing on stdin removes them)",
      "       treefy clean [--yes]   (what's stale in the store: tours, pre-reviews, doubts, emptied sessions and copies of changes that are gone; --yes deletes them, never marks or notes)",
      "       treefy remove [--yes]   (deletes the store, after a y/N on a terminal or with --yes; never a tree doc)",
      "       treefy mcp   (an MCP server over stdio: notes, resolve, tour, review, docs, doubt, prereview, message, card, link, doc, section and next, each on the repo it names)",
    ].join("\n")
  );
  process.exit(2);
}
