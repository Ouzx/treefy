import { describe, expect, test } from "vitest";

import { across, spring, wanted } from "./camera";

describe("the camera's spring", () => {
  /** What's left after so many ms, a frame of `by` ms at a time. */
  const after = (left: number, v: number, ms: number, by: number) => {
    let at = { left, v };
    for (let t = 0; t < ms; t += by) {
      at = spring(at.left, at.v, by);
    }
    return at;
  };

  test("it comes to what's picked in about a quarter of a second, and never goes past it", () => {
    let at = { left: 400, v: 0 };
    for (let t = 0; t < 1000; t += 16) {
      at = spring(at.left, at.v, 16);
      expect(at.left).toBeGreaterThanOrEqual(0);
    }
    expect(after(400, 0, 256, 16).left).toBeLessThan(400 * 0.05);
  });

  test("late frames land where the ones they stood for would have", () => {
    const [often, rarely] = [
      after(400, 300, 192, 16),
      after(400, 300, 192, 48),
    ];
    expect(often.left).toBeCloseTo(rarely.left, 6);
    expect(often.v).toBeCloseTo(rarely.v, 6);
  });

  test("a new pick bends the way it's on: its speed is kept, not started over", () => {
    const at = after(400, 0, 96, 16);
    const [bent, anew] = [
      spring(at.left + 32, at.v, 16),
      spring(at.left + 32, 0, 16),
    ];
    expect(at.v).toBeGreaterThan(1000);
    expect(at.left + 32 - bent.left).toBeGreaterThan(
      2 * (at.left + 32 - anew.left)
    );
  });
});

describe("where a list's camera wants the pick", () => {
  test("in the calm middle it moves and the view doesn't", () => {
    for (const at of [0.25, 0.4, 0.6]) {
      expect(wanted(at, 1)).toBeUndefined();
      expect(wanted(1 - at, -1)).toBeUndefined();
    }
  });

  test("out of it, it's brought to where more of what's ahead is in sight than of what's behind", () => {
    expect(wanted(0.7, 1)).toEqual({ way: 1, to: 0.4 });
    expect(wanted(0.3, -1)).toEqual({ way: -1, to: 0.6 });
    // However far off a hand had scrolled it, by the way it's walked now
    expect(wanted(-3, 1)).toEqual({ way: 1, to: 0.4 });
    expect(wanted(9, -1)).toEqual({ way: -1, to: 0.6 });
  });

  test("on its way it stays with the pick; turned back in the calm, it settles as it meant to", () => {
    expect(wanted(0.45, 1, 1)).toEqual({ way: 1, to: 0.4 });
    expect(wanted(0.45, -1, 1)).toEqual({ way: 1, to: 0.4 });
    expect(wanted(0.3, -1, 1)).toEqual({ way: -1, to: 0.6 });
  });
});

describe("a deep tree, sideways", () => {
  test("words in sight stay where they are", () => {
    expect(across(40, 200, 300, 0)).toBe(0);
    expect(across(260, 400, 300, 180)).toBe(180);
  });

  test("words out of it come in whole, with room for what hangs deeper", () => {
    expect(across(260, 400, 300, 0)).toBe(175);
    // Too long for the pane, they show from their start
    expect(across(260, 900, 300, 0)).toBe(236);
  });

  test("back up where they fit at the left, it goes home", () => {
    expect(across(40, 200, 300, 175)).toBe(0);
  });
});
