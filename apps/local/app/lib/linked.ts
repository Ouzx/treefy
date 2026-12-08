import { nodes, repoOf, resolveLink, wikilinks } from "@treefy/core";
import type { Tree } from "@treefy/core";

import type { Linked } from "../types";

/** Where a wikilink leads in a project, among its tree docs and the repos linked to it. */
export type Where =
  | { kind: "here"; doc: string }
  | { kind: "linked"; repo: string; path: string; rest: string }
  | { kind: "unlinked"; repo: string };

/**
 * Where a wikilink leads: a tree doc here, else by its first folder into a repo linked to the project (the rest of its path the doc
 * there), else, when that folder isn't one here, to a repo not linked. None for a link with no folder, or into a folder here.
 */
export function whereTo(
  link: string,
  docs: readonly string[],
  linked: Linked
): Where | undefined {
  const here = resolveLink(docs, link);
  if (here) {
    return { kind: "here", doc: here };
  }
  const to = repoOf(link);
  if (!to) {
    return undefined;
  }
  if (Object.hasOwn(linked.repos, to.repo)) {
    return { kind: "linked", path: linked.repos[to.repo]!, ...to };
  }
  return linked.folders.includes(to.repo)
    ? undefined
    : { kind: "unlinked", repo: to.repo };
}

/** The repos a tree's wikilinks lead into that aren't linked to the project: each once, in the order the tree draws them. */
export const unlinkedIn = (
  tree: Tree,
  docs: readonly string[],
  linked: Linked
) => [
  ...new Set(
    nodes(tree).flatMap(([, n]) =>
      wikilinks(n).flatMap((w) => {
        const to = whereTo(w.doc, docs, linked);
        return to?.kind === "unlinked" ? [to.repo] : [];
      })
    )
  ),
];
