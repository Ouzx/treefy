import { expect, test } from "vitest";

import type { Anchor } from "../../types";
import { IDLE, idOf, nameOf, notedOn, Spent, thrown } from "./names";

const el = (classes = "", keys?: string, tag = "button") => ({
  tag,
  keys,
  classes: classes.split(" ").filter(Boolean),
});

test("a control's name is its own in the code: its key's action, else its class; one with only general classes, under the part it's in", () => {
  expect(nameOf([el("btn qu-open", "in,open")])).toBe("in");
  expect(nameOf([el("btn small qu-open")])).toBe("qu-open");
  expect(
    nameOf([
      el("btn small primary"),
      el("", undefined, "div"),
      el("tc-left on"),
    ])
  ).toBe("tc-left>btn");
  expect(nameOf([el("", undefined, "summary"), el("qu-fold")])).toBe(
    "qu-fold>summary"
  );
  expect(nameOf([el("btn small")])).toBe("btn");
});

test("a change's id is the same each time, another for another project, change or secret, and in letters and digits alone", async () => {
  const id = await idOf("secret", "tea-timer", "branch:wt/lid");
  expect(id).toMatch(/^[a-z0-9]{12}$/);
  expect(await idOf("secret", "tea-timer", "branch:wt/lid")).toBe(id);
  const others = await Promise.all([
    idOf("another", "tea-timer", "branch:wt/lid"),
    idOf("secret", "ferry", "branch:wt/lid"),
    idOf("secret", "tea-timer", "branch:wt/cup"),
    idOf("secret", "tea-timerbranch:wt/lid", ""),
  ]);
  expect(new Set([id, ...others]).size).toBe(5);
});

test("the kind of place a note is on, never which", () => {
  const doc = "docs/brew.md";
  const file = "src/lid.ts";
  for (const [at, kind] of [
    [{ doc, node: "Pour" }, "node"],
    [{ file, lines: [1, 2], quote: "x" }, "lines"],
    [{ file, symbol: "lid" }, "lines"],
    [{ file }, "file"],
    [{ doc }, "doc"],
    [{ pr: "pr:7" }, "pr"],
    [{ pr: "pr:7", text: "description", node: "Pour" }, "description"],
    [{ text: "message" }, "message"],
    [{ quote: "a word" }, "words"],
    [undefined, "none"],
  ] as const) {
    expect(notedOn(at as Anchor | undefined)).toBe(kind);
  }
});

test("nothing that isn't a class of ours is a name: not a color, a path, nor a class with a capital or a dot", () => {
  expect(nameOf([el("Refund_Once src/pay.ts x.y btn"), el("dmsg")])).toBe(
    "dmsg>btn"
  );
});

test("time spent on a page: each stretch between two signs of you, but the ones you were away", () => {
  const t = new Spent(0);
  t.saw(5000);
  t.saw(9000);
  // Gone for lunch
  t.saw(9000 + IDLE + 1);
  t.saw(9000 + IDLE + 2001);
  expect(t.take(9000 + IDLE + 3001)).toBe(12_000);
  expect(t.take(9000 + IDLE + 3001)).toBe(0);
  // The window hidden, then back: the time between isn't the page's
  t.back(9000 + IDLE + 9001);
  expect(t.take(9000 + IDLE + 9501)).toBe(500);
});

test("a page error is told by its kind and its place in the built page, never its words", () => {
  const broke = new TypeError("no order src/pay.ts:3:1");
  // As the server serves its files: beside the page
  broke.stack =
    "TypeError: no order src/pay.ts:3:1\n    at pay (http://127.0.0.1:8733/index-Bx_9.js:12:3456)\n    at x (http://127.0.0.1:8733/other.js:1:2)";
  expect(thrown(broke)).toEqual({
    name: "TypeError",
    place: "index-Bx_9.js:12:3456",
  });
  broke.stack = "at pay (http://127.0.0.1:8733/assets/index-Bx_9.js:1:2)";
  expect(thrown(broke)?.place).toBe("index-Bx_9.js:1:2");
  broke.stack = "Error: x";
  broke.name = "no order";
  expect(thrown(broke)).toEqual({ name: "Error" });
  expect(thrown("a word thrown")).toEqual({ name: "Error" });
});

test("a notice of the browser's, which brings no error, is none: a resize told a frame late, as a card folds after its check", () => {
  // What Chromium's event holds for "ResizeObserver loop completed with undelivered notifications."
  expect(thrown(null)).toBeUndefined();
  expect(thrown(undefined)).toBeUndefined();
});
