import { expect, test } from "vitest";

import type { Step } from "../wizard/steps";
import { plusSteps, stepAt } from "./steps";

const step = (title: string, more: Partial<Step> = {}): Step => ({
  title,
  text: "",
  at: {},
  items: [],
  keys: [title],
  ...more,
});

test("Review+: the task's card, then what needs you out of the walk, the walk, the rest folded, and the verdict last", () => {
  const steps = plusSteps(
    [
      step("Start here"),
      step("the guard", { call: "✗" }),
      step("the hold", { must: true }),
      step("the log", { call: "✓" }),
      step("Everything else", { folds: [] }),
    ],
    true
  );
  expect(steps.map((s) => [s.part, s.title])).toEqual([
    ["", "The task"],
    ["Needs you", "the guard"],
    ["Needs you", "the hold"],
    ["The walk", "Start here"],
    ["The walk", "the log"],
    ["Folded", "Everything else"],
    ["", "Your verdict"],
  ]);
  expect(steps.map((s) => s.stop)).toEqual([
    "card",
    ...Array.from({ length: 5 }, () => undefined),
    "verdict",
  ]);
});

test("what the pre-review wants looked at where nothing changed is a step of its own, first; where something did, its change's step has it", () => {
  const steps = plusSteps([step("the guard", { call: "?" })], false, [
    step("Is the old caller fine?", { call: "?", keys: [] }),
    step("Is this the fallback?", { call: "?" }),
  ]);
  expect(steps.map((s) => s.title)).toEqual([
    "Is the old caller fine?",
    "the guard",
  ]);
});

test("a commit is no task: its walk alone, with no card and nothing to judge", () => {
  expect(plusSteps([step("a")], false).map((s) => s.title)).toEqual(["a"]);
});

test("stepAt: the step a place of the trees is read in, and the change there to pick", () => {
  const item = (path: string, i = 0) =>
    ({ f: { path }, i, key: `${path}:${i}` }) as never;
  const v = { doc: { path: "docs/a.md" } } as never;
  const mark = (x: { key: string }) => `m ${x.key}`;
  const steps = [
    step("The task", { stop: "card", keys: [] }),
    step("the hold", {
      v,
      node: "0.1",
      items: [item("hold.ts")],
      keys: ["m hold.ts:0"],
    }),
    step("a flow", {
      v,
      parts: [
        { node: "0.2", items: [item("a.ts")] },
        { node: "0.3", items: [item("b.ts")] },
      ],
      items: [item("a.ts"), item("b.ts")],
      keys: ["m a.ts:0", "m b.ts:0"],
    }),
    step("no node", { items: [item("c.ts", 1)], keys: ["m c.ts:1"] }),
    step("Everything else", {
      keys: ["m d.ts:0"],
      folds: [
        {
          title: "Tests",
          why: "",
          items: [item("d.ts")],
          keys: ["m d.ts:0"],
          files: [],
        },
      ],
    }),
  ];
  const at = (place: Parameters<typeof stepAt>[2], keys: string[] = []) =>
    stepAt(steps, mark, place, keys);
  // A node's own step opens at its words; one in a flow's step, at its first change there
  expect(at({ doc: "docs/a.md", node: "0.1" })).toEqual({ step: 1 });
  expect(at({ doc: "docs/a.md", node: "0.3" })).toEqual({
    step: 2,
    pick: "b.ts:0",
  });
  // One no step is about, as a tour may leave it: where its change is read, folded or not
  expect(at({ doc: "docs/b.md", node: "0" }, ["m a.ts:0"])).toEqual({
    step: 2,
    pick: "a.ts:0",
  });
  expect(at({ doc: "docs/b.md", node: "0.4" }, ["m d.ts:0"])).toEqual({
    step: 4,
    pick: "d.ts:0",
    fold: "Tests",
  });
  expect(at({ file: "c.ts" }, ["m c.ts:1"])).toEqual({
    step: 3,
    pick: "c.ts:1",
  });
  expect(at({ file: "gone.ts" })).toBeUndefined();
  // Where the pre-review looks and nothing changed: that call's own step
  expect(
    stepAt(
      [...steps, step("Is it fine?", { at: { file: "far.ts" }, keys: [] })],
      mark,
      { file: "far.ts" },
      []
    )
  ).toEqual({ step: 5 });
});
