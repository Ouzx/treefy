import { isAbsolute, join } from "node:path";

import { io } from "./io";
import { got, locked, put } from "./notes";

// The repos a project's tree docs link into, kept in its store, out of the repo: a link whose first folder is one's name opens
// that repo's doc (packages/core/src/links.ts#repoOf). The CLI, treefy mcp and the app's server each read and write them here

/** The repos linked to a project: each one's top folder, by the name its docs' links start with. */
type Linked = Record<string, string>;

const fileOf = (store: string) => join(store, "linked.json");

/** The repos linked to the project whose store this is (`linked.json`, beside the review file). */
export const linkedRepos = (store: string): Linked =>
  (got(fileOf(store)) as { repos?: Linked } | undefined)?.repos ?? {};

/** Why a name can't name a linked repo, if it can't: it is one folder's name, as a link's first folder. */
export const nameFlaw = (name: unknown) =>
  typeof name === "string" &&
  name.trim() === name &&
  /^(?!\.\.?$)[^/\\\p{Cc}]{1,100}$/u.test(name)
    ? undefined
    : "a name is one folder's name, as a link's first folder: 1 to 100 characters, no slash, not . or ..";

/** Links the repo at an absolute path under a name, or moves the name to it: the repo's top folder kept. Gives the links after. */
export async function linkRepo(
  store: string,
  name: string,
  path: string
): Promise<Linked> {
  const flaw = nameFlaw(name);
  if (flaw) {
    throw new Error(flaw);
  }
  if (!isAbsolute(path)) {
    throw new Error(`${path} is not an absolute path`);
  }
  const top = (
    await io.git(["-C", path, "rev-parse", "--show-toplevel"]).catch(() => "")
  ).trim();
  if (!top) {
    throw new Error(`${path} is not a folder in a git repo`);
  }
  return locked(fileOf(store), () => {
    const repos = { ...linkedRepos(store), [name]: top };
    put(fileOf(store), { repos });
    return repos;
  });
}

/** Unlinks a name: false when no repo is linked under it. */
export const unlinkRepo = (store: string, name: string) =>
  locked(fileOf(store), () => {
    const { [name]: gone, ...repos } = linkedRepos(store);
    if (gone !== undefined) {
      put(fileOf(store), { repos });
    }
    return gone !== undefined;
  });
