import { expect, test } from "vitest";

import {
  changed,
  count,
  hits,
  markers,
  matches,
  mustRead,
  parse,
} from "../src";
import { t } from "./shape";

const root = parse(
  t(
    "Root",
    "├── 1. `run(x)` ① here",
    "│     a note ②",
    "│   └── child ①",
    "└── other"
  )
).roots[0]!;
const [first, other] = root.children as [typeof root, typeof root];

test("count: how many lines a closed line holds", () => {
  expect([count(root), count(first), count(other)]).toEqual([3, 1, 0]);
});

test("markers: the markers on a line and its notes", () => {
  expect(markers(first)).toEqual(["①", "②"]);
  expect(markers(other)).toEqual([]);
});

test("matches: search reads a line and its notes, code without backticks, in any case", () => {
  expect(matches(first, "RUN(X) ①")).toBe(true);
  expect(matches(first, "a note")).toBe(true);
  expect(matches(first, "here a note")).toBe(false);
  expect(matches(other, "run")).toBe(false);
  expect(matches(other, "")).toBe(true);
});

test("changed: whether a line inside a node was added or removed", () => {
  const tree = parse(
    t(
      "```diff",
      " Root",
      " ├── a",
      "+│   └── new",
      " ├── b",
      "-│     old note",
      " ├── c",
      "+│",
      " │   └── d",
      " └── e",
      "```"
    )
  );
  expect(tree.roots[0]!.children.map(changed)).toEqual([
    true,
    true,
    true,
    false,
  ]);
  expect(changed(tree.roots[0]!)).toBe(true);
});

test("hits: where a query matches, in any case, as positions in the text as written", () => {
  expect(hits("İstanbul ofisi", "ofis")).toEqual([[9, 13]]);
  expect(hits("a.b A.B axb", "A.b")).toEqual([
    [0, 3],
    [4, 7],
  ]);
  expect(hits("anything", "")).toEqual([]);
});

test("mustRead: the nodes a marker the legend names must read is on, its line or a note, and every node under them", () => {
  const tree = parse(
    t(
      "Legend: ① must read · ② shipped",
      "Pay",
      "├── 1. charge the card ① → src/pay.ts#charge",
      "│   └── retry once",
      "├── 2. send the receipt ②",
      "│     its words are ①",
      "└── 3. log it"
    )
  );
  expect([...mustRead(tree)].sort()).toEqual(["0.0", "0.0.0", "0.1"]);
});

test("mustRead: must-read in any case, beside another name for the same marker; a legend with no such name marks none", () => {
  const named = (legend: string) => [
    ...mustRead(parse(t(legend, "Root", "└── auth ③"))),
  ];
  expect(named("Legend: ③ Must-Read")).toEqual(["0.0"]);
  expect(named("Legend: ③ auth · ③ must read")).toEqual(["0.0"]);
  expect(named("Legend: ③ must reader")).toEqual([]);
  expect(named("Legend: ③ shipped")).toEqual([]);
});
