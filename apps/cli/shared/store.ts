import { rmSync } from "node:fs";
import { join } from "node:path";

import type { Answer, Doubt, ReviewNote } from "@treefy/core";
import {
  edit,
  got,
  locked,
  noteById,
  sessionFile,
} from "@treefy/local/shared/notes";

// What the CLI alone keeps or changes in the store, each write under the file's lock as every other is (apps/local/shared/notes.ts)

/** Changes a note as its file holds it, in whichever session has it, without marking it edited: what its agent says of it. */
export function changeNote(
  store: string,
  id: string,
  change: (n: ReviewNote) => ReviewNote
) {
  const session = noteById(store, id)?.session;
  if (!session) {
    throw new Error(`no note ${id}: treefy notes --all lists them`);
  }
  edit(join(store, "sessions", `${session}.json`), (data) => {
    const f = sessionFile(data);
    return { ...f, notes: f.notes.map((n) => (n.id === id ? change(n) : n)) };
  });
  return noteById(store, id)!;
}

/** Changes a doubt, the others kept. */
export function changeDoubt(
  store: string,
  id: string,
  change: (d: Doubt) => Doubt
) {
  edit<Doubt[]>(join(store, "doubts.json"), (all = []) =>
    all.map((d) => (d.id === id ? change(d) : d))
  );
}

/** What a change has one file of, by the folder it's in. */
export type Kept = "tours" | "prereviews" | "messages" | "lines";
/** Deletes a change's file of a kind; false when there was none. */
export function dropFile(store: string, kind: Kept, entry: string) {
  const path = join(store, kind, `${encodeURIComponent(entry)}.json`);
  return locked(path, () => {
    const was = got(path) !== undefined;
    rmSync(path, { force: true });
    return was;
  });
}

const answersFile = (store: string) => join(store, "answers.json");
/** The answers agents keep to their changes' flags, the oldest first (packages/core/src/answers.ts). */
export const answers = (store: string): Answer[] =>
  got(answersFile(store)) ?? [];
/** Changes them, the newest 500 kept. */
export const changeAnswers = (
  store: string,
  change: (all: Answer[]) => Answer[]
) => edit<Answer[]>(answersFile(store), (all = []) => change(all).slice(-500));
