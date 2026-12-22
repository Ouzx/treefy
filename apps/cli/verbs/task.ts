import { basename, join } from "node:path";

import { plural, submodules } from "@treefy/core";
import { io } from "@treefy/local/shared/io";
import { branchAt } from "@treefy/local/shared/ready";
import { aloneTask, branchesOf, joinTask } from "@treefy/local/shared/tasks";

import { changeAt } from "../shared/repo";

/**
 * The task a branch is of, as its branches and the repos each is in (ADR-133): the same name in every repo is one already; `other`
 * makes the branch part of that one's task, and `alone` a task of its own again.
 */
export async function taskText(
  dir: string,
  word?: string,
  { other, alone }: { other?: string; alone?: boolean } = {}
) {
  const { root, store, target } = await changeAt(dir, word);
  const repos = ["", ...(await submodules(io, root)).map(([, path]) => path)];
  /** The repos a branch is in, by their folders' names. */
  const holding = async (branch: string) => {
    const has = await Promise.all(
      repos.map((path) =>
        io
          .git([
            "-C",
            join(root, path),
            "rev-parse",
            "-q",
            "--verify",
            `refs/heads/${branch}`,
          ])
          .catch(() => "")
      )
    );
    return repos
      .filter((_, i) => has[i]!.trim())
      .map((path) => basename(join(root, path)));
  };
  const here = async (branch: string) => {
    if (!(await holding(branch)).length) {
      throw new Error(`no branch ${branch} in the repos here`);
    }
    return branch;
  };
  const name =
    target.kind === "branch"
      ? target.name
      : target.kind === "worktree"
        ? await branchAt(io, target.path)
        : undefined;
  if (!name) {
    throw new Error(
      `${word ?? "this"} is no branch, and a task is of branches`
    );
  }
  await here(name);
  if (alone) {
    aloneTask(store, name);
  } else if (other) {
    joinTask(store, name, await here(other));
  }
  const branches = branchesOf(store, name);
  const said = await Promise.all(
    branches.map(
      async (b) =>
        `- ${b}: ${(await holding(b)).join(", ") || "in no repo here any more"}`
    )
  );
  return `${branches[0]} is a task of ${branches.length > 1 ? plural(branches.length, "branch", "branches") : "one branch"}:\n${said.join("\n")}\n`;
}
