import { describe, expect, test } from "vitest";

import { DOWN, msOf, UP, zenStep } from "./zen";

/** The bars' state after scrolling a main area from the first of these tops through the rest: by hand, by a key's move or by the app, typing or not. */
const through = (
  [from = 0, ...tops]: number[],
  {
    zen = false,
    hand = true,
    user,
    typing = false,
  }: { zen?: boolean; hand?: boolean; user?: boolean; typing?: boolean } = {}
) => {
  let at = { top: from, run: 0 };
  let on = zen;
  for (const top of tops) {
    ({ zen: on, at } = zenStep(on, at, top, {
      user: user ?? hand,
      hand,
      typing,
    }));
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

  test("scrolled to the top by hand they show; a step or a node that opens at its top leaves them", () => {
    expect(through([300, 0], { zen: true })).toBe(false);
    expect(through([5, 0], { zen: true })).toBe(false);
    expect(through([300, 0], { zen: true, hand: false })).toBe(true);
    // Mark reviewed, next: a press, then the step after it from its top
    expect(through([300, 0], { zen: true, hand: false, user: true })).toBe(
      true
    );
  });

  test("a key that walks back a change leaves them too; one that walks on folds them, as a scroll does", () => {
    expect(through([900, 300], { zen: true, hand: false, user: true })).toBe(
      true
    );
    expect(through([300, 900], { hand: false, user: true })).toBe(true);
  });

  test("while you type in a field, nothing turns them", () => {
    expect(through([200, 600], { typing: true })).toBe(false);
    expect(through([600, 200], { zen: true, typing: true })).toBe(true);
  });

  test("a scroll no input made, the app's own as a page opens at a change, turns nothing", () => {
    expect(through([0, 900], { hand: false })).toBe(false);
    expect(through([900, 300], { zen: true, hand: false })).toBe(true);
  });

  test("a pane moved by its own height, cards above it drawn shorter or taller than guessed, is no scroll of yours: no turn, no run", () => {
    const at = { top: 600, run: 200, height: 9000 };
    const go = (top: number, height: number) =>
      zenStep(true, at, top, { user: true, hand: true, typing: false, height });
    // The browser held your place: the page 67 px shorter above it, the pane 67 px less scrolled (a pixel off by rounding)
    expect(go(533, 8934)).toEqual({
      zen: true,
      at: { top: 533, run: 200, height: 8934 },
    });
    // Up by hand still brings them back, whatever the height did below
    expect(go(600 - UP, 9000).zen).toBe(false);
    expect(go(600 - UP, 9400).zen).toBe(false);
    // And taller above is no run down
    expect(
      zenStep(false, { top: 600, run: 0, height: 9000 }, 700, {
        user: true,
        hand: true,
        typing: false,
        height: 9100,
      }).zen
    ).toBe(false);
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
