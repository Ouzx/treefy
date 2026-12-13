import { resolve } from "node:path";

import { io } from "@treefy/local/shared/io";
import { linkedRepos, linkRepo, unlinkRepo } from "@treefy/local/shared/links";
import { home } from "@treefy/local/shared/notes";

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
