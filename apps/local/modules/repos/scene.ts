import { join } from "node:path";

import { docPaths, each, statusOf, submodules, worktrees } from "@treefy/core";
import type { Io } from "@treefy/core";

import { hashOf } from "../../shared/http";
import { cutOf, gitFolder, markOf } from "../../shared/io";

/**
 * A worktree as a scene has it: its folder, commit and branch, and each file it changed and hasn't committed, with git's two letters
 * for it, as a file added to the index may be read as the new name of another, and its mark.
 */
interface Tree {
  path: string;
  head: string;
  branch?: string;
  dirty: Record<string, string>;
}

/** One repo of a workspace as a scene has it: its refs, each with its commit, its worktrees, and a mark for each tree doc its checkout holds. */
interface Part {
  prefix: string;
  /** What your git config and the repo's say of how git reads it; its branches' own settings are in its refs. */
  config: string;
  /** The marks of where a shallow clone is cut, and of the attributes kept in the git folder. */
  kept: string[];
  refs: Record<string, string>;
  trees: Tree[];
  docs: Record<string, string>;
}

/**
 * What the reviews of a workspace and its lists are read from, but for what commits hold, which never changes: read in one go, so
 * whoever kept an answer sees whether it still stands by its stamp, and builds it again only when not. Whatever a review comes to
 * read past this belongs in its stamp here.
 */
export interface Scene {
  parts: Part[];
  /** The repos linked to the project, each folder's tree docs as its worktrees hold them. */
  linked: Record<string, Record<string, Record<string, string>>>;
}

const marksOf = async (dir: string, paths: string[]) =>
  Object.fromEntries(
    await each(paths, 32, async (p) => [p, await markOf(join(dir, p))] as const)
  );
/** What a worktree changed, each file's letters then its mark; one git can't read has "?". */
const dirtyIn = async (io: Io, dir: string) =>
  Object.fromEntries(
    await each(
      await statusOf(io, dir).catch(() => [["??", "?"]] as const),
      32,
      async ([git, p]) => [p, `${git}${await markOf(join(dir, p))}`] as const
    )
  );
/** The tree docs a checkout holds, each with its mark; one git can't read has none, until it can. */
const docsIn = async (io: Io, dir: string) =>
  marksOf(dir, await docPaths(io, dir, "").catch(() => ["?"]));

export async function sceneOf(
  io: Io,
  top: string,
  linked: Readonly<Record<string, string>>
): Promise<Scene> {
  const repos: [string, string][] = [[top, ""], ...(await submodules(io, top))];
  const parts = await each(repos, 6, async ([dir, prefix]): Promise<Part> => {
    const [config, kept, refs, trees, docs] = await Promise.all([
      io.git([
        "-C",
        dir,
        "config",
        "-z",
        "--get-regexp",
        String.raw`^(core|diff|filter|grep|i18n|merge|remote|status|submodule|url)\.`,
      ]),
      Promise.all([
        cutOf(dir),
        gitFolder(dir).then((g) => markOf(join(g, "info/attributes"))),
      ]),
      io.git([
        "-C",
        dir,
        "for-each-ref",
        "--format=%(refname) %(objectname) %(symref) %(upstream)",
        "refs/heads",
        "refs/remotes",
      ]),
      worktrees(io, dir).then((all) =>
        each(all, 4, async (w) => ({
          ...w,
          dirty: await dirtyIn(io, w.path),
        }))
      ),
      docsIn(io, dir),
    ]);
    return {
      prefix,
      config,
      kept,
      refs: Object.fromEntries(
        refs
          .split("\n")
          .filter(Boolean)
          .map((l) => [l.slice(0, l.indexOf(" ")), l.slice(l.indexOf(" ") + 1)])
      ),
      trees,
      docs,
    };
  });
  return {
    parts,
    linked: Object.fromEntries(
      await Promise.all(
        Object.entries(linked).map(async ([name, folder]) => {
          const all = await worktrees(io, folder).catch(() => []);
          return [
            name,
            Object.fromEntries(
              await Promise.all(
                [...new Set([folder, ...all.map((w) => w.path)])].map(
                  async (dir, i) => [
                    `${all.find((w) => w.path === dir)?.branch ?? i} ${dir}`,
                    await docsIn(io, dir),
                  ]
                )
              )
            ),
          ] as const;
        })
      )
    ),
  };
}

const stamp = (x: unknown) => hashOf(JSON.stringify(x));

