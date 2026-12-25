import { Misused, misused } from "./shared/command";
import type { Command, Ctx, Said } from "./shared/command";
import { app } from "./verbs/app";
import { check } from "./verbs/check";
import { clean, remove } from "./verbs/clean";
import { diffCommand } from "./verbs/diff";
import { doc, node, nodes, section } from "./verbs/doc";
import { docs } from "./verbs/docs";
import { doubt, doubts } from "./verbs/doubt";
import { draw } from "./verbs/draw";
import { filesCommand } from "./verbs/files";
import { flag, flags } from "./verbs/flag";
import { health } from "./verbs/health";
import { init } from "./verbs/init";
import { link } from "./verbs/link";
import { next } from "./verbs/next";
import { note, notes } from "./verbs/notes";
import { order } from "./verbs/order";
import { pr, prs } from "./verbs/pr";
import { ready } from "./verbs/ready";
import { reviewCommand } from "./verbs/review";
import { symbol } from "./verbs/symbol";
import { task } from "./verbs/task";
import { time } from "./verbs/time";
import { prereview, tour } from "./verbs/tour";
import { verdict } from "./verbs/verdict";

// Every command, by what it's about: treefy --help prints this list, a line each, and treefy mcp gives it to its client

/** treefy mcp, which treefy.ts starts: here for its help alone. */
const server: Command = {
  name: "mcp",
  does: "the same commands for any MCP client, over stdio",
  use: ["mcp"],
  more: `Two tools, read and write, each called with repo, a folder in it, words, a command and its arguments, and text, what the command takes on stdin.
A client starts it as the command treefy with the argument mcp.`,
  run: () => misused(),
};

/** The commands, in groups as the help lists them. */
const GROUPS: readonly (readonly [string, readonly Command[]])[] = [
  ["The tree docs", [docs, doc, nodes, node, section, health, link, init]],
  [
    "A change",
    [next, ready, reviewCommand, flags, flag, doubts, doubt, symbol, verdict],
  ],
  ["For its reviewer", [notes, note, tour, prereview]],
  ["Its pull request", [check, filesCommand, prs, pr, task, order]],
  [
    "The app, and the rest",
    [app, time, draw, diffCommand, clean, remove, server],
  ],
];
const ALL = GROUPS.flatMap(([, list]) => list);

/** The commands that show a window, wait on a person, delete the whole store or serve a client: a shell's alone. */
const SHELL: readonly Command[] = [app, draw, remove, server];

/** What a command that's gone says in place of what it did, so an agent told of it long ago goes on: no list names it. */
const GONE: Readonly<Record<string, string>> = {
  message:
    "treefy message is gone: the app shows the PR's own description. Put what your reviewer should know first at its top.\n",
};

/** How the commands go together, over their list. */
const GRAMMAR = `A plural lists; its singular reads or changes one: get, add, set, move, delete. What get prints, set takes back.
Every command that reads takes --json. Words to write come last, or on stdin for a - or none.
A node goes by <doc>#<label>. A <change> is a branch, a worktree's folder, a commit or commit:<from>..<to>; none, the change here:
the branch's own commits, else what isn't committed yet, which worktree:. always reads.
Exit 0, done; 1, refused, or something is left; 2, not a way to call it.`;

/** The commands, a line each, those of a shell alone left out for an MCP client. */
export const list = (shell = true) =>
  GROUPS.map(([about, of]) => {
    const its = of.filter((c) => shell || !SHELL.includes(c));
    return [
      `${about}:`,
      ...its.map(
        (c) => `  ${shell ? "treefy " : ""}${c.name.padEnd(11)}${c.does}`
      ),
    ].join("\n");
  }).join("\n\n");

/** treefy --help. */
export const help = () =>
  `treefy <command>: a change read by its flows, and the tree docs that hold them. treefy <command> --help says how to call one.

${GRAMMAR}

${list()}
`;

/** treefy <command> --help. */
export const helpOf = (c: Command) =>
  `${[
    `usage: ${c.use.map((u) => `treefy ${u}`).join("\n       ")}`,
    `${c.does[0]!.toUpperCase()}${c.does.slice(1)}.`,
    ...(c.more ? [c.more] : []),
  ].join("\n\n")}\n`;

const wantsHelp = (words: readonly string[]) =>
  words.length === 1 && (words[0] === "--help" || words[0] === "-h");

/** A command by its name; none, or one a client can't call, refused with the ones there are. */
function commandOf(name: string, shell: boolean) {
  const c = ALL.find((x) => x.name === name);
  if (!c || (!shell && SHELL.includes(c))) {
    throw new Misused(
      c
        ? `treefy ${name} is a shell's to run`
        : `no command ${name}: treefy --help lists them`
    );
  }
  return c;
}

/** Whether a call changes something; one that is no way of calling a command doesn't. */
export const writes = ([name = "", ...words]: readonly string[]) =>
  !wantsHelp(words) && !!ALL.find((x) => x.name === name)?.writes?.(words);

/** Runs a command by its words, as a shell and an MCP client both call it; one called in none of its ways answers with its help. */
export async function run(
  [name = "", ...words]: readonly string[],
  ctx: Ctx,
  shell = true
): Promise<Exclude<Said, string>> {
  if (["--help", "-h", "help"].includes(name)) {
    const [of] = words;
    return {
      text: of
        ? helpOf(commandOf(of, shell))
        : shell
          ? help()
          : `${GRAMMAR}\n\n${list(false)}\n`,
      code: 0,
    };
  }
  if (Object.hasOwn(GONE, name)) {
    return { text: GONE[name]!, code: 0 };
  }
  const c = commandOf(name, shell);
  if (wantsHelp(words)) {
    return { text: helpOf(c), code: 0 };
  }
  try {
    const said = await c.run([...words], ctx);
    return typeof said === "string" ? { text: said, code: 0 } : said;
  } catch (e) {
    if (e instanceof Misused) {
      throw new Misused(
        `${e.message ? `${e.message}\n` : ""}${helpOf(c)}`.trimEnd()
      );
    }
    throw e;
  }
}
