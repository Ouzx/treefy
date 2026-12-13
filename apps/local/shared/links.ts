import { existsSync } from "node:fs";
import { basename, dirname, isAbsolute, join } from "node:path";

import { io } from "./io";
import { got, locked, put } from "./notes";

// The repos a project's tree docs link into, kept in its store, out of the repo: a link whose first folder is one's name opens
// that repo's doc (packages/core/src/links.ts#repoOf). The CLI, treefy mcp and the app's server each read and write them here

/** The repos linked to a project: each one's top folder, by the name its docs' links start with. */
type Linked = Record<string, string>;

const fileOf = (store: string) => join(store, "linked.json");
/** What linked.json holds: the repos linked, and the names of the ones dismissed, which the project's docs link into and you don't have. */
const held = (store: string) =>
  (got(fileOf(store)) as { repos?: Linked; dismissed?: string[] }) ?? {};

/** The repos linked to the project whose store this is (`linked.json`, beside the review file). */
export const linkedRepos = (store: string): Linked => held(store).repos ?? {};

/** The names of the repos dismissed, which the project's docs link into and you said you don't have: none asks to be linked. */
export const dismissedRepos = (store: string) => held(store).dismissed ?? [];

/** Dismisses a repo by its name, or brings it back; the links kept. Gives the names dismissed after. */
export function dismissRepo(store: string, name: string, on: boolean) {
  const flaw = nameFlaw(name);
  if (flaw) {
    throw new Error(flaw);
  }
  return locked(fileOf(store), () => {
    const was = held(store);
    const dismissed = [
      ...(was.dismissed ?? []).filter((n) => n !== name),
      ...(on ? [name] : []),
    ];
    put(fileOf(store), { ...was, dismissed });
    return dismissed;
  });
}

/**
 * Where a repo by a name likely is on this machine, for each name that can be one: a git repo's folder of that name beside the
 * project's top, or beside its main worktree's, else a repo treefy serves (`known`, their tops) by that folder's name. Never the
 * project itself; none for a name with neither.
 */
export async function nearRepos(
  top: string,
  names: readonly string[],
  known: readonly string[]
) {
  const main =
    (
      await io
        .git(["-C", top, "worktree", "list", "--porcelain"])
        .catch(() => "")
    )
      .split("\n")[0]
      ?.replace(/^worktree /, "") || top;
  const out: Record<string, string> = {};
  for (const name of names) {
    const found = nameFlaw(name)
      ? undefined
      : ([dirname(top), dirname(main)]
          .map((d) => join(d, name))
          .find(
            (d) => d !== top && d !== main && existsSync(join(d, ".git"))
          ) ?? known.find((k) => k !== top && basename(k) === name));
    if (found) {
      out[name] = found;
    }
  }
  return out;
}

/**
 * Links, with no press, each repo by these names that `nearRepos` finds and that has a worktree, or its checkout, on the branch under
 * review: work across repos runs on one branch name, so that one is the repo meant. Never a name linked or dismissed already. Gives
 * the names it linked.
 */
export async function autoLink(
  store: string,
  top: string,
  names: readonly string[],
  branch: string | undefined,
  known: readonly string[]
) {
  const linked = linkedRepos(store);
  const gone = dismissedRepos(store);
  const want = names.filter(
    (n) => !(Object.hasOwn(linked, n) || gone.includes(n))
  );
  const out: string[] = [];
  if (!(branch && want.length)) {
    return out;
  }
  for (const [name, path] of Object.entries(
    await nearRepos(top, want, known)
  )) {
    const list = await io
      .git(["-C", path, "worktree", "list", "--porcelain"])
      .catch(() => "");
    if (list.split("\n").includes(`branch refs/heads/${branch}`)) {
      await linkRepo(store, name, path);
      out.push(name);
    }
  }
  return out;
}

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
    const was = held(store);
    const repos = { ...was.repos, [name]: top };
    put(fileOf(store), { ...was, repos });
    return repos;
  });
}

/** Unlinks a name: false when no repo is linked under it. */
export const unlinkRepo = (store: string, name: string) =>
  locked(fileOf(store), () => {
    const was = held(store);
    const { [name]: gone, ...repos } = was.repos ?? {};
    if (gone !== undefined) {
      put(fileOf(store), { ...was, repos });
    }
    return gone !== undefined;
  });
