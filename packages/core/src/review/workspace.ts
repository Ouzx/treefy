import { treeDoc } from "../doc";
import type { TreeDoc } from "../doc";
import type { Io } from "../git";
import {
  attached,
  reach,
  repoOf,
  resolveLink,
  rootDoc,
  rootOf,
} from "../links";
import { parse } from "../parse";
import type { Diff, Node } from "../parse";
import { nodes } from "../view";
import { branchOf, docPaths, each, linkedDir, SIDE, submodules } from "./repo";
import type { Part } from "./target";
import type { Attach, Target } from "./types";

/** A tree doc in one version of the workspace: its path, its repo's path with a slash, and the nodes that version has. */
export type Shelved = { path: string; prefix: string; all: [string, Node][] };

/** What a doc's nodes attach, among these tree docs; `self` the names the repo itself goes by (`selfOf`). */
export const attachOf = (
  d: Shelved,
  paths: string[],
  self: readonly string[]
): Attach[] =>
  d.all.flatMap(([id, n]) =>
    attached(n).flatMap((s): Attach[] => {
      const to = resolveLink(paths, s.doc, d.prefix, self);
      return to ? [{ node: id, doc: to, ...(s.node && { at: s.node }) }] : [];
    })
  );

/**
 * The tree docs of one version of the workspace: what each doc's nodes attach, the tree a view shows first (`rootOf`), and each
 * repo's root doc by convention (`rootDoc`). A doc's root is its own repo's, else the nearest one's around it that has one; it
 * reaches the doc or cuts it off. Without a root doc in its repo or around it, nothing checks a doc's reach.
 */
export function shelve(docs: Shelved[], self: readonly string[]) {
  const paths = docs.map((d) => d.path);
  const shelf = new Map(docs.map((d) => [d.path, d]));
  const graph = new Map(
    docs.map((d) => [d.path, { attach: attachOf(d, paths, self) }])
  );
  const edges = new Map(
    [...graph].map(([d, x]) => [d, x.attach.map((a) => a.doc)])
  );
  const roots = new Map<string, string>();
  for (const pre of new Set(docs.map((d) => d.prefix))) {
    const own = rootDoc(
      docs.filter((d) => d.prefix === pre).map((d) => d.path.slice(pre.length))
    );
    if (own) {
      roots.set(pre, `${pre}${own}`);
    }
  }
  const reached = new Map([...roots.values()].map((r) => [r, reach(r, edges)]));
  const rootFor = (path: string) => {
    const pre = shelf.get(path)?.prefix ?? "";
    return [...roots]
      .filter(([p]) => pre.startsWith(p))
      .sort(([a], [b]) => b.length - a.length)[0]?.[1];
  };
  return {
    paths,
    shelf,
    graph,
    self,
    root: rootOf(edges),
    roots: [...roots.values()].sort(),
    rootFor,
    /** Whether a doc's root reaches it; false when it has none. */
    reaches: (path: string) => {
      const r = rootFor(path);
      return !!r && reached.get(r)!.has(path);
    },
  };
}
export type Workspace = Record<Diff, ReturnType<typeof shelve>>;

/** A version of a doc's diff tree: the nodes and notes that are not the other version's alone. */
export const version = (all: [string, Node][], skip: Diff): [string, Node][] =>
  all
    .filter(([, n]) => n.diff !== skip)
    .map(([id, n]) => [
      id,
      { ...n, notes: n.notes.filter((x) => x.diff !== skip) },
    ]);

/** The tree docs these repos' working trees hold: each one's repo folder, its path with a slash, the doc's path in the repo, and the doc. */
export async function working(io: Io, repos: [string, string][]) {
  const found = await each(repos, SIDE, async ([dir, prefix]) => {
    const docs = await each(await docPaths(io, dir, ""), 8, async (path) => {
      const doc = treeDoc((await io.read(dir, path)) ?? "");
      return doc ? [{ dir, prefix, path, doc }] : [];
    });
    return docs.flat();
  });
  return found.flat();
}

/** The tree docs of the repos a review leaves out, as their working trees hold them, so links across repos resolve; each with its doc. */
export async function around(
  io: Io,
  root: string,
  inside: Part[]
): Promise<(Shelved & { doc: TreeDoc })[]> {
  const repos: [string, string][] = [
    [root, ""],
    ...(await submodules(io, root)),
  ];
  return (
    await working(
      io,
      repos.filter(([, pre]) => !inside.some((p) => p.prefix === pre))
    )
  ).map((w) => ({
    path: `${w.prefix}${w.path}`,
    prefix: w.prefix,
    all: nodes(parse(w.doc.tree)),
    doc: w.doc,
  }));
}

/**
 * The tree doc a link names in a repo linked to the project (`treefy link`), by its first folder (`repoOf`): the rest of its path
 * among that repo's tree docs, as its working tree holds them, read once a link asks. In a branch's review, that repo's worktree
 * on the branch, when it has one; else its linked folder. None when no repo is linked by that name, the name is one the repo
 * reviewed goes by (`self`), or the folder can't be read. Its path starts with the name, as the link does.
 */
export function linkedDocs(
  io: Io,
  linked: Readonly<Record<string, string>>,
  target: Target,
  self: readonly string[]
) {
  const read = new Map<string, Promise<Shelved[]>>();
  const on = branchOf(io, target);
  const dirOf = async (folder: string) => linkedDir(io, folder, await on);
  return async (link: string): Promise<Shelved | undefined> => {
    const to = repoOf(link);
    if (!to || self.includes(to.repo) || !Object.hasOwn(linked, to.repo)) {
      return undefined;
    }
    const prefix = `${to.repo}/`;
    if (!read.has(to.repo)) {
      read.set(
        to.repo,
        dirOf(linked[to.repo]!)
          .then((dir) => working(io, [[dir, prefix]]))
          .then(
            (all) =>
              all.map((w) => ({
                path: `${prefix}${w.path}`,
                prefix,
                all: nodes(parse(w.doc.tree)),
              })),
            () => []
          )
      );
    }
    const docs = await read.get(to.repo)!;
    const at = resolveLink(
      docs.map((d) => d.path.slice(prefix.length)),
      to.rest
    );
    return at === undefined
      ? undefined
      : docs.find((d) => d.path === `${prefix}${at}`);
  };
}
export type Far = ReturnType<typeof linkedDocs>;
