import { leftLines, plural } from "@treefy/core";
import type { Lane, Verdict } from "@treefy/core";

import type { Task } from "../types";

// The queue's own reading of the tasks (modules/tasks/tasks.ts reads them): whose each one is, what it asks of you in a few words,
// and what it asks of its agent. No store here, as the server's order reads the lanes too

/** What a task costs its reviewer, from the least to the most. */
export const LANES: Lane[] = ["quick", "look", "sample", "deep"];

/** Each lane's name, and what a task in it takes. */
export const LANE: Record<Lane, { label: string; about: string }> = {
  quick: { label: "Quick", about: "its card is enough" },
  look: { label: "Look", about: "a question, or a few places" },
  sample: { label: "Sample", about: "one rule over many files" },
  deep: { label: "Deep", about: "read the code" },
};

/** What you said of a change, by its entry. */
type Said = (entry: string) => Verdict | undefined;

/** What you said of a task as it stands: approved, on each of its branches; sent back, on any. A commit after it makes it nothing. */
export function saidOf(t: Task, said: Said): Verdict["kind"] | undefined {
  const now = t.branches.map((b) => {
    const v = said(b.entry);
    return v?.rev === b.rev ? v.kind : undefined;
  });
  return now.includes("changes")
    ? "changes"
    : now.every((k) => k === "approved")
      ? "approved"
      : undefined;
}

/** Whether anything but its card is left for a task's agent: a card, or the runs behind it, missing alone holds nothing back. */
export const held = (t: Task) => t.left.some((l) => !l.card);

/** Whose a task is: approved, once you said so; its agent's, while it's held before you look, or once you sent it back; else yours. */
export function standOf(t: Task, said: Said): "yours" | "agent" | "approved" {
  const now = saidOf(t, said);
  return now === "approved"
    ? now
    : held(t) || now === "changes"
      ? "agent"
      : "yours";
}

/** The task that takes a judged one's place: the one after it in your list, else the one before. */
export const nextOf = (yours: readonly Task[], t: Task) => {
  const i = yours.indexOf(t);
  return i === -1 ? undefined : (yours[i + 1] ?? yours[i - 1]);
};

/** The tasks as the queue lists them, each list in the order they're best merged: yours, whole and by lane; the agent's; the approved. */
export function queueOf(tasks: readonly Task[], said: Said) {
  const by = Map.groupBy(tasks, (t) => standOf(t, said));
  const yours = by.get("yours") ?? [];
  const lanes = LANES.flatMap((lane): [Lane, Task[]][] => {
    const of = yours.filter((t) => t.lane === lane);
    return of.length ? [[lane, of]] : [];
  });
  return {
    lanes,
    yours: lanes.flatMap(([, of]) => of),
    agent: by.get("agent") ?? [],
    approved: by.get("approved") ?? [],
  };
}

/** What a task asks of you past its lane, the worst first, each in a few words; `tone` for what must not be missed. */
export function asksOf(
  t: Task,
  said: Said
): { text: string; tone?: "red" | "amber" }[] {
  const before = t.branches
    .map((b) => ({ v: said(b.entry), rev: b.rev }))
    .find(({ v, rev }) => v && v.rev !== rev)?.v;
  const needs = t.card?.needs.length ?? 0;
  const marked = [
    ...(t.wrong
      ? [{ text: plural(t.wrong, "wrong call"), tone: "red" as const }]
      : []),
    ...(t.must ? [{ text: "must-read code", tone: "amber" as const }] : []),
    ...(needs ? [{ text: plural(needs, "question") }] : []),
    ...(t.looks
      ? [
          {
            text: plural(t.looks, "place to look at", "places to look at"),
          },
        ]
      : []),
  ];
  return [
    ...(before
      ? [
          {
            text: `changed since you ${before.kind === "approved" ? "approved it" : "sent it back"}`,
          },
        ]
      : []),
    ...(marked.length || t.lane === "quick"
      ? marked
      : [
          {
            text:
              t.lane === "sample"
                ? `one rule over ${t.size.files} files: check a few`
                : `${plural(t.size.code, "line")} to read`,
          },
        ]),
  ];
}

/** What holds a task's merge: each task here to merge before it, then each it collides with, and where. */
export const holdsOf = (t: Task, all: readonly Task[]) => {
  const of = (id: string) => all.filter((x) => x.id === id);
  return [
    ...t.after.flatMap((id) =>
      of(id).map((task) => ({ kind: "after" as const, task }))
    ),
    ...t.clashes.flatMap(({ with: id, files, numbers }) =>
      of(id).map((task) => ({ kind: "clash" as const, task, files, numbers }))
    ),
  ];
};

/** The note that asks an agent to finish what's left: one task's in full, with how to settle each; several in one note, each by its branch. */
export const askReady = (tasks: readonly Task[]) =>
  tasks.length === 1
    ? [
        "This isn't ready for my review yet. Settle what's left, as the treefy skill says, until treefy ready lists nothing:",
        "",
        ...leftLines(tasks[0]!.left),
      ].join("\n")
    : [
        `${tasks.length} tasks aren't ready for my review yet. For each, run treefy ready <branch> and settle what it lists:`,
        "",
        ...tasks.map(
          (t) => `- ${t.id}: ${t.left.map((l) => l.text).join("; ")}`
        ),
      ].join("\n");
