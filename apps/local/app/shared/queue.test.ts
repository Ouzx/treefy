import type { Verdict } from "@treefy/core";
import { describe, expect, test } from "vitest";

import type { Note, Task } from "../types";
import {
  askedOf,
  askId,
  askReady,
  canAsk,
  asksOf,
  farWords,
  holdsOf,
  nextOf,
  queueOf,
  standOf,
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
  // One of its repos has none, or a draft: not to merge yet, whatever the others are
  const part = (name: string, more: object) =>
    ({ repo: name, name, branch: "x", ...more }) as Task["parts"][number];
  const open = part("app", { pr: { number: 7, state: "open" } });
  expect(words({ parts: [open] })).toBe("ready to merge");
  expect(
    words({
      parts: [
        open,
        part("web", { early: true }),
        part("api", { pr: { number: 9, state: "draft" } }),
      ],
    })
  ).toBe("no PR in web · api #9 is a draft");
  expect(words({ early: true, parts: [part("web", { early: true })] })).toBe(
    "no PR yet"
  );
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

describe("what's left of a task, asked of its agent", () => {
  const left = [
    { text: "No tour", how: "write one" },
    { text: "app #7: its checks fail", items: ["test"] },
  ];
  const notes = {
    text: "1 open note on it",
    how: "act on each",
    items: ["n1: Rename it."],
    notes: true as const,
  };

  test("the ask names its branch, then each thing left with how to settle it; never your notes, which it has already", () => {
    const words = [
      "wt/a isn't ready for my review yet. Settle what's left, as the treefy skill says, until treefy ready lists nothing:",
      "",
      "- No tour: write one",
      "- app #7: its checks fail",
      "  - test",
    ].join("\n");
    const a = task("a", {
      branches: [{ name: "wt/a", entry: "branch:wt/a", rev: "1" }],
      left,
    });
    expect(askReady(a)).toBe(words);
    expect(askReady({ ...a, left: [...left, notes] })).toBe(words);
  });

  test("a big task's ask names 20 of a thing and says how many more, so it stays a note the server takes", () => {
    const items = Array.from(
      { length: 400 },
      (_, i) => `src/${"deep/".repeat(12)}${i}.ts: 1 hunk no node explains`
    );
    const lines = askReady(
      task("a", { left: [{ text: "400 open flags", items }] })
    ).split("\n");
    expect(lines.slice(3, 23)).toEqual(
      items.slice(0, 20).map((x) => `  - ${x}`)
    );
    expect(lines.slice(23)).toEqual([
      "  - and 380 more: `treefy ready` lists them",
    ]);
  });

  const at = "2026-12-22T10:00:00.000Z";
  const later = "2026-12-22T11:00:00.000Z";

  test("asked once: one with an ask its agent hasn't answered, or with nothing left but your notes, isn't asked again", () => {
    expect(canAsk(task("a", { left }))).toBe(true);
    expect(canAsk(task("a", { left, asked: { at } }))).toBe(false);
    expect(canAsk(task("a", { left, asked: { at, answered: later } }))).toBe(
      true
    );
    expect(canAsk(task("a", { left: [notes] }))).toBe(false);
    expect(canAsk(task("a"))).toBe(false);
  });

  test("an ask waiting makes the task its agent's, though only its card is missing; answered, it's by what is left again", () => {
    const card = [{ text: "No task card", card: true as const }];
    expect(standOf(task("a", { left: card, asked: { at } }), none)).toBe(
      "agent"
    );
    expect(
      standOf(task("a", { left: card, asked: { at, answered: later } }), none)
    ).toBe("yours");
  });

  test("askedOf: a change's last ask among the notes, and its agent's answer; none for another's, or a note of yours", () => {
    const note = (id: string, created: string, more: Partial<Note> = {}) =>
      ({ id, created, session: "s", at: {}, text: "", ...more }) as Note;
    const [a, b] = [askId("branch:a"), askId("branch:b")];
    const all = [
      note(`${a}2`, later),
      note(`${a}1`, at, { resolved: later }),
      note(`${b}1`, at, { resolved: later, reply: "Done." }),
      note("n1", later, { entry: "branch:c" }),
    ];
    expect(askedOf(all, "branch:a")).toEqual({ at: later });
    expect(askedOf(all, "branch:b")).toEqual({
      at,
      answered: later,
      reply: "Done.",
    });
    expect(askedOf(all, "branch:c")).toBeUndefined();
  });
});
