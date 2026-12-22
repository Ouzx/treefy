import { signal } from "@preact/signals";
import { useEffect } from "preact/hooks";

import { changes, name, src } from "../store";
import type { Far, Tasks } from "../types";
import { paced } from "./util";

// The work here as tasks (modules/tasks/tasks.ts on the server), read by the queue and Review+, and kept while the project is open

/** The tasks last read, and the project they're of; or why they weren't. */
const read = signal<{ at: string; all?: Tasks; failed?: string } | undefined>(
  undefined
);
const ofHere = () => (read.value?.at === name.value ? read.value : undefined);
/** The tasks of the project open, once read. */
export const tasksHere = () => ofHere()?.all;
/** The task a change is part of, by its entry. */
export const taskAt = (entry: string | undefined) =>
  tasksHere()?.tasks.find((t) => t.branches.some((b) => b.entry === entry));

/** Reads the tasks: the copy kept first, then the one built behind it; anew, past every copy, when `again`. */
export async function readTasks(again = false) {
  const at = name.value;
  const put = (all: Tasks) => name.value === at && (read.value = { at, all });
  try {
    const all = await src.value.tasks?.(at, put, again);
    if (all) {
      put(all);
    }
  } catch (e) {
    // What was read before stays: an older list tells more than none
    if (name.value === at && !tasksHere()) {
      read.value = { at, failed: e instanceof Error ? e.message : String(e) };
    }
  }
}
const follow = paced(() => void readTasks(), 3000);

/** How far the project's first read is, asked while there are no tasks to show yet: on a big workspace it takes seconds. */
export const far = signal<Far>({});

/** The tasks for a page that shows them: read as it opens, and again as the server tells a change. */
export function useTasks() {
  const at = name.value;
  const told = changes.value;
  useEffect(() => void readTasks(), [at]);
  useEffect(() => {
    if (told) {
      follow();
    }
  }, [told]);
  const waits = !ofHere();
  useEffect(() => {
    if (!waits) {
      return;
    }
    const t = setInterval(
      () =>
        void src.value.tasksFar?.(at).then(
          (now) => name.value === at && (far.value = now),
          () => {}
        ),
      300
    );
    return () => {
      clearInterval(t);
      far.value = {};
    };
  }, [at, waits]);
  return ofHere();
}
