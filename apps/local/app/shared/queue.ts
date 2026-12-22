import { leftLines, plural } from "@treefy/core";
import type { Lane, Left, Verdict } from "@treefy/core";

import type { Far, Task, TaskPart } from "../types";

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

/** What an approved task still waits for, a few words each: what it collides with only in code, and all that's left but its card. */
export function waitsFor(t: Task, all: readonly Task[]) {
  const { after, code } = holdsOf(t, all);
  const met = [...new Set(code.flatMap((c) => c.tasks))];
  return (
    [
      ...(t.early ? ["no PR yet"] : []),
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

/** What's left that its agent isn't told of yet: all but your notes on it, so what you asked for once isn't asked for again inside the next ask. */
export const toAsk = (t: Task) => t.left.filter((l) => !l.notes);

/** The note that asks an agent to finish what's left of a task, with how to settle each. */
export const askReady = (t: Task) =>
  [
    "This isn't ready for my review yet. Settle what's left, as the treefy skill says, until treefy ready lists nothing:",
    "",
    ...leftLines(toAsk(t)),
  ].join("\n");

/** Where a part's branch is worked on: its worktree, from the workspace's folder when it's inside a repo's, or none. */
const placeOf = ({ repo, name, worktree }: TaskPart) =>
  worktree
    ? `${name}, in ${repo && !/^(\/|[a-z]:)/i.test(worktree) ? `${repo}/` : ""}${worktree}`
    : `${name}, with no worktree`;

/** What's left, in a line: with what it's about when that's short, but for your notes; `treefy next` says it all. */
const leftLine = ({ text, items, notes }: Left) =>
  items && items.length <= 3 && !notes ? `${text}: ${items.join(", ")}` : text;

/** One prompt for an agent to make every one of these tasks ready: each by its branch and where it's worked on, what's left, and what to run. */
export const promptFor = (tasks: readonly Task[]) =>
  [
    `${
      tasks.length === 1
        ? "This task isn't ready for my review yet. In its worktree,"
        : `These ${tasks.length} tasks aren't ready for my review yet. Take them one at a time, each in its worktree:`
    } run treefy next <branch>, do what it says, and go on until treefy ready <branch> lists nothing.`,
    "",
    ...tasks.flatMap((t, i) => [
      `${i + 1}. ${t.title}`,
      ...t.branches.map((b) =>
        [
          `   Branch ${b.name}`,
          t.parts
            .filter((p) => p.branch === b.name)
            .map(placeOf)
            .join("; "),
        ]
          .filter(Boolean)
          .join(": ")
      ),
      ...t.left.map((l) => `   - ${leftLine(l)}`),
    ]),
  ].join("\n");