const placesIn = (p: Part) => [
  p.prefix,
  p.config,
  p.kept,
  p.refs,
  p.trees.map(({ dirty: _, ...w }) => w),
];
/** The stamp of what is read from the top's refs and its worktrees' places alone, as the lanes are. */
export const lanesStamp = ({ parts }: Scene) =>
  stamp(parts.slice(0, 1).map(placesIn));
/** The same of the whole workspace, and of the repos linked to it, each with the branch its worktrees have out. */
export const placesStamp = ({ parts, linked }: Scene) =>
  stamp([
    parts.map(placesIn),
    Object.entries(linked).map(([name, at]) => [name, Object.keys(at)]),
  ]);

/** The repos that have a branch, here or as origin's copy, by their paths from the top. */
export const holding = ({ parts }: Scene, branch: string) =>
  parts
    .filter(
      (p) =>
        p.refs[`refs/heads/${branch}`] ||
        p.refs[`refs/remotes/origin/${branch}`]
    )
    .map((p) => p.prefix.slice(0, -1));

/** Whether an uncommitted file has a say past its own worktree's review: a tree doc, or the attributes git reads each diff by. */
const isDoc = (path: string) => /\.md$|(^|\/)\.gitattributes$/i.test(path);

/** The stamp of the project: of all there is, but for the words of an uncommitted file that is no doc, as the project says only that it's there. */
export const projectStamp = ({ parts, linked }: Scene) =>
  stamp([
    parts.map((p) => ({
      ...p,
      trees: p.trees.map(({ dirty, ...w }) => [
        w,
        Object.entries(dirty).map(([f, m]) => (isDoc(f) ? [f, m] : f)),
      ]),
    })),
    linked,
  ]);

/**
 * The stamp of an entry's review (core's review.ts#review), or undefined for one that can't be told: what it compares, in each repo
 * that has its part; the worktrees there with the docs each changed, which it may overlap; the tree docs of the other repos, as
 * their checkouts hold them; the linked repos'. `bases` is the branch each repo's PR merges into.
 */
export function reviewStamp(
  { parts, linked }: Scene,
  id: string,
  bases: Readonly<Record<string, string>> = {}
): string | undefined {
  const [kind, name] = [
    id.slice(0, id.indexOf(":")),
    id.slice(id.indexOf(":") + 1),
  ];
  /** A repo with a part in the review: the refs its base comes from, its worktrees, and their changed docs. */
  const inside = (p: Part, own: string[]) => {
    const main = p.refs["refs/remotes/origin/HEAD"]
      ?.split(" ")[1]
      ?.replace(/^refs\/remotes\/origin\//, "");
    const into = bases[p.prefix.slice(0, -1)];
    return [
      ...own,
      ...["main", "master", main, into].flatMap((n) =>
        n ? [`refs/heads/${n}`, `refs/remotes/origin/${n}`] : []
      ),
    ]
      .map((r) => p.refs[r]?.split(" ")[0] ?? "")
      .concat(
        main ?? "",
        into ?? "",
        JSON.stringify(
          p.trees.map((w) => [
            w.path,
            w.head,
            w.branch,
            Object.entries(w.dirty).filter(([f]) => isDoc(f)),
          ])
        )
      );
  };
  // The names the repo goes by are its top's worktrees' folders
  const around = [
    parts.map((p) => [p.prefix, p.config, p.kept]),
    parts[0]?.trees.map((w) => w.path),
    linked,
  ];
  if (kind === "branch") {
    const refs = [`refs/heads/${name}`, `refs/remotes/origin/${name}`];
    return stamp([
      around,
      parts.map((p) => [
        refs.some((r) => p.refs[r]) && inside(p, refs),
        !p.refs[refs[0]!] && p.docs,
      ]),
    ]);
  }
  if (kind === "commit") {
    // A commit by its whole hash, or a range of two: any other word may name another one tomorrow. In whichever repo has it
    return /^[0-9a-f]{40,64}(\.\.[0-9a-f]{40,64})?$/.test(name)
      ? stamp([around, parts.map((p) => [inside(p, []), p.prefix && p.docs])])
      : undefined;
  }
  const mine = parts.find((p) => p.trees.some((w) => w.path === name));
  const tree = mine?.trees.find((w) => w.path === name);
  // One with thousands of files changed is dearer to look at than to review; a submodule it moved is a folder, whose commit no mark tells
  if (
    !mine ||
    !tree ||
    Object.keys(tree.dirty).length > 1000 ||
    Object.entries(tree.dirty).some(([f, m]) => m.endsWith("/") || f === "?")
  ) {
    return undefined;
  }
  return stamp([
    around,
    tree,
    inside(mine, []),
    parts.map((p) => p !== mine && p.docs),
  ]);
}
