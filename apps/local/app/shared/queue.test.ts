import type { Verdict } from "@treefy/core";
import { describe, expect, test } from "vitest";

import type { Task } from "../types";
import { askReady, asksOf, holdsOf, nextOf, queueOf, standOf } from "./queue";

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
  ];
  const q = queueOf(all, said({ "branch:e": ["approved", "e-1"] }));
  expect(q.lanes.map(([l, ts]) => [l, ts.map((t) => t.id)])).toEqual([
    ["quick", ["a", "b"]],
    ["deep", ["d"]],
  ]);
  expect(q.yours.map((t) => t.id)).toEqual(["a", "b", "d"]);
  expect(q.agent.map((t) => t.id)).toEqual(["c"]);
  expect(q.approved.map((t) => t.id)).toEqual(["e"]);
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

test("what holds its merge: the tasks before it, by their titles, and the ones it collides with", () => {
  const all = [
    task("a"),
    task("b", {
      after: ["a"],
      clashes: [{ with: "c", files: ["src/x.ts"], numbers: [] }],
    }),
    task("c"),
  ];
  expect(holdsOf(all[1]!, all)).toEqual([
    { kind: "after", task: all[0] },
    { kind: "clash", task: all[2], files: ["src/x.ts"], numbers: [] },
  ]);
  expect(holdsOf(all[0]!, all)).toEqual([]);
});

describe("the note that asks an agent to finish what's left", () => {
  const left = [
    { text: "No tour", how: "write one" },
    { text: "app #7: its checks fail", items: ["test"] },
  ];

  test("one task's: each thing left with how to settle it", () => {
    expect(askReady([task("a", { left })])).toBe(
      [
        "This isn't ready for my review yet. Settle what's left, as the treefy skill says, until treefy ready lists nothing:",
        "",
        "- No tour: write one",
        "- app #7: its checks fail",
        "  - test",
      ].join("\n")
    );
  });

  test("several, one note for all: each by its branch, with what's left; how, treefy ready says", () => {
    expect(
      askReady([task("a", { left }), task("b", { left: [left[0]!] })])
    ).toBe(
      [
        "2 tasks aren't ready for my review yet. For each, run treefy ready <branch> and settle what it lists:",
        "",
        "- a: No tour; app #7: its checks fail",
        "- b: No tour",
      ].join("\n")
    );
  });
});
