import { expect, test } from "vitest";

import { sumOf, Stretches } from "./stretches";

const MIN = 60_000;

test("the time between two signs of you counts while the pause is no longer than it may be, and not at all when it is", () => {
  const t = new Stretches(5 * MIN);
  t.saw(0);
  t.saw(2 * MIN);
  // A pause of four minutes is reading
  t.saw(6 * MIN);
  expect(t.take()).toEqual([[0, 6 * MIN]]);
  // One of six isn't, none of it
  t.saw(12 * MIN);
  expect(t.take()).toEqual([]);
  t.saw(13 * MIN);
  expect(t.take()).toEqual([[12 * MIN, 13 * MIN]]);
});

test("you leave at a moment that counts, unless you were gone before it; nothing counts till you're back", () => {
  const t = new Stretches(5 * MIN);
  t.saw(0);
  t.leave(3 * MIN);
  expect(t.take()).toEqual([[0, 3 * MIN]]);
  t.saw(60 * MIN);
  t.saw(61 * MIN);
  expect(t.take()).toEqual([[60 * MIN, 61 * MIN]]);
  // The last sign, then six minutes of nothing before another window came in front
  t.leave(67 * MIN);
  expect(t.take()).toEqual([]);
  // Left twice, as a page hidden and then closed is, says nothing more
  t.leave(68 * MIN);
  expect(t.take()).toEqual([]);
});

test("a stretch taken goes on from there, so no part of it is told twice", () => {
  const t = new Stretches(5 * MIN);
  t.saw(0);
  t.saw(MIN);
  expect(sumOf(t.take())).toBe(MIN);
  t.saw(3 * MIN);
  expect(t.take()).toEqual([[MIN, 3 * MIN]]);
});

test("a clock set back starts a stretch of its own, never one that ends before it begins", () => {
  const t = new Stretches(5 * MIN);
  t.saw(10 * MIN);
  t.saw(4 * MIN);
  t.saw(5 * MIN);
  expect(t.take()).toEqual([[4 * MIN, 5 * MIN]]);
});
