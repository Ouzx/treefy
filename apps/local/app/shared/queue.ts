import { hash, leftLines, plural } from "@treefy/core";
import type { Lane, Verdict } from "@treefy/core";

import type { Asked, Far, Note, Task } from "../types";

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

/** Whether a task is its agent's: anything but its card is left, as a card, or the runs behind it, missing alone holds nothing back; or it's asked for that, and hasn't answered. */
export const held = (t: Task) => t.left.some((l) => !l.card) || waiting(t);

/** Whose a task is: approved, once you said so; no one's yet with no PR; its agent's, while it's held before you look, or once you sent it back; else yours. */
export function standOf(
  t: Task,
  said: Said
): "yours" | "agent" | "approved" | "early" {
  const now = saidOf(t, said);
  if (now === "approved") {
    return now;
  }
  return t.early ? "early" : held(t) || now === "changes" ? "agent" : "yours";
}

/** The task that takes a judged one's place: the one after it in your list, else the one before. */
export const nextOf = (yours: readonly Task[], t: Task) => {
  const i = yours.indexOf(t);
  return i === -1 ? undefined : (yours[i + 1] ?? yours[i - 1]);
};

/** The tasks as the queue lists them, each list in the order they're best merged: yours, whole and by lane; the agent's; the approved; and those with no PR yet. */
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
    early: by.get("early") ?? [],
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

/** What a task collides over: files git can't merge, or migrations whose number another takes too, and every task it meets there. */
export interface Clash {
  files: string[];
  number: boolean;
  tasks: Task[];
}

const DOC = /\.mdx?$/i;
/**
 * What holds a task's merge: each task here to merge before it, then what it collides over, in code or a migration's number, and in
 * docs. Files with the same tasks are one, so a file every task changes is said once, not once a task.
 */
export function holdsOf(t: Task, all: readonly Task[]) {
  const by = new Map(all.map((x) => [x.id, x]));
  const met = new Map<string, Clash>();
  for (const { with: id, files, numbers } of t.clashes) {
    const task = by.get(id);
    if (task) {
      for (const [paths, number] of [
        [files, false],
        [numbers, true],
      ] as const) {
        for (const p of paths) {
          const key = `${number} ${p}`;
          const c = met.get(key) ?? { files: [p], number, tasks: [] };
          c.tasks.push(task);
          met.set(key, c);
        }
      }
    }
  }
  const [docs, code] = [true, false].map((doc) => {
    const same = Map.groupBy(
      [...met.values()].filter((c) => DOC.test(c.files[0]!) === doc),
      (c) => [c.number, ...c.tasks.map((x) => x.id)].join("\n")
    );
    return [...same.values()].map((cs): Clash => ({
      ...cs[0]!,
      files: cs.flatMap((c) => c.files),
    }));
  });
  return {
    after: t.after.flatMap((id) => by.get(id) ?? []),
    code: code!,
    docs: docs!,
  };
}

/** What an approved task still waits for, a few words each: a part with no PR or a draft, what it collides with only in code, and all that's left but its card. */
export function waitsFor(t: Task, all: readonly Task[]) {
  const { after, code } = holdsOf(t, all);
  const met = [...new Set(code.flatMap((c) => c.tasks))];
  return (
    [
      ...(t.early ? ["no PR yet"] : []),
      ...t.parts.flatMap(({ name, pr, early }) =>
        pr?.state === "draft"
          ? `${name} #${pr.number} is a draft`
          : early && !t.early
            ? `no PR in ${name}`
            : []
      ),
      ...after.map((x) => `after ${x.title}`),
      ...(met.length
        ? [
            `collides with ${met.length === 1 ? met[0]!.title : `${met.length} tasks`}`,
          ]
        : []),
      ...t.left.flatMap((l) => (l.card ? [] : l.text)),
    ].join(" · ") || "ready to merge"
  );
}

/** How far the first read of the tasks is, in words. */
export function farWords({ step, done = 0, of = 0 }: Far) {
  switch (step) {
    case "prs": {
      return `Reading the PRs of ${plural(of, "repo")} from GitHub: ${done} read`;
    }
    case "tasks": {
      return `Reading each task's code: ${done} of ${of}`;
    }
    case "clashes": {
      return `Looking for tasks that collide: ${done} of ${plural(of, "pair")}`;
    }
    default: {
      return "Reading what waits for you…";
    }
  }
}

/** What the id of an ask starts with, a note in the review session as any: the change's own after it, so it's known again. */
export const ASK = "ask-";
export const askId = (entry: string) => `${ASK}${hash(entry)}-`;

/** A change's last ask for what's left of it among the notes, and what its agent answered. */
export function askedOf(
  notes: readonly Note[],
  entry: string
): Asked | undefined {
  const last = notes
    .filter((n) => n.id.startsWith(askId(entry)))
    .sort((a, b) => a.created.localeCompare(b.created))
    .at(-1);
  return (
    last && {
      at: last.created,
      ...(last.resolved && { answered: last.resolved }),
      ...(last.reply && { reply: last.reply }),
    }
  );
}

/** Whether an ask of a task's agent waits for its answer. */
export const waiting = (t: Task) => !!t.asked && !t.asked.answered;

/** What's left but your notes, which its agent has already. */
const toAsk = (t: Task) => t.left.filter((l) => !l.notes);

/** Whether there's something to ask of a task's agent: once, till it answers. */
export const canAsk = (t: Task) => !waiting(t) && toAsk(t).length > 0;

/** A list as an ask names it: its first 20, then how many more and the command that lists them all, as a note has a longest length. */
export const few = (items: readonly string[], command: string) =>
  items.length > 20
    ? [
        ...items.slice(0, 20),
        `and ${items.length - 20} more: \`${command}\` lists them`,
      ]
    : [...items];

/** The note that asks an agent to finish what's left of a task, with how to settle each. */
export const askReady = (t: Task) =>
  [
    `${t.branches.map((b) => b.name).join(", ")} isn't ready for my review yet. Settle what's left, as the treefy skill says, until treefy ready lists nothing:`,
    "",
    ...leftLines(
      toAsk(t).map((l) =>
        l.items ? { ...l, items: few(l.items, "treefy ready") } : l
      )
    ),
  ].join("\n");
