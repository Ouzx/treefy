import { nodes, parse, repoOf, resolveLink, wikilinks } from "@treefy/core";

import type { Entry, Linked } from "../../types";

/** Where a wikilink leads in a project, among its tree docs and the repos linked to it. */
export type Where =
  | { kind: "here"; doc: string }
  | { kind: "linked"; repo: string; path: string; rest: string }
  | { kind: "unlinked"; repo: string };

/**
 * Where a wikilink leads: a tree doc here, its first folder a name the project itself goes by (`self`) too, else by its first folder
 * into a repo linked to the project (the rest of its path the doc there), else, when that folder isn't one here, to a repo not
 * linked. None for a link with no folder, into a folder here, or to the project itself and no doc there.
 */
export function whereTo(
  link: string,
  docs: readonly string[],
  linked: Linked,
  self: readonly string[] = []
): Where | undefined {
  const here = resolveLink(docs, link, "", self);
  if (here) {
    return { kind: "here", doc: here };
  }
  const to = repoOf(link);
  if (!to || self.includes(to.repo)) {
    return undefined;
  }
  if (Object.hasOwn(linked.repos, to.repo)) {
    return { kind: "linked", path: linked.repos[to.repo]!, ...to };
  }
  return linked.folders.includes(to.repo)
    ? undefined
    : { kind: "unlinked", repo: to.repo };
}

/** A repo a project's tree docs link into that isn't linked to it: how many links lead there, and from which docs, how many each. */
interface ToLink {
  repo: string;
  links: number;
  from: { doc: string; links: number }[];
}

/**
 * The repos a project's tree docs link into that aren't linked to it, across every flow: each with its links and the docs they're
 * in, in the flows' order; the most links first, then by name.
 */
export function toLink(
  flows: readonly { path: string; tree: string }[],
  linked: Linked,
  self: readonly string[] = []
): ToLink[] {
  const docs = flows.map((f) => f.path);
  const by = new Map<string, Map<string, number>>();
  for (const f of flows) {
    for (const [, n] of nodes(parse(f.tree))) {
      for (const w of wikilinks(n)) {
        const to = whereTo(w.doc, docs, linked, self);
        if (to?.kind === "unlinked") {
          const from = by.get(to.repo) ?? new Map<string, number>();
          by.set(to.repo, from.set(f.path, (from.get(f.path) ?? 0) + 1));
        }
      }
    }
  }
  return [...by]
    .map(([repo, from]) => ({
      repo,
      links: [...from.values()].reduce((a, b) => a + b, 0),
      from: [...from].map(([doc, links]) => ({ doc, links })),
    }))
    .sort((a, b) => b.links - a.links || (a.repo < b.repo ? -1 : 1));
}

/** A linked repo's entry for the branch of the review a link was opened from: the branch's own, else its worktree's on that branch. */
export const entryFor = (entries: readonly Entry[], branch?: string) =>
  branch === undefined
    ? undefined
    : (entries.find(
        (e) => e.target.kind === "branch" && e.target.name === branch
      ) ??
      entries.find((e) => e.target.kind === "worktree" && e.branch === branch));
