import { patch } from "../git";
import type { FileChange, Io } from "../git";
import { placesOf } from "../notes";
import type { Doubt } from "../notes";
import { catalog } from "./catalog";
import { DIFF } from "./diff-options";
import {
  baseOf,
  each,
  integration,
  submodules,
  uncommitted,
  worktrees,
  z,
} from "./repo";
import { parts } from "./target";

/**
 * The repo at `root` and its submodules' folders, as a review reads them, then the git folder of each submodule not checked out just
 * now (`away`), as on a commit from before it was added: its branches are still there. And an `io` whose git runs in those too.
 */
async function dirsOf(io: Io, root: string) {
  const dirs = [root, ...(await submodules(io, root)).map(([d]) => d)];
  const away = new Set<string>();
  // Such a folder names a checkout that may be gone, where git would go first, unless told the folder is both
  const git: Io["git"] = (args) =>
    io.git(
      away.has(args[1]!)
        ? ["-C", args[1]!, "--git-dir=.", "--work-tree=.", ...args.slice(2)]
        : args
    );
  const gits = await Promise.all(
    dirs.map(async (d) =>
      (
        await io.git([
          "-C",
          d,
          "rev-parse",
          "--path-format=absolute",
          "--git-common-dir",
        ])
      ).trim()
    )
  );
  // Each submodule by its name, which names its git folder: the ones set up here, then the ones this commit has. A folder added is
  // looked in as well, as a submodule may hold more
  for (const [i, own] of gits.entries()) {
    for (const from of [["--local"], ["--file", ".gitmodules"]]) {
      const keys = await git([
        "-C",
        dirs[i]!,
        "config",
        "-z",
        "--name-only",
        ...from,
        "--get-regexp",
        String.raw`^submodule\..*\.url$`,
      ]);
      for (const key of z(keys)) {
        const at = `${own}/modules/${key.slice("submodule.".length, -".url".length)}`;
        if (!gits.includes(at) && (await io.read(at, "HEAD")) !== undefined) {
          away.add(at);
          gits.push(at);
          dirs.push(at);
        }
      }
    }
  }
  return { dirs, away, io: { ...io, git } };
}

/**
 * Of these entries (as `idOf` writes them), the ones whose change git no longer has, in the repo at `root` or any of its submodules:
 * a branch none of them has, a worktree none of them lists (a deleted folder git calls prunable is gone), a commit, or either end of
 * a range, none of them holds, or, for what was on top of a commit (`commit:<rev>..`, answers.ts#workOf), no checkout is at any more. An
 * id of any other kind is never gone: a PR is reviewed as its head branch. Git failing in any of them
 * rejects: what it couldn't say is there is not gone, and what's gone is deleted.
 */
