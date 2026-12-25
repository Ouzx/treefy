import { resolve } from "node:path";

import { io } from "@treefy/local/shared/io";
import { linkedRepos, linkRepo, unlinkRepo } from "@treefy/local/shared/links";
import { home } from "@treefy/local/shared/notes";

import { has, misused, read, show } from "../shared/command";
import type { Command } from "../shared/command";

/**
 * The repos linked to the project around a folder, a line each; given a name and a path (from the folder, or absolute), that repo
 * linked under the name first; given `remove`, a name, that one unlinked instead.
 */
export async function linkOf(
  dir: string,
  name?: string,
  path?: string,
  remove?: string
) {
  const { store } = await home(io, dir);
  if (remove !== undefined) {
    if (!unlinkRepo(store, remove)) {
      throw new Error(`no repo linked as ${remove}`);
    }
    return `Unlinked ${remove}.\n`;
  }
  if ((name === undefined) !== (path === undefined)) {
    throw new Error(
      "link one with a name and a path: treefy link <name> <path>"
    );
  }
  if (name !== undefined && path !== undefined) {
    const top = (await linkRepo(store, name, resolve(dir, path)))[name];
    return `Linked ${name} → ${top}: a link whose first folder is ${name} opens a tree doc there.\n`;
  }
  const all = Object.entries(linkedRepos(store));
  return all.length
    ? `${all.map(([n, p]) => `${n} → ${p}`).join("\n")}\n`
    : "No repos linked to this project: link one with treefy link <name> <path>.\n";
}

export const link: Command = {
  name: "link",
  does: "the repos these docs link into, each by the first folder of the links into it",
  use: [
    "link [--json]",
    "link add <name> <path>",
    "link delete <name>",
    "link <name> <path>",
    "link --remove <name>",
  ],
  more: "[[billing/docs/pay]] opens docs/pay.md in the repo linked as billing, and the review checks it there. Kept for this project, out of its repo. Never a guessed path: find the repo's folder on this machine first.\n--json: each repo linked, its name and its folder.",
  writes: (words) =>
    has(words, "--remove") || words.some((w) => !w.startsWith("-")),
  async run(words, ctx) {
    const { values: v, rest } = read(
      words,
      { remove: { type: "string" } },
      Infinity
    );
    // A name and a path link one, add said or not; a repo named add or delete is linked with it said
    const verb = rest.length === (rest[0] === "delete" ? 2 : 3) && rest[0];
    const [name, path] = verb ? rest.slice(1) : rest;
    const remove = verb === "delete" ? name : v.remove;
    const n = remove === undefined ? rest.length - (verb ? 1 : 0) : 0;
    if (
      (verb && verb !== "add" && verb !== "delete") ||
      (v.remove !== undefined && rest.length) ||
      (n !== 0 && n !== 2)
    ) {
      return misused();
    }
    const said = await linkOf(
      ctx.dir,
      n ? name : undefined,
      n ? path : undefined,
      remove
    );
    const { store } = await home(io, ctx.dir);
    return show(v.json, linkedRepos(store), () => said);
  },
};
