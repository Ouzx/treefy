import type { Catalog, Facts } from "@treefy/core";

import type { Entry, RepoCount } from "../../types";

/** What a repo of the workspace has of a number, the repo by its path from the top. */
export interface Share {
  repo: string;
  n: number;
}

/** The repo a file is in, by its path from the top: the innermost whose folder holds it. */
const repoOf = (path: string, repos: readonly string[]) =>
  repos
    .filter((r) => !r || path.startsWith(`${r}/`))
    .reduce((a, b) => (b.length > a.length ? b : a), "");

/**
 * Each repo's share of the numbers the page counts itself, as the band shows them: the tree docs, their nodes and the code places they
 * name, by the repo a doc is in; and the changes open, a branch in several repos one of each.
 */
export function sharesHere(
  repos: readonly string[],
  cat: Catalog,
  open: readonly Entry[],
  byDoc?: Facts["byDoc"]
) {
  const none = () => new Map(repos.map((r) => [r, 0]));
  const [docs, nodes, refs, changes] = [none(), none(), none(), none()];
  const add = (to: Map<string, number>, repo: string, n = 1) =>
    to.set(repo, (to.get(repo) ?? 0) + n);
  for (const { path } of cat.flows) {
    const repo = repoOf(path, repos);
    add(docs, repo);
    add(nodes, repo, byDoc?.get(path)?.nodes ?? 0);
    add(refs, repo, byDoc?.get(path)?.refs ?? 0);
  }
  const inRepos = new Map(cat.variants.map((v) => [v.id, v.repos]));
  for (const e of open) {
    for (const repo of inRepos.get(e.id) ?? e.repos ?? [""]) {
      add(changes, repo);
    }
  }
  const list = (of: Map<string, number>): Share[] =>
    [...of].map(([repo, n]) => ({ repo, n }));
  return {
    docs: list(docs),
    ...(byDoc && { nodes: list(nodes), refs: list(refs) }),
    changes: list(changes),
  };
}

/** Each repo's share of a number the server counts; one whose PRs GitHub didn't tell has none. */
export const sharesOf = (
  repos: readonly RepoCount[],
  n: (r: RepoCount) => number | undefined
): Share[] => repos.map((r) => ({ repo: r.repo, n: n(r) ?? 0 }));

/** The repos with something, the most first, and the ones with nothing. */
export const parted = (shares: readonly Share[]) => ({
  some: shares.filter((s) => s.n > 0).sort((a, b) => b.n - a.n),
  none: shares.filter((s) => !s.n).map((s) => s.repo),
});
