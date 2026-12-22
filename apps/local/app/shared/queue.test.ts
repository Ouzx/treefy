import type { Verdict } from "@treefy/core";
import { describe, expect, test } from "vitest";

import type { Task } from "../types";
import {
  askReady,
  asksOf,
  farWords,
  holdsOf,
  nextOf,
  promptFor,
  queueOf,
  standOf,
  toAsk,
  waitsFor,
} from "./queue";

const task = (id: string, more: Partial<Task> = {}): Task => ({
  id,
  title: `The ${id} task`,
  branches: [{ name: id, entry: `branch:${id}`, rev: `${id}-1` }],
  parts: [],
  works: [],
  lane: "quick",
  size: { code: 20, files: 2, lines: 30, median: 10 },
  must: false,
  wrong: 0,
  looks: 0,
  open: 0,
  left: [],
  after: [],
  clashes: [],
  ...more,
});
const card = (needs: string[]) =>
  ({
    needs: needs.map((question) => ({ question, default: "Yes" })),
  }) as Task["card"];
const said =
  (all: Record<string, [Verdict["kind"], rev: string]>) => (entry: string) => {
    const v = all[entry];
    return v && { kind: v[0], rev: v[1], at: "2026-12-22T10:00:00Z" };
  };
const none = said({});

describe("whose a task is: yours once nothing is left for its agent, till you judge it as it stands", () => {
  test("yours with nothing left, its agent's with anything left", () => {
    expect(standOf(task("a"), none)).toBe("yours");
    expect(standOf(task("a", { left: [{ text: "No tour" }] }), none)).toBe(
      "agent"
    );
  });

  test("a card or its runs missing hold nothing back by themselves: yours; its agent's with anything else left", () => {
    const card = { text: "No task card", card: true as const };
    expect(standOf(task("a", { left: [card] }), none)).toBe("yours");
    expect(
      standOf(task("a", { left: [{ text: "No tour" }, card] }), none)
    ).toBe("agent");
  });

  test("approved at its revision, whatever is left; sent back, its agent's; a commit after either makes it yours again", () => {
    const left = { left: [{ text: "app #7: its checks fail" }] };
    const at = (kind: Verdict["kind"], rev: string) =>
      said({ "branch:a": [kind, rev] });
    expect(standOf(task("a", left), at("approved", "a-1"))).toBe("approved");
    expect(standOf(task("a"), at("changes", "a-1"))).toBe("agent");
    expect(standOf(task("a"), at("approved", "a-0"))).toBe("yours");
    expect(standOf(task("a"), at("changes", "a-0"))).toBe("yours");
    const early = task("a", { early: true });
    expect(standOf(early, at("changes", "a-1"))).toBe("early");
    expect(standOf(early, at("approved", "a-1"))).toBe("approved");
  });

  test("a task of two branches is approved once both are", () => {
    const two = task("a", {
      branches: [
        { name: "a", entry: "branch:a", rev: "1" },
        { name: "b", entry: "branch:b", rev: "2" },
      ],
    });
    expect(standOf(two, said({ "branch:a": ["approved", "1"] }))).toBe("yours");
    expect(
      standOf(
        two,
        said({ "branch:a": ["approved", "1"], "branch:b": ["approved", "2"] })
      )
    ).toBe("approved");
  });
});

test("a task judged gives its place to the one after it, the last to the one before; one that wasn't yours, to none", () => {
  const [a, b, c] = [task("a"), task("b"), task("c")];
  expect(nextOf([a, b, c], b)).toBe(c);
  expect(nextOf([a, b, c], c)).toBe(b);
  expect(nextOf([a], a)).toBeUndefined();
  expect(nextOf([a], b)).toBeUndefined();
});

