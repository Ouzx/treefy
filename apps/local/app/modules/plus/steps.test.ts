import { expect, test } from "vitest";

import type { Step } from "../wizard/steps";
import { plusSteps } from "./steps";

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
