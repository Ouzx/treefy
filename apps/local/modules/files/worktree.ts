import { join } from "node:path";

import { targetOf } from "@treefy/core";

import { worktrees } from "../../shared/data";
import { io } from "../../shared/io";
import { home } from "../../shared/notes";

/** Whether a folder is in the workspace a repo is served from, so a write never leaves it: its outermost repo is the repo's, as they have one store. */
export async function inside(top: string, dir: string) {
  try {
    return (await home(io, dir)).store === (await home(io, top)).store;
  } catch {
    return false;
  }
}

/**
 * The worktree a change's file is edited in, and the file's path there: a worktree's own folder; for a branch, the worktree that has it
 * out, in the repo (the top one or a submodule, by `repos`, the review's) that holds the file. A commit has none.
 */
export async function worktreeFile(
  top: string,
  entry: string,
  file: string,
  repos: string[]
): Promise<{ dir: string; path: string }> {
  const target = await targetOf(io, top, entry);
  if (target.kind === "commit") {
    throw new Error("a commit's suggestion is the agent's to apply");
  }
  const repo = repos
    .filter((p) => !p || file.startsWith(`${p}/`))
    .sort((a, b) => b.length - a.length)[0];
  if (repo === undefined) {
    throw new Error(`${file} is in no repo of ${entry}`);
  }
  const path = repo ? file.slice(repo.length + 1) : file;
  if (target.kind === "worktree") {
    if (!(await inside(top, target.path))) {
      throw new Error(`${target.path} is no worktree here`);
    }
    return { dir: target.path, path };
  }
  const at = (await worktrees(io, repo ? join(top, repo) : top)).get(
    target.name
  );
  if (!at) {
    throw new Error(
      `no worktree has ${target.name} out: apply it there by hand`
    );
  }
  return { dir: at, path };
}