test("the queue: yours by lane, from what costs least, each lane in the order they merge; the agent's and the approved apart", () => {
  const all = [
    task("a", { lane: "quick" }),
    task("d", { lane: "deep" }),
    task("b", { lane: "quick", after: ["d"] }),
    task("c", { left: [{ text: "No tour" }] }),
    task("e", { lane: "look" }),
    task("f", { early: true }),
    task("g", { early: true, left: [{ text: "No tour" }] }),
  ];
  const q = queueOf(all, said({ "branch:e": ["approved", "e-1"] }));
  expect(q.lanes.map(([l, ts]) => [l, ts.map((t) => t.id)])).toEqual([
    ["quick", ["a", "b"]],
    ["deep", ["d"]],
  ]);
  expect(q.yours.map((t) => t.id)).toEqual(["a", "b", "d"]);
  expect(q.agent.map((t) => t.id)).toEqual(["c"]);
  expect(q.approved.map((t) => t.id)).toEqual(["e"]);
  // With no PR yet, no one's turn, whatever is left of it
  expect(q.early.map((t) => t.id)).toEqual(["f", "g"]);
});

describe("what a task asks of you, in a few words", () => {
  const words = (more: Partial<Task>, verdict = none) =>
    asksOf(task("a", more), verdict).map((x) => x.text);

  test("a quick one asks nothing past its lane: its card is enough", () => {
    expect(words({})).toEqual([]);
  });

  test("the worst first: wrong calls, must-read code, questions, places to look at", () => {
    expect(
      words({
        lane: "deep",
        wrong: 1,
        must: true,
        looks: 2,
        card: card(["Keep it?"]),
      })
    ).toEqual([
      "1 wrong call",
      "must-read code",
      "1 question",
      "2 places to look at",
    ]);
  });

  test("one with nothing marked: its code to read, or its rule over many files", () => {
    const size = { code: 900, files: 30, lines: 990, median: 300 };
    expect(words({ lane: "deep", size })).toEqual(["900 lines to read"]);
    expect(words({ lane: "sample", size })).toEqual([
      "one rule over 30 files: check a few",
    ]);
    expect(words({ lane: "look", size: { ...size, code: 90 } })).toEqual([
      "90 lines to read",
    ]);
  });

  test("one you judged before says it's new since", () => {
    expect(words({}, said({ "branch:a": ["changes", "a-0"] }))).toEqual([
      "changed since you sent it back",
    ]);
    expect(words({}, said({ "branch:a": ["approved", "a-0"] }))[0]).toBe(
      "changed since you approved it"
    );
  });
});

test("what holds its merge: the tasks before it, and what it collides over, each file said once with every task it meets there; docs apart", () => {
  const clash = (id: string, files: string[], numbers: string[] = []) => ({
    with: id,
    files,
    numbers,
  });
  const all = [
    task("a"),
    task("b", {
      after: ["a"],
      clashes: [
        clash("c", ["docs/log.md", "src/routes.ts", "src/x.ts"]),
        clash("d", ["docs/log.md", "src/routes.ts"]),
        clash("e", ["docs/log.md"], ["db/migrations/0007_b.sql"]),
        clash("gone", ["src/y.ts"]),
      ],
    }),
    task("c"),
    task("d"),
    task("e"),
  ];
  const [a, b, c, d, e] = all;
  expect(holdsOf(b!, all)).toEqual({
    after: [a],
    code: [
      { files: ["src/routes.ts"], number: false, tasks: [c, d] },
      { files: ["src/x.ts"], number: false, tasks: [c] },
      { files: ["db/migrations/0007_b.sql"], number: true, tasks: [e] },
    ],
    docs: [{ files: ["docs/log.md"], number: false, tasks: [c, d, e] }],
  });
  expect(holdsOf(a!, all)).toEqual({ after: [], code: [], docs: [] });
});

