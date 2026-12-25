import { spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readdirSync, writeFileSync } from "node:fs";
import { basename } from "node:path";

import {
  docsNaming,
  newDoc,
  plural,
  rootDoc,
  setSection,
  worktrees,
} from "@treefy/core";
import { io } from "@treefy/local/shared/io";
import { home, opened } from "@treefy/local/shared/notes";

import { read } from "../shared/command";
import type { Command } from "../shared/command";
import { inRepo, topOf } from "../shared/repo";

const GUARD =
  "guard has agents write tree docs and the store through treefy's verbs";

/** Whether the treefy plugin is on in Claude Code, as claude plugin list says: the guard is the plugin's. */
function plugin() {
  const ran = spawnSync("claude", ["plugin", "list", "--json"], {
    encoding: "utf-8",
  });
  if (ran.error) {
    return `Claude Code wasn't found (no claude command), so whether its treefy plugin is on wasn't checked: the plugin's ${GUARD}.`;
  }
  let on = false;
  try {
    on =
      ran.status === 0 &&
      (JSON.parse(ran.stdout) as { id: string; enabled?: boolean }[]).some(
        (p) => p.id.startsWith("treefy@") && p.enabled
      );
  } catch {
    return `What claude plugin list said couldn't be read, so whether the treefy plugin is on in Claude Code wasn't checked: its ${GUARD}.`;
  }
  return on
    ? `The treefy plugin is on in Claude Code: its ${GUARD}.`
    : `The treefy plugin isn't on in Claude Code, and its ${GUARD}: add it with claude plugin install treefy --marketplace Ouzx/treefy, or turn it on with claude plugin enable treefy@treefy.`;
}

/**
 * treefy init: in a repo with no tree doc, the root tree, docs/index.md, linking a first flow, docs/overview.md, whose node's section
 * names the README when there is one, and the store's folder, stamped with its format's version; what to do next. A repo with tree docs
 * is left alone, and said so. Either way, whether the treefy plugin is on.
 */
export async function initOf(dir: string) {
  const top = topOf(dir);
  const docs = (await docsNaming(io, top, [])).map((d) => d.path);
  if (docs.length) {
    const root = rootDoc(docs);
    return `Nothing written: the repo has ${plural(docs.length, "tree doc")}, ${root ? `the root ${root}` : "and no root tree (docs/index.md or index.md)"}.\n${plugin()}\n`;
  }
  // The repo's name, its main checkout's folder: a worktree's own is named after the work in it
  const name = basename((await worktrees(io, top))[0]?.path ?? top);
  const readme = readdirSync(top).find((f) => /^readme(?:\.|$)/i.test(f));
  const files = {
    "docs/index.md": newDoc(name, `${name}\n└── Overview → [[docs/overview]]`),
    "docs/overview.md": setSection(
      newDoc("Overview", `${name}\n└── What it does`),
      "What it does",
      readme ? `As ./${readme} says.` : ""
    ),
  };
  for (const path of Object.keys(files)) {
    if (!inRepo(top, `${top}/${path}`)) {
      throw new Error(`${path} is outside the repo at ${top}: nothing written`);
    }
    if (existsSync(`${top}/${path}`)) {
      throw new Error(
        `${path} is there already and isn't a tree doc: nothing written`
      );
    }
  }
  mkdirSync(`${top}/docs`, { recursive: true });
  for (const [path, text] of Object.entries(files)) {
    writeFileSync(`${top}/${path}`, text);
  }
  const { store } = await home(io, top);
  mkdirSync(store, { recursive: true });
  opened(store);
  return [
    `Wrote docs/index.md, the root tree, and docs/overview.md, its first flow; made the store, ${store}.`,
    'Next, each flow a tree doc of its own: treefy doc add docs/<flow>.md <title>, its tree on stdin; then link it from the root: treefy node add docs/index.md# "<what the flow is> → [[docs/<flow>]]".',
    plugin(),
    "",
  ].join("\n");
}

export const init: Command = {
  name: "init",
  does: "sets treefy up in a repo with no tree doc: a root tree, a first flow and the store",
  use: ["init"],
  more: "Says too whether the treefy plugin is on in Claude Code. A repo with tree docs is left alone.",
  writes: () => true,
  async run(words, ctx) {
    read(words, {}, 0);
    return initOf(ctx.dir);
  },
};
