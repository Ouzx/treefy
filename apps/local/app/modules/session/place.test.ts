import { describe, expect, test } from "vitest";

import { beside, mustIn } from "./place";

const win = { left: 0, top: 0, right: 1440, bottom: 900 };
const words = (left: number, top: number) => ({
  left,
  top,
  right: left + 80,
  bottom: top + 20,
});

describe("a note's box, beside what it's on", () => {
  test("under the words; over them near the window's foot, never on them", () => {
    expect(beside(words(400, 300), 360, 40, win)).toEqual({
      x: 400,
      y: 326,
      up: false,
    });
    expect(beside(words(400, 860), 360, 40, win)).toEqual({
      x: 400,
      y: 814,
      up: true,
    });
  });

  test("whole in the window at each edge, on a phone too", () => {
    expect(beside(words(1400, 300), 360, 40, win).x).toBe(1072);
    expect(beside(words(-20, 300), 360, 40, win).x).toBe(8);
    // Scrolled away from what it's on, it stays in sight
    expect(beside(words(400, -500), 360, 40, win).y).toBe(8);
    expect(beside(words(400, 3000), 360, 40, win, false).y).toBe(852);
    const phone = { left: 0, top: 0, right: 390, bottom: 844 };
    expect(beside(words(200, 300), 374, 40, phone).x).toBe(8);
  });

  test("over a phone's keyboard: the part of the window in sight is the window", () => {
    const typing = { left: 0, top: 0, right: 390, bottom: 480 };
    const at = beside(words(20, 460), 374, 40, typing);
    expect(at).toEqual({ x: 8, y: 414, up: true });
    // The page panned under the keyboard: from where the part in sight starts
    expect(
      beside(words(20, 700), 374, 40, { ...typing, top: 300, bottom: 780 }).y
    ).toBe(726);
  });

  test("the side it opened on is kept as it grows, up from the words when over them", () => {
    expect(beside(words(400, 860), 360, 120, win, true).y).toBe(734);
    expect(beside(words(400, 700), 360, 300, win, false).y).toBe(592);
  });
});

test("a note that starts with an exclamation mark and a space is a must-fix; code that starts with one is itself", () => {
  expect(mustIn({ text: "! ring it" })).toEqual({
    text: "ring it",
    must: true,
  });
  expect(mustIn({ text: "!done is wrong" })).toEqual({
    text: "!done is wrong",
  });
  expect(mustIn({ text: "so! ring it" })).toEqual({ text: "so! ring it" });
  expect(mustIn({ text: "go", must: true })).toEqual({
    text: "go",
    must: true,
  });
});
