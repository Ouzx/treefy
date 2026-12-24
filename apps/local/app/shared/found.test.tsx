import type { ComponentChildren, VNode } from "preact";
import { expect, test } from "vitest";

import { found, holds, typedIn, wordsOf } from "./found";

const Row = (_: {
  label: string;
  hint?: ComponentChildren;
  children?: ComponentChildren;
}) => null;
const Pick = (_: { options: { label: ComponentChildren }[] }) => null;
const Says = (_: { text: string }) => null;
const Own = () => null;

const rows = [
  <h4>Look</h4>,
  <Row label="Theme">
    <Pick options={[{ label: "Light" }, { label: <b>Dark</b> }]} />
  </Row>,
  <Row label="Auto zen" hint={<Says text="[[zen]] folds the bars." />} />,
  <h4>Sound</h4>,
  <p>Words beside the rows</p>,
  <Row label="Chime" hint="A glass bell.">
    <input type="range" aria-label="Volume" />
  </Row>,
  <Own />,
];
/** What a search leaves: a title in brackets, a row by its name, a part that finds its own by its function's. */
const left = (q: string) =>
  found(rows, typedIn(q)).map((v: VNode<{ label?: string }>) =>
    v.type === "h4"
      ? `[${wordsOf(v)}]`
      : (v.props.label ?? (v.type as () => null).name)
  );

test("a row is found by its title, its words, its options, its keys and its controls' names, in any case and order", () => {
  expect(left("theme")).toEqual(["[Look]", "Theme", "Own"]);
  expect(left("DARK")).toEqual(["[Look]", "Theme", "Own"]);
  expect(left("bars folds")).toEqual(["[Look]", "Auto zen", "Own"]);
  expect(left("alt")).toEqual(["[Look]", "Auto zen", "Own"]);
  expect(left("volume")).toEqual(["[Sound]", "Chime", "Own"]);
});

test("a group's title finds its rows, and shows once, over the ones left; an empty group goes with its title", () => {
  expect(left("look")).toEqual(["[Look]", "Theme", "Auto zen", "Own"]);
  expect(left("sound glass")).toEqual(["[Sound]", "Chime", "Own"]);
  expect(left("ferry")).toEqual(["Own"]);
});

test("every word typed is wanted; a row keeps its place in the page by its name, whatever leaves above it", () => {
  expect(holds("Auto zen", typedIn("zen full"))).toBe(false);
  expect(holds("Auto zen", typedIn("  "))).toBe(true);
  const keyOf = (q: string) =>
    found(rows, typedIn(q)).find((v) => wordsOf(v).includes("Chime"))?.key;
  expect(keyOf("chime")).toBe(keyOf("bell"));
});
