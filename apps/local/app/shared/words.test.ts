import { describe, expect, test } from "vitest";

import { diffWords, wordMarks } from "./words";

describe("diffWords: the words two versions of a line differ by", () => {
  test("a word swapped is marked on both sides, by its characters", () => {
    expect(diffWords("const a = 1", "const b = 1")).toEqual([
      [[6, 7]],
      [[6, 7]],
    ]);
  });

  test("words added next to each other make one mark; the old side keeps none", () => {
    expect(diffWords("foo(bar)", "foo(bar, baz)")).toEqual([[], [[7, 12]]]);
  });

  test("an emoji swapped is marked whole, never the half two of them share", () => {
    expect(diffWords("a 🟢 b", "a 🔴 b")).toEqual([[[2, 4]], [[2, 4]]]);
  });

  test("lines too unlike to compare word by word get no marks", () => {
    expect(diffWords("return x", "throw y")).toBeUndefined();
  });
});

describe("wordMarks: which lines of a hunk to mark, and where", () => {
  test("a run of removed lines pairs with the run of added lines after it, line by line", () => {
    const marks = wordMarks([
      "-a = 1",
      "-b = 2",
      "+a = 3",
      "+b = 2",
      "+c = 4",
      " d",
    ]);
    expect([...marks]).toEqual([
      [0, [[4, 5]]],
      [2, [[4, 5]]],
    ]);
  });

  test("added lines with nothing removed before them, and context, get none", () => {
    expect(wordMarks([" a", "+b", "+c"]).size).toBe(0);
  });
});
