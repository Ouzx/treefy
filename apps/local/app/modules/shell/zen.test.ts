import { describe, expect, test } from "vitest";

import { DOWN, msOf, riseStep, UP, zenStep } from "./zen";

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

  test("a pane moved by its own height, cards above it drawn shorter or taller than guessed, is no scroll of yours: no turn, no run", () => {
    const at = { top: 600, run: 200, height: 9000 };
    const go = (top: number, height: number) =>
      zenStep(true, at, top, { user: true, typing: false, height });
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

describe("Squeeze more: a header squeezed to a line, whole again as you scroll up (ADR-149)", () => {
  const mine = { user: true, typing: false };

  test("a small run up brings it back, a longer one down slims it, less than either changes nothing", () => {
    expect(riseStep(false, { top: 500, run: -UP }, mine)).toBe(true);
    expect(riseStep(false, { top: 500, run: 1 - UP }, mine)).toBe(false);
    expect(riseStep(true, { top: 500, run: DOWN }, mine)).toBe(false);
    expect(riseStep(true, { top: 500, run: DOWN - 1 }, mine)).toBe(true);
  });

  test("up to the page's top, however short the way; a scroll of the app's, or as you type, turns nothing", () => {
    expect(riseStep(false, { top: 0, run: -3 }, mine)).toBe(true);
    expect(riseStep(false, { top: 0, run: 0 }, mine)).toBe(false);
    for (const not of [
      { user: false, typing: false },
      { user: true, typing: true },
    ]) {
      expect(riseStep(false, { top: 0, run: -900 }, not)).toBe(false);
      expect(riseStep(true, { top: 900, run: 900 }, not)).toBe(true);
    }
  });
});
