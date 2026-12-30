import { join } from "node:path";

import { taskOf, titleIn } from "@treefy/core";
import type { TasksSaid } from "@treefy/core";

import { edit, got, put, taskLines } from "./notes";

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

const titleFile = (store: string) => join(store, "titles.json");
/** The titles the person gave tasks in the app, by a branch of each. */
export const titled = (store: string): Record<string, string> =>
  got(titleFile(store)) ?? {};
/** Gives a task's title to the name it goes by now, one that has its own keeping that. */
const passTitle = (store: string, from: string, to: string) =>
  edit<Record<string, string>>(titleFile(store), (all) => {
    const { [from]: its, ...rest } = all ?? {};
    return its ? { [to]: its, ...rest } : undefined;
  });
/** Drops the titles given on these branches. */
export const dropTitles = (store: string, gone: ReadonlySet<string>) =>
  edit<Record<string, string>>(titleFile(store), (all = {}) =>
    Object.fromEntries(Object.entries(all).filter(([b]) => !gone.has(b)))
  );

/** Makes a branch part of another's task, the ones that had joined it with it. */
export function joinTask(store: string, branch: string, other: string) {
  const [was, is] = [branch, other].map((b) => taskOf(joined(store), b));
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
  passTitle(store, was!, is!);
}

/** Makes a branch a task of its own again; when others had joined it, they stay together, under the first of them. */
export function aloneTask(store: string, branch: string) {
  const heirOf = (all: Record<string, string>) =>
    Object.keys(all).find((b) => all[b] === branch);
  const next = heirOf(joined(store));
  edit<Record<string, string>>(fileOf(store), (all = {}) => {
    const rest = Object.entries(all).filter(([b]) => b !== branch);
    const heir = heirOf(all);
    return Object.fromEntries(
      rest
        .filter(([b]) => b !== heir)
        .map(([b, id]) => [b, id === branch ? heir! : id])
    );
  });
  if (next !== undefined) {
    passTitle(store, branch, next);
  }
}

const orderFile = (store: string) => join(store, "order.json");
/** The merge order as an agent last arranged it, the tasks by name; none, before one has (ADR-146). */
export const arranged = (store: string): string[] =>
  got(orderFile(store))?.order ?? [];
/** Keeps an order an agent arranged, whole: the one before it goes. */
export const arrange = (
  store: string,
  order: readonly string[],
  session?: string
) =>
  put(orderFile(store), {
    order,
    ...(session && { session }),
    written: new Date().toISOString(),
  });

/** Names a branch's task as the person does, or with no words leaves that to its agent again. */
export function nameTask(store: string, branch: string, title: string) {
  const all = branchesOf(store, branch);
  const named = title.trim() && titleIn(title);
  edit<Record<string, string>>(titleFile(store), (was = {}) => ({
    ...Object.fromEntries(
      Object.entries(was).filter(([b]) => !all.includes(b))
    ),
    ...(named && { [all[0]!]: named }),
  }));
}

/** What the agents here said of their work, the branches that are one task, the order they arranged, and the person's titles. */
export const tasksSaid = (store: string): TasksSaid => {
  const order = arranged(store);
  const titles = titled(store);
  return {
    lines: taskLines(store),
    links: joined(store),
    ...(order.length && { order }),
    ...(Object.keys(titles).length && { titles }),
  };
};
