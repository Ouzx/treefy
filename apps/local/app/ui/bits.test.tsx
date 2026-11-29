import { parse } from "@treefy/core";
import type { VNode } from "preact";
import { expect, test } from "vitest";

import { Spans } from "./bits";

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
