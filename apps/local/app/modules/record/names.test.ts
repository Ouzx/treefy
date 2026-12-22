import { expect, test } from "vitest";

import { IDLE, nameOf, placeOf, Spent } from "./names";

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

test("a page error's place is in the built page, its file, line and column, never its words", () => {
  expect(
    placeOf(
      "TypeError: no order src/pay.ts:3:1\n    at pay (http://127.0.0.1:8733/assets/index-Bx_9.js:12:3456)\n    at x (http://127.0.0.1:8733/assets/other.js:1:2)"
    )
  ).toBe("index-Bx_9.js:12:3456");
  expect(placeOf("Error: x")).toBeUndefined();
  expect(placeOf(undefined)).toBeUndefined();
});
