import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

import { beforeEach, expect, test } from "vitest";

import {
  active,
  activate,
  deleteNote,
  notes as notesIn,
  resolveNote,
  saveNote,
  sessions,
} from "../../../shared/notes";
import type { Note, Source, Task } from "../../types";

// The store sets the page's theme on the document: a stand-in for the browser's
(globalThis as { document?: unknown }).document = {
  documentElement: {
    setAttribute() {},
    removeAttribute() {},
    style: { setProperty() {} },
    classList: { toggle() {} },
  },
};
(globalThis as { screen?: unknown }).screen = { width: 1440 };
const { answerWith, askLeft } = await import("./TaskCard");
const { name, loadNotes, notes, openSession, reviewed, src, toasts, undo } =
  await import("../../store");

const ENTRY = "branch:wt/bells";
const Q = "Ring in fog too?";
const card = { needs: [{ question: Q, default: "No, light alone" }] };
const task = (id: string, more: object = {}) =>
  ({
    id,
    title: `The ${id} task`,
    branches: [{ name: id, entry: `branch:${id}`, rev: "1" }],
    parts: [],
    left: [{ text: "No tour" }],
    ...more,
  }) as unknown as Task;
const bells = task("wt/bells", { card });

/** The store the server keeps, its own code over it; `refuse` says which notes it won't take. */
let store = "";
let refuse: (n: Note) => boolean = () => false;
beforeEach(async () => {
  store = mkdtempSync(join(tmpdir(), "treefy-asks-"));
  refuse = () => false;
  src.value = {
    sessions: async () => ({
      active: active(store) ?? null,
      sessions: sessions(store),
    }),
    activate: async (_: string, id: string) => activate(store, id),
    notes: async (_: string, id: string) => notesIn(store, id),
    saveNote: async (_: string, n: Note) => {
      if (refuse(n)) {
        throw new Error("text is at most 20000 characters");
      }
      return saveNote(store, n);
    },
    deleteNote: async (_: string, id: string) => void deleteNote(store, id),
    reviewed: async () => ({}),
    saveReview: async () => ({}),
    tasks: async () => ({ tasks: [], merged: [] }),
  } as unknown as Source;
  name.value = "quay";
  reviewed.value = {};
  notes.value = [];
  toasts.value = [];
  await openSession("s1");
});
/** What the agent finds on the task, in every session: its open notes' answers. */
const told = () =>
  sessions(store)
    .flatMap((s) => notesIn(store, s.id))
    .filter((n) => !n.resolved)
    .map((n) => n.text.split("\nMy answer: ")[1]);
const yours = () => reviewed.value[ENTRY]?.answers[Q] || undefined;
const all = () => sessions(store).flatMap((s) => notesIn(store, s.id));

test("an answer changed after the agent did the first reaches it, alone", async () => {
  await answerWith(bells, Q, "Yes, fog too");
  expect(told()).toEqual(["Yes, fog too"]);
  resolveNote(store, all()[0]!.id, "Done.");
  await loadNotes(true);
  await answerWith(bells, Q, "Only in thick fog");
  expect(told()).toEqual(["Only in thick fog"]);
  expect(yours()).toBe("Only in thick fog");
});

test("changed or taken back in another review session, the first is gone from its own too", async () => {
  await answerWith(bells, Q, "Yes, fog too");
  await openSession("s2");
  await answerWith(bells, Q, "Only in thick fog");
  expect(told()).toEqual(["Only in thick fog"]);
  await openSession("s3");
  await answerWith(bells, Q, "");
  expect(all()).toEqual([]);
  expect(yours()).toBeUndefined();
});

test("two notes an older version left for one question, in two sessions, both go", async () => {
  await answerWith(bells, Q, "Yes, fog too");
  saveNote(store, { ...all()[0]!, session: "s2" });
  expect(told()).toHaveLength(2);
  await answerWith(bells, Q, "");
  expect(all()).toEqual([]);
});

test("taken back once the agent did it, it's told to go back to its own", async () => {
  await answerWith(bells, Q, "Yes, fog too");
  resolveNote(store, all()[0]!.id, "Done.");
  await openSession("s2");
  await undo();
  expect(told()).toEqual(["as you said after all: No, light alone"]);
  expect(yours()).toBeUndefined();
});

test("one the agent wasn't told isn't kept as sent: said why, the card on what the agent has", async () => {
  await answerWith(bells, Q, "Yes, fog too");
  refuse = () => true;
  expect(await answerWith(bells, Q, "Only in thick fog")).toBe(false);
  expect(yours()).toBeUndefined();
  expect(told()).toEqual([]);
  expect(toasts.value.at(-1)!.text).toMatch(/^Your agent wasn't told: text is/);
});

test("one task's ask refused doesn't stop the others': the rest are asked, and it's named", async () => {
  refuse = (n) => n.entry === "branch:b";
  await askLeft([task("a"), task("b"), task("c")]);
  expect(all().map((n) => n.entry)).toEqual(["branch:a", "branch:c"]);
  const said = toasts.value.map((t) => t.text);
  expect(said.at(-2)).toMatch(/^Asked 2 agents: /);
  expect(said.at(-1)).toBe(
    "Not asked: The b task: text is at most 20000 characters"
  );
});
