import { basename, join } from "node:path";

import { lineOf, plural, saysOf, submodules, waitsOf } from "@treefy/core";
import { io } from "@treefy/local/shared/io";
import { changeTaskLine } from "@treefy/local/shared/notes";
import {
  aloneTask,
  branchesOf,
  joinTask,
  tasksSaid,
} from "@treefy/local/shared/tasks";

import { branchAt, changeAt, sessionHere } from "../shared/repo";

/** What `treefy task` changes of a branch's task. */
export interface TaskSays {
  /** One sentence on what it does. */
  says?: string;
  /** The branches to merge before it; "none", none. */
  after?: string[];
  /** The repos its PRs merge in, the first to merge first. */
  repos?: string[];
  /** The branch whose task it's part of. */
  other?: string;
  /** A task of its own again. */
  alone?: boolean;
}

/**
 * The task a branch is of (ADR-133): its branches and the repos each is in, the same name in every repo one already, and its place in
 * the merge order (ADR-139): what its agent says it does, and what merges before it. Given any of those, that one is changed first,
 * the others kept.
 */
export async function taskText(
  dir: string,
  word?: string,
  { says, after, repos: first, other, alone }: TaskSays = {}
) {
  const { root, store, target } = await changeAt(dir, word);
  const repos = ["", ...(await submodules(io, root)).map(([, path]) => path)];
  const nameOf = (path: string) => basename(join(root, path));
  /** The repos a branch is in, by their folders' names. */
  const holding = async (branch: string, at = "refs/heads") => {
    const has = await Promise.all(
      repos.map((path) =>
        io
          .git([
            "-C",
            join(root, path),
            "rev-parse",
            "-q",
            "--verify",
            `${at}/${branch}`,
          ])
          .catch(() => "")
      )
    );
    return repos.filter((_, i) => has[i]!.trim()).map(nameOf);
  };
  /** The branch, refused when no repo here has it, `refs` the places it may be. */
  const here = async (branch: string, refs = ["refs/heads"]) => {
    for (const at of refs) {
      if ((await holding(branch, at)).length) {
        return branch;
      }
    }
    throw new Error(`no branch ${branch} in the repos here`);
  };
  const name =
    target.kind === "branch"
      ? target.name
      : target.kind === "worktree"
        ? await branchAt(target.path)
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
  if (says !== undefined || after || first) {
    const before = after?.filter((b) => b !== "none");
    // One to wait for may be another machine's, which only origin has here: its PR is in the merge order all the same
    const refs = ["refs/heads", "refs/remotes/origin"];
    for (const b of before ?? []) {
      if (branchesOf(store, name).includes(await here(b, refs))) {
        throw new Error(`${name} can't come after itself (${b})`);
      }
    }
    const unknown = first?.find((r) => !repos.some((p) => nameOf(p) === r));
    if (unknown !== undefined) {
      throw new Error(
        `no repo ${unknown} here: the repos are ${repos.map(nameOf).join(", ")}`
      );
    }
    const session = sessionHere();
    const entry = `branch:${name}`;
    // What isn't given is kept as the line has it now, once all of that is checked: an agent may make two of these calls at once
    changeTaskLine(store, entry, (own) => {
      if (says === undefined && !own) {
        throw new Error(
          `${name} has no sentence yet: give it one with --says "<what it does>"`
        );
      }
      return {
        entry,
        says: says === undefined ? own!.says : saysOf(says),
        after: before ?? own?.after ?? [],
        repos: first ?? own?.repos ?? [],
        ...(session && { session }),
        written: new Date().toISOString(),
      };
    });
  }
  const branches = branchesOf(store, name);
  const said = await Promise.all(
    branches.map(
      async (b) =>
        `- ${b}: ${(await holding(b)).join(", ") || "in no repo here any more"}`
    )
  );
  const all = tasksSaid(store);
  const line = lineOf(all, name);
  const waits = waitsOf(all, name);
  return `${[
    `${branches[0]} is a task of ${branches.length > 1 ? plural(branches.length, "branch", "branches") : "one branch"}:`,
    ...said,
    line
      ? `It says: ${line.says}`
      : 'It says nothing yet: treefy task --says "<one sentence: what it does>"',
    ...(waits.length ? [`After: ${waits.join(", ")}`] : []),
    ...(line?.repos.length ? [`Its PRs in: ${line.repos.join(", ")}`] : []),
  ].join("\n")}\n`;
}