export async function gone(
  given: Io,
  root: string,
  ids: Iterable<string>
): Promise<Set<string>> {
  const { dirs, io } = await dirsOf(given, root);
  const all = async (list: (d: string) => Promise<string[]>) =>
    new Set((await Promise.all(dirs.map(list))).flat());
  const branches = await all(async (d) =>
    (
      await io.git([
        "-C",
        d,
        "for-each-ref",
        "--format=%(refname)",
        "refs/heads",
        "refs/remotes/origin",
      ])
    )
      .split("\n")
      .filter(Boolean)
      // A branch only origin has is still reviewed, as origin's copy (ADR-121)
      .map((r) => r.replace(/^refs\/(heads|remotes\/origin)\//, ""))
  );
  const checkouts = (
    await Promise.all(dirs.map((d) => worktrees(io, d)))
  ).flat();
  const held = async (rev: string) =>
    (
      await Promise.all(
        dirs.map((d) =>
          io.git(["-C", d, "rev-parse", "-q", "--verify", `${rev}^{commit}`])
        )
      )
    ).some((x) => x.trim());
  const lost = async (kind: string, rest: string) => {
    if (kind === "branch") {
      return !branches.has(rest);
    }
    if (kind === "worktree") {
      return !checkouts.some((w) => w.path === rest);
    }
    if (kind === "commit" && rest.endsWith("..")) {
      return !checkouts.some((w) => `${w.head}..` === rest);
    }
    const at = rest.indexOf("..");
    const ends = at === -1 ? [rest] : [rest.slice(0, at), rest.slice(at + 2)];
    return (
      kind === "commit" && !(await Promise.all(ends.map(held))).every(Boolean)
    );
  };
  const out = new Set<string>();
  for (const id of ids) {
    const at = id.indexOf(":");
    if (at !== -1 && (await lost(id.slice(0, at), id.slice(at + 1)))) {
      out.add(id);
    }
  }
  return out;
}

/**
 * What origin's branches change in these files of a repo, each since it left the integration branch, as the review of origin's copy
 * reads it (ADR-121). Origin may have hundreds, so only the ones with a commit of their own to one of the files are compared.
 */
async function onOrigin(
  io: Io,
  dir: string,
  files: string[]
): Promise<FileChange[]> {
  const run = (...args: string[]) => io.git(["-C", dir, ...args]);
  const refs = await integration(io, dir);
  const paths = ["--", ...new Set(files.map((f) => `:(literal)${f}`))];
  const lines = (out: string) => out.split("\n").filter(Boolean);
  const commits = lines(
    await run(
      "log",
      "--format=%H",
      "--remotes=origin",
      "--not",
      ...refs,
      ...paths
    )
  );
  const heads = commits.length
    ? lines(
        await run(
          "for-each-ref",
          "--format=%(objectname)",
          ...commits.map((c) => `--contains=${c}`),
          "refs/remotes/origin"
        )
      )
    : [];
  const changes = await each([...new Set(heads)], 8, async (head) =>
    patch(await run(...DIFF, await baseOf(io, dir, head, refs), head, ...paths))
  );
  return changes.flat();
}

/**
 * Of these doubts, the ids of the ones no change here holds: no branch's own commits, origin's copy of a branch included, nor
 * worktree's uncommitted changes add their lines anywhere (`placesOf`). A doubt names no entry: this is its
 * change gone. Git failing rejects, as in `gone`; and one on a file of a submodule not checked out just now stays, as no change
 * there is read.
 */
export async function unheld(
  given: Io,
  root: string,
  doubts: Doubt[]
): Promise<Set<string>> {
  if (!doubts.length) {
    return new Set();
  }
  const { variants } = await catalog(given, root);
  const files = (await each(variants, 8, (v) => parts(given, root, v.target)))
    .flat()
    .flatMap((p) =>
      p.changes.map((f) => ({ ...f, path: `${p.prefix}${f.path}` }))
    );
  const reads = (by: FileChange[], d: Doubt) => placesOf(by, d).length > 0;
  const held = new Set(doubts.flatMap((d) => (reads(files, d) ? d.id : [])));
  const left = doubts.filter((d) => !held.has(d.id));
  if (!left.length) {
    return new Set();
  }
  const { dirs, away, io } = await dirsOf(given, root);
  for (const dir of dirs) {
    if (away.has(dir)) {
      for (const d of left) {
        const log = ["log", "-1", "--format=%H", "--all"];
        if (await io.git(["-C", dir, ...log, "--", `:(literal)${d.file}`])) {
          held.add(d.id);
        }
      }
      continue;
    }
    const theirs = await onOrigin(
      io,
      dir,
      left.map((d) => d.file)
    );
    for (const d of left.filter((x) => reads(theirs, x))) {
      held.add(d.id);
    }
    // The catalog passes over a worktree git can't read, which may be the one that holds a doubt
    for (const w of await worktrees(io, dir)) {
      await uncommitted(io, w.path);
    }
  }
  return new Set(left.flatMap((d) => (held.has(d.id) ? [] : [d.id])));
}
