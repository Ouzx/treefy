import { signal } from "@preact/signals";

import { name, src } from "../store";
import type { Tasks } from "../types";

// What the agents here say of their work (modules/tasks/tasks.routes.ts on the server), which the merge order and the box read

const read = signal<{ at: string; all: Tasks } | undefined>(undefined);
/** What they say in the project open, once read. */
export const tasksHere = () =>
  read.value?.at === name.value ? read.value.all : undefined;

/** Reads it; not read, what was read before stays. */
export async function readTasks() {
  const at = name.value;
  const all = await src.value.tasks?.(at).catch(() => undefined);
  if (all && name.value === at) {
    read.value = { at, all };
  }
}

/** The task a branch is of: the one it was linked to, else its own name's. */
export const taskOf = (tasks: Tasks | undefined, branch: string) =>
  tasks?.links[branch] ?? branch;

/** What a branch's agent says of it: its own line, else its task's, else another branch's of it. */
export function lineOf(tasks: Tasks | undefined, branch: string) {
  const task = taskOf(tasks, branch);
  const lines = tasks?.lines ?? [];
  return (
    lines.find((l) => l.entry === `branch:${branch}`) ??
    lines.find((l) => l.entry === `branch:${task}`) ??
    lines.find((l) => taskOf(tasks, l.entry.slice("branch:".length)) === task)
  );
}
