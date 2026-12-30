import { repoIn } from "@treefy/core";
import type { Catalog, Facts } from "@treefy/core";

import type { Entry, PrCount, RepoCount } from "../../types";

/** What a repo of the workspace has of a number, the repo by its path from the top. */
export interface Share {
  repo: string;
  n: number;
  /** It couldn't be read: not known to be none. */
  unread?: true;
}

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
    const repo = repoIn(repos, path) ?? "";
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

/** Each repo's share of a number the server counts; one whose PRs GitHub didn't tell is said unread. */
export const sharesOf = (
  repos: readonly RepoCount[],
  n: (r: RepoCount) => number | undefined
): Share[] =>
  repos.map((r) => {
    const its = n(r);
    return {
      repo: r.repo,
      n: its ?? 0,
      ...(its === undefined && { unread: true as const }),
    };
  });
/** Each repo's share of its PRs in a state; none for one whose PRs are counted in another's. */
export const prShares = (repos: readonly RepoCount[], s: keyof PrCount) =>
  sharesOf(
    repos.filter((r) => !r.elsewhere),
    (r) => r.prs?.[s]
  );

/** The repos with something, the most first, the ones with nothing, and the ones that couldn't be read. */
export const parted = (shares: readonly Share[]) => ({
  some: shares.filter((s) => s.n > 0).sort((a, b) => b.n - a.n),
  none: shares.filter((s) => !s.n && !s.unread).map((s) => s.repo),
  unread: shares.filter((s) => s.unread).map((s) => s.repo),
});
