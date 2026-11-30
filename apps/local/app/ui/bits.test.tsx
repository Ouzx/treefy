import { parse } from "@treefy/core";
import type { VNode } from "preact";
import { expect, test } from "vitest";

import { pressKey, Spans } from "./bits";

/** The spans a line draws as, first one first. */
const drawn = (line: string) =>
  (
    Spans({
      spans: parse(`Root\n└── ${line}`).roots[0]!.children[0]!.spans,
    }) as VNode<{
      children: VNode<Record<string, unknown>>[];
    }>
  ).props.children;

test("an option's letter draws as its own span, the letter in data-o, so its chip takes the letter's hue", () => {
  expect(drawn("B. Back off → slower")[0]!.props).toMatchObject({
    class: "s-option",
    "data-o": "B",
    children: "B.",
  });
  const [step] = drawn("2. send it");
  expect(step!.props).toMatchObject({ class: "s-step", children: "2." });
  expect(step!.props["data-o"]).toBeUndefined();
});

test("pressKey presses the first control shown whose tip names the action, never a disabled or hidden one, and says whether it did", () => {
  const pressed: string[] = [];
  const el = (id: string, keys: string, more: object = {}) => ({
    dataset: { keys },
    disabled: false,
    getClientRects: () => [{}],
    click: () => pressed.push(id),
    ...more,
  });
  const root = {
    querySelectorAll: () => [
      el("hidden", "merge", { getClientRects: () => [] }),
      el("off", "merge", { disabled: true }),
      el("other", "cleanup"),
      el("merge", "note,merge"),
      el("second", "merge"),
    ],
  } as unknown as ParentNode;
  expect(pressKey("merge", root)).toBe(true);
  expect(pressed).toEqual(["merge"]);
  expect(pressKey("restack", root)).toBe(false);
  expect(pressKey("merge", null)).toBe(false);
});
