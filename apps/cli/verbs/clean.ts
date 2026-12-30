import { existsSync, rmSync } from "node:fs";
import { createInterface } from "node:readline/promises";

import { plural } from "@treefy/core";
import { prune, stale } from "@treefy/local/shared/clean";
import type { Stale } from "@treefy/local/shared/clean";
import { io } from "@treefy/local/shared/io";
import { home, sessions } from "@treefy/local/shared/notes";

import { has, read, show } from "../shared/command";
import type { Command } from "../shared/command";

const lines = (list: Stale[]) => list.map((s) => `- ${s.path}: ${s.why}`);

/**
 * treefy clean: what's stale in the store of the outermost repo around `dir`, a line each with why (apps/local/shared/clean.ts#stale);
 * deleted only with `yes`, said as it was.
 */
export async function cleanOf(dir: string, yes: boolean) {
  const { root, store } = await home(io, dir);
  const list = await stale(store, root);
  if (!list.length) {
    return `Nothing stale in ${store}.\n`;
  }
  return [
    ...(yes
      ? [`Deleted from ${store}:`, ...lines(prune(store, list))]
      : [
          `Stale in ${store}:`,
          ...lines(list),
          `${list.length} stale: treefy clean --yes deletes them. Marks, notes, the active session and linked repos are never touched.`,
        ]),
    "",
  ].join("\n");
}

/**
 * treefy remove: deletes the store of the outermost repo around `dir` whole, its cache with it, once `yes` or the answer `ask` gets
 * is y or yes; with neither, it refuses. Never a tree doc: the store is in the git folder.
 */
export async function removeOf(
  dir: string,
  yes: boolean,
  ask?: (question: string) => Promise<string>
) {
  const { root, store } = await home(io, dir);
  if (!existsSync(store)) {
    return `No store to remove: ${store} isn't there.\n`;
  }
  // A session that doesn't read leaves the count out, never the store in
  let open = "open notes";
  try {
    open = plural(
      sessions(store).reduce((n, s) => n + s.open, 0),
      "open note"
    );
  } catch {}
  const what = `${store}, treefy's store for ${root}, with its ${open}, marks, tours, pre-reviews, doubts, linked repos and copies`;
  if (!yes) {
    if (!ask) {
      throw new Error(
        `remove would delete ${what}: confirm with treefy remove --yes, or run it in a terminal to be asked`
      );
    }
    const answer = await ask(`Delete ${what}? Tree docs stay. [y/N] `);
    if (!/^y(es)?$/i.test(answer.trim())) {
      return "Nothing removed.\n";
    }
  }
  rmSync(store, { recursive: true, force: true });
  return `Removed ${store}, treefy's store for ${root}. No tree doc was touched.\n`;
}

/** Asks a question on the terminal, and gives the line typed. */
export async function terminal(question: string) {
  const line = createInterface({
    input: process.stdin,
    output: process.stdout,
  });
  try {
    return await line.question(question);
  } finally {
    line.close();
  }
}

export const clean: Command = {
  name: "clean",
  does: "what's stale in the store, of changes that are gone, and why; --yes deletes it",
  use: ["clean [--yes] [--json]"],
  more: "Tours, pre-reviews, review messages, lines of the merge order, answers to flags, task links, task titles and copies of changes that are gone, doubts, emptied sessions and images no note holds. Never marks or notes.\n--json, of each: path (from the store), why, at (when it was last written, in ms), and what it is of a file that stays: doubt, link, title or answer.",
  writes: (words) => has(words, "--yes"),
  async run(words, ctx) {
    const { values } = read(words, { yes: { type: "boolean" } }, 0);
    if (values.json) {
      const { root, store } = await home(io, ctx.dir);
      const list = await stale(store, root);
      return show(true, values.yes ? prune(store, list) : list, String);
    }
    return cleanOf(ctx.dir, !!values.yes);
  },
};

export const remove: Command = {
  name: "remove",
  does: "deletes treefy's store, asking first; never a tree doc",
  use: ["remove [--yes]"],
  writes: () => true,
  async run(words, ctx) {
    const { values } = read(words, { yes: { type: "boolean" } }, 0);
    // With neither a terminal nor --yes, it refuses
    return removeOf(ctx.dir, !!values.yes, ctx.terminal ? terminal : undefined);
  },
};
