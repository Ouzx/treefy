import type { VNode } from "preact";
import { expect, test } from "vitest";

import type { Geo } from "./FlowTree";

// The store, which Tree reads its settings from, sets the page's theme on the document: a stand-in for the browser's
(globalThis as { document?: unknown }).document = {
  documentElement: {
    setAttribute() {},
    removeAttribute() {},
    style: { setProperty() {} },
    classList: { toggle() {} },
  },
};
(globalThis as { screen?: unknown }).screen = { width: 1440 };
const { Guides } = await import("./FlowTree");

/** The classes of the lines a node's guides draw, in order. */
const lines = (g: Partial<Geo>) =>
  (
    Guides({
      g: {
        id: "0.1",
        depth: 1,
        guides: [],
        last: false,
        kids: false,
        open: false,
        ...g,
      },
      d: {},
    }) as VNode<{ children: unknown[] }>
  ).props.children
    .flat()
    .filter((c): c is VNode<{ class: string }> => !!c && typeof c === "object")
    .map((c) => c.props.class)
    .filter((c) => /^g[ve]/.test(c));

test("a middle branch leaves its parent's line at the turn: the line passes once, the branch draws only its curve and its stretch out", () => {
  expect(lines({ last: false, diff: "+" })).toEqual(["gv", "ge add mid"]);
});

test("the last branch draws the line down to its turn itself, as the parent's line ends there", () => {
  expect(lines({ last: true, diff: "+" })).toEqual(["ge add"]);
});
