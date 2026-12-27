import type { FileChange, NeedlessKind } from "@treefy/core";
import { describe, expect, test } from "vitest";

import type { Item } from "../review/cards";
import type { Step } from "./steps";
import { REST, walkOf } from "./walk";

const file = (path: string): FileChange => ({
  path,
  status: "modified",
  hunks: [],
});
const item = (path: string, i = 0): Item => ({
  f: file(path),
  i,
  key: `${path}@${i}`,
});
/** A step as the walk by weight makes it: a node's, or with no doc, a file's code no node explains. */
const step = (
  title: string,
  items: Item[],
  more: Partial<Step> & { doc?: string } = {}
): Step => {
  const { doc, ...rest } = more;
  return {
    title,
    text: "",
    at: doc ? { doc, node: title } : { file: items[0]!.f.path },
    ...(doc && {
      node: title,
      v: { doc: { path: doc, title: `${doc}'s flow` } } as Step["v"],
    }),
    items,
    keys: items.map((x) => x.key),
    ...rest,
  };
};
const keyOf = (x: Item) => x.key;
const needless = new Map<string, NeedlessKind>([
  ["a.test.ts@0", "tests"],
  ["b.test.ts@0", "tests"],
  ["page.css@0", "styles"],
  ["job.ts@0", "imports"],
]);
const excused = new Map<string, string>();
const auto = [
  step("the guard", [item("pay.ts")], { doc: "docs/pay.md", call: "?" }),
  step("the hold", [item("hold.ts")], { doc: "docs/pay.md", must: true }),
  step("the log", [item("log.ts")], { doc: "docs/pay.md" }),
  step("the mail", [item("mail.ts"), item("log.ts")], { doc: "docs/pay.md" }),
  step("the queue", [item("queue.ts")], { doc: "docs/jobs.md" }),
  step("a.test.ts", [item("a.test.ts")]),
  step("b.test.ts", [item("b.test.ts")]),
  step("page.css", [item("page.css")]),
  step("job.ts", [item("job.ts", 0), item("job.ts", 1)]),
  step("note.ts", [item("note.ts")]),
];
const brief = (steps: Step[]) =>
  steps.map((s) => [
    s.title,
    s.items.map((x) => x.key),
    ...(s.folds
      ? [s.folds.map((f) => [f.title, f.items.map((x) => x.key)])]
      : []),
  ]);

describe("the walk: what needs you, then the tour or a step per flow, then one closing step", () => {
  test("with no tour, what to look at first keeps its steps, the rest is a step per flow, and code that needs no node closes it, folded by kind", () => {
    const steps = walkOf({
      auto,
      needless,
      excused: new Map([["note.ts", "one log line"]]),
      keyOf,
    });
    expect(brief(steps)).toEqual([
      ["the guard", ["pay.ts@0"]],
      ["the hold", ["hold.ts@0"]],
      ["docs/pay.md's flow", ["log.ts@0", "mail.ts@0"]],
      ["the queue", ["queue.ts@0"]],
      ["Code no node explains", ["job.ts@1"]],
      [
        REST,
        [],
        [
          ["Needs no node, says your agent", ["note.ts@0"]],
          ["Tests", ["a.test.ts@0", "b.test.ts@0"]],
          ["Styles", ["page.css@0"]],
          ["Imports", ["job.ts@0"]],
        ],
      ],
    ]);
    // A flow with one node left is that node's step; one with more lists them, and the closing step marks all it folds
    expect(steps[2]!.parts!.map((x) => x.node)).toEqual([
      "the log",
      "the mail",
    ]);
    expect(steps.at(-1)!.keys).toHaveLength(5);
    expect(steps.at(-1)!.folds![0]!.files).toEqual([
      { path: "note.ts", why: "one log line" },
    ]);
  });

  test("a tour is the walk: what it left out that wants a look keeps its steps, everything else is the closing one", () => {
    const own = [
      step("Start here", [item("pay.ts"), item("log.ts")], {
        doc: "docs/pay.md",
      }),
    ];
    expect(brief(walkOf({ own, auto, needless, excused, keyOf }))).toEqual([
      ["Start here", ["pay.ts@0", "log.ts@0"]],
      ["the hold", ["hold.ts@0"]],
      ["Code no node explains", ["job.ts@1", "note.ts@0"]],
      [
        REST,
        [],
        [
          ["Explained, left out of the tour", ["mail.ts@0", "queue.ts@0"]],
          ["Tests", ["a.test.ts@0", "b.test.ts@0"]],
          ["Styles", ["page.css@0"]],
          ["Imports", ["job.ts@0"]],
        ],
      ],
    ]);
  });

  test("a node a tour left out whose words changed is read, not folded: a fold opens on its code alone", () => {
    const own = [step("Start", [item("pay.ts")], { doc: "docs/pay.md" })];
    const words = (title: string, items: Item[]) =>
      step(title, items, {
        doc: "docs/pay.md",
        keys: [...items.map((x) => x.key), `n:${title}`],
      });
    const steps = walkOf({
      own,
      auto: [
        words("the rule", []),
        words("the hold", [item("hold.ts")]),
        step("the log", [item("log.ts")], { doc: "docs/pay.md" }),
      ],
      needless,
      excused,
      keyOf,
    });
    expect(brief(steps)).toEqual([
      ["Start", ["pay.ts@0"]],
      ["docs/pay.md's flow", ["hold.ts@0"]],
      [REST, [], [["Explained, left out of the tour", ["log.ts@0"]]]],
    ]);
    expect(steps[1]!.parts!.map((x) => x.node)).toEqual([
      "the rule",
      "the hold",
    ]);
    expect(steps[2]!.keys).toEqual(["log.ts@0"]);
  });

  test("a tour that covers it all has no closing step", () => {
    const own = [step("All", [item("a.ts")], { doc: "d.md" })];
    expect(
      walkOf({
        own,
        auto: [step("n", [item("a.ts")], { doc: "d.md" })],
        needless: new Map(),
        excused,
        keyOf,
      })
    ).toEqual(own);
  });
});

test("the nodes whose chips alone changed are a group of the closing step as code by rule is, with their one mark, there though no code is", () => {
  const nodes = [{ v: {} as Step["v"] & object, id: "0.1" }];
  const chips = { mark: "n:#chips:1", nodes };
  const [last, ...more] = walkOf({ auto: [], needless, excused, chips, keyOf });
  expect(more).toEqual([]);
  expect([last!.title, last!.keys]).toEqual([REST, ["n:#chips:1"]]);
  expect(last!.folds).toMatchObject([
    { title: "Only chips changed", items: [], keys: ["n:#chips:1"], nodes },
  ]);
  const both = walkOf({ auto, needless, excused, chips, keyOf }).at(-1)!;
  expect(both.folds!.map((f) => f.title).slice(-2)).toEqual([
    "Imports",
    "Only chips changed",
  ]);
});
