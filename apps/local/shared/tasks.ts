import { join } from "node:path";

import { taskOf } from "@treefy/core";
import type { TasksSaid } from "@treefy/core";

import { edit, got, taskLines } from "./notes";

// A task is one branch name in every repo of a workspace. Names an agent gave differently are linked by hand, kept in the store's
// tasks.json: each name that joined another, and that other, the task's own name (ADR-133). A name no branch has any more is ignored

const fileOf = (store: string) => join(store, "tasks.json");

/** Each branch that joined another's task, and that task's name. */
export const joined = (store: string): Record<string, string> =>
  got(fileOf(store)) ?? {};

/** The branches of a branch's task, the task's own name first. */
export function branchesOf(store: string, branch: string) {
  const all = joined(store);
  const id = taskOf(all, branch);
  return [
    id,
    ...Object.keys(all)
      .filter((b) => all[b] === id)
      .sort(),
  ];
}

/** Makes a branch part of another's task, the ones that had joined it with it. */
export function joinTask(store: string, branch: string, other: string) {
  edit<Record<string, string>>(fileOf(store), (all = {}) => {
    const [from, to] = [taskOf(all, branch), taskOf(all, other)];
    if (from === to) {
      throw new Error(`${branch} and ${other} are one task already`);
    }
    return Object.fromEntries([
      ...Object.entries(all).map(([b, id]) => [b, id === from ? to : id]),
      [from, to],
    ]);
  });
}

/** Makes a branch a task of its own again; when others had joined it, they stay together, under the first of them. */
export function aloneTask(store: string, branch: string) {
  edit<Record<string, string>>(fileOf(store), (all = {}) => {
    const rest = Object.entries(all).filter(([b]) => b !== branch);
    const heir = rest.find(([, id]) => id === branch)?.[0];
    return Object.fromEntries(
      rest
        .filter(([b]) => b !== heir)
        .map(([b, id]) => [b, id === branch ? heir! : id])
    );
  });
}

/** What the agents here said of their work, and the branches that are one task. */
export const tasksSaid = (store: string): TasksSaid => ({
  lines: taskLines(store),
  links: joined(store),
});
