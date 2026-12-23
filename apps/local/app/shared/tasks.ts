import { signal } from "@preact/signals";
import type { TasksSaid } from "@treefy/core";

import { name, src } from "../store";

// What the agents here say of their work (modules/tasks/tasks.routes.ts on the server), which the merge order and the box read

const read = signal<{ at: string; all: TasksSaid } | undefined>(undefined);
const NONE: TasksSaid = { lines: [], links: {} };
/** What they say in the project open: nothing, before it's read. */
export const tasksHere = () =>
  read.value?.at === name.value ? read.value.all : NONE;

/** Reads it; not read, what was read before stays. */
export async function readTasks() {
  const at = name.value;
  const all = await src.value.tasks?.(at).catch(() => undefined);
  if (all && name.value === at) {
    read.value = { at, all };
  }
}
