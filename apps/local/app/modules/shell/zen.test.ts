import { describe, expect, test } from "vitest";

import { DOWN, msOf, UP, zenStep } from "./zen";

/** The bars' state after scrolling a main area from the first of these tops through the rest, by input or by the app, typing or not. */
const through = (
  [from = 0, ...tops]: number[],
  { zen = false, user = true, typing = false } = {}
) => {
  let at = { top: from, run: 0 };
  let on = zen;
  for (const top of tops) {
    ({ zen: on, at } = zenStep(on, at, top, { user, typing }));
  }
  return on;
};

describe("auto zen: a page's main area scrolled, the bars folded away or brought back (ADR-120)", () => {
  test("down past the threshold folds them away; less than it, they stay", () => {
    expect(through([200, 200 + DOWN])).toBe(true);
    expect(through([200, 200 + DOWN - 1])).toBe(false);
    // A run is counted from where the way last turned, in steps however small
    expect(through([200, 210, 220, 230, 240, 250])).toBe(true);
  });

  test("a small scroll up brings them back; less than it, they stay away", () => {
    expect(through([600, 600 - UP], { zen: true })).toBe(false);
    expect(through([600, 600 - UP + 1], { zen: true })).toBe(true);
    // Down, then a little up: the run starts again from the turn
    expect(through([200, 300, 300 - UP])).toBe(false);
    expect(through([200, 300, 300 - UP + 1])).toBe(true);
  });

  test("at the top they show, however it got there", () => {
    expect(through([300, 0], { zen: true })).toBe(false);
    expect(through([300, 0], { zen: true, user: false })).toBe(false);
    expect(through([300, 0], { zen: true, typing: true })).toBe(false);
  });

  test("while you type in a field, nothing turns them", () => {
    expect(through([200, 600], { typing: true })).toBe(false);
    expect(through([600, 200], { zen: true, typing: true })).toBe(true);
  });

  test("a scroll no input made, the app's own as a page opens at a change, turns nothing but at the top", () => {
    expect(through([0, 900], { user: false })).toBe(false);
    expect(through([900, 300], { zen: true, user: false })).toBe(true);
  });

  test("a main area never scrolled before starts at its top: a first scroll down is a run down", () => {
    expect(through([0, DOWN])).toBe(true);
    expect(through([0, DOWN - 1])).toBe(false);
  });
});

describe("zen's slide: its length from the motion token, in any browser", () => {
  test("milliseconds or seconds, as the token is written", () => {
    expect(msOf("250ms")).toBe(250);
    expect(msOf(" 0.25s")).toBe(250);
  });
});
