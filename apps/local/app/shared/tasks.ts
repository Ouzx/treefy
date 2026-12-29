import { signal } from "@preact/signals";
import { titleOfTask } from "@treefy/core";
import type { TasksSaid } from "@treefy/core";

import { name, src, toast } from "../store";
import type { Entry } from "../types";

// What the agents here say of their work (modules/tasks/tasks.routes.ts on the server), which the merge order and the box read

const read = signal<{ at: string; all: TasksSaid } | undefined>(undefined);
const NONE: TasksSaid = { lines: [], links: {} };
/** What they say in the project open: nothing, before it's read. */
export const tasksHere = () =>
  read.value?.at === name.value ? read.value.all : NONE;

/** What a change's task is called, by its branch, or the one its worktree has out; none for a commit. */
export function namedAs(e: Pick<Entry, "target" | "branch">) {
  const branch = e.target.kind === "branch" ? e.target.name : e.branch;
  return branch === undefined ? undefined : titleOfTask(tasksHere(), branch);
}

/** Names a branch's task as you do, or with no words leaves it to its agent; refused, it says why. */
export async function nameTask(branch: string, title: string) {
  const at = name.value;
  try {
    const all = await src.value.nameTask!(at, branch, title);
    if (name.value === at) {
      read.value = { at, all };
    }
    return true;
  } catch (e) {
    toast(e instanceof Error ? e.message : String(e));
    return false;
  }
}

/** Reads it; not read, what was read before stays. */
export async function readTasks() {
  const at = name.value;
  const all = await src.value.tasks?.(at).catch(() => undefined);
  if (all && name.value === at) {
    read.value = { at, all };
  }
}
