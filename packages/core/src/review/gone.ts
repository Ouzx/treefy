import type { Io } from "../git";
import { doubtsIn } from "../notes";
import type { Doubt } from "../notes";
import { catalog } from "./catalog";
import { submodules, worktrees } from "./repo";
import { parts } from "./target";

/** The repo at `root` and its submodules' folders, as a review reads them. */
const dirsOf = async (io: Io, root: string) => [
  root,
  ...(await submodules(io, root)).map(([d]) => d),
];

/**
 * Of these entries (as `idOf` writes them), the ones whose change git no longer has, in the repo at `root` or any of its submodules:
 * a branch none of them has, a worktree none of them lists (a deleted folder git calls prunable is gone), a commit, or either end of
 * a range, none of them holds. An id of any other kind is never gone: a PR is reviewed as its head branch.
 */
export async function gone(
  io: Io,
  root: string,
  ids: Iterable<string>
): Promise<Set<string>> {
  const dirs = await dirsOf(io, root);
  const each = async (list: (d: string) => Promise<string[]>) =>
    new Set(
      (await Promise.all(dirs.map((d) => list(d).catch(() => [])))).flat()
    );
  const branches = await each(async (d) =>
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
  const trees = await each(async (d) =>
    (await worktrees(io, d)).map((w) => w.path)
  );
  const held = async (rev: string) =>
    (
      await Promise.all(
        dirs.map((d) =>
          io
            .git(["-C", d, "rev-parse", "-q", "--verify", `${rev}^{commit}`])
            .catch(() => "")
        )
      )
    ).some((x) => x.trim());
  const lost = async (kind: string, rest: string) => {
    if (kind === "branch") {
      return !branches.has(rest);
    }
    if (kind === "worktree") {
      return !trees.has(rest);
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
 * Of these doubts, the ids of the ones no change here holds: no branch's own commits, nor worktree's uncommitted changes, that the
 * catalog lists add their lines, as a review would show them (`doubtsIn`). A doubt names no entry: this is its change gone.
 */
export async function unheld(
  io: Io,
  root: string,
  doubts: Doubt[]
): Promise<Set<string>> {
  if (!doubts.length) {
    return new Set();
  }
  const { variants } = await catalog(io, root);
  const files = (
    await Promise.all(
      variants.map((v) => parts(io, root, v.target).catch(() => []))
    )
  ).flatMap((ps) =>
    ps.flatMap((p) =>
      p.changes.map((f) => ({ ...f, path: `${p.prefix}${f.path}` }))
    )
  );
  const held = new Set(doubtsIn(files, doubts).map((d) => d.doubt.id));
  return new Set(doubts.flatMap((d) => (held.has(d.id) ? [] : [d.id])));
}