test("what an approved task waits for, in words: no PR yet, what merges first, what it collides with in code, what's left but its card", () => {
  const clash = (id: string, ...files: string[]) => ({
    with: id,
    files,
    numbers: [],
  });
  const all = [task("a"), task("b"), task("c")];
  const words = (more: Partial<Task>) => waitsFor(task("x", more), all);
  expect(words({})).toBe("ready to merge");
  expect(words({ early: true })).toBe("no PR yet");
  expect(words({ clashes: [clash("a", "docs/log.md")] })).toBe(
    "ready to merge"
  );
  expect(words({ after: ["a"], clashes: [clash("b", "x.ts")] })).toBe(
    "after The a task · collides with The b task"
  );
  expect(words({ clashes: [clash("b", "x.ts"), clash("c", "y.ts")] })).toBe(
    "collides with 2 tasks"
  );
  expect(
    words({
      left: [
        { text: "app #7: its checks fail" },
        { text: "No task card", card: true },
      ],
    })
  ).toBe("app #7: its checks fail");
});

test("how far the first read is, in words", () => {
  expect(farWords({})).toBe("Reading what waits for you…");
  expect(farWords({ step: "prs", done: 2, of: 5 })).toBe(
    "Reading the PRs of 5 repos from GitHub: 2 read"
  );
  expect(farWords({ step: "prs", done: 0, of: 1 })).toBe(
    "Reading the PRs of 1 repo from GitHub: 0 read"
  );
  expect(farWords({ step: "tasks", done: 7, of: 20 })).toBe(
    "Reading each task's code: 7 of 20"
  );
  expect(farWords({ step: "clashes", done: 30, of: 190 })).toBe(
    "Looking for tasks that collide: 30 of 190 pairs"
  );
});

describe("the note that asks an agent to finish what's left", () => {
  const left = [
    { text: "No tour", how: "write one" },
    { text: "app #7: its checks fail", items: ["test"] },
  ];

  test("one task's: each thing left with how to settle it", () => {
    expect(askReady(task("a", { left }))).toBe(
      [
        "This isn't ready for my review yet. Settle what's left, as the treefy skill says, until treefy ready lists nothing:",
        "",
        "- No tour: write one",
        "- app #7: its checks fail",
        "  - test",
      ].join("\n")
    );
  });

  test("the notes your agent holds already aren't asked for again: an ask kept is the same ask once it is one of them", () => {
    const notes = {
      text: "1 open note on it",
      how: "act on each",
      items: ["n1: This isn't ready for my review yet."],
      notes: true as const,
    };
    const before = askReady(task("a", { left }));
    expect(askReady(task("a", { left: [...left, notes] }))).toBe(before);
    expect(toAsk(task("a", { left: [...left, notes] }))).toEqual(left);
    expect(toAsk(task("a", { left: [notes] }))).toEqual([]);
    // In the prompt for them all, that there are some: treefy next lists each
    expect(promptFor([task("a", { left: [notes] })])).toMatch(
      / {3}- 1 open note on it$/
    );
  });

  test("the prompt for all that isn't ready: each by its branch and worktrees, what's left in a line each, and the commands to run", () => {
    const part = (branch: string, repo: string, worktree?: string) =>
      ({
        repo,
        name: repo,
        branch,
        entry: `branch:${branch}`,
        worktree,
      }) as never;
    expect(
      promptFor([
        task("a", {
          left,
          parts: [
            part("a", "app", "/ws/worktrees/a"),
            part("a", "web", "worktrees/a"),
          ],
        }),
        task("b", { left: [left[0]!], parts: [part("b", "app")] }),
      ])
    ).toBe(
      [
        "These 2 tasks aren't ready for my review yet. Take them one at a time, each in its worktree: run treefy next <branch>, do what it says, and go on until treefy ready <branch> lists nothing.",
        "",
        "1. The a task",
        "   Branch a: app, in /ws/worktrees/a; web, in web/worktrees/a",
        "   - No tour",
        "   - app #7: its checks fail: test",
        "2. The b task",
        "   Branch b: app, with no worktree",
        "   - No tour",
      ].join("\n")
    );
    expect(promptFor([task("a", { left })])).toMatch(
      /^This task isn't ready for my review yet\. In its worktree, run/
    );
  });
});
