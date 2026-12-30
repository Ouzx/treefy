import { describe, expect, test } from "vitest";

import { respaced, spaceOnly } from "./moves";

/** Whether a hunk's changes are whitespace alone, in a language that takes indentation for nothing. */
const only = (...lines: string[]) => spaceOnly(lines, "src/a.ts");

describe("whitespace: changes that only move spaces", () => {
  test("a hunk whose lines are the same, in the same order, but for indentation, longer runs of spaces, line ends and blank lines", () => {
    expect(only("-  a = 1", "-b", "+    a = 1", "+  b", " c")).toBe(true);
    expect(only("-  a  = 1 ", "+\ta = 1")).toBe(true);
    expect(only('-x := 1   // one "a  b"', '+x := 1 // one "a  b"')).toBe(true);
    expect(only(" a", "+", " b", "-", " c")).toBe(true);
    expect(only("-a\r", "+a")).toBe(true);
    expect(only("-a", "\\ No newline at end of file", "+a")).toBe(true);
    expect(only("-a = 1", "+a = 2")).toBe(false);
    expect(only(" a")).toBe(false);
  });

  test("space that changes what code does is a change", () => {
    // A line joined to the comment over it, or cut in two
    expect(only("-// note", "-run()", "+// note run()")).toBe(false);
    expect(only("-return a", "+return", "+  a")).toBe(false);
    // Two words made one, a space new between two signs, or within a text
    expect(only("-x y", "+xy")).toBe(false);
    expect(only("-a > = b", "+a >= b")).toBe(false);
    expect(only('-say("a  b")', '+say("a b")')).toBe(false);
    // The same line past another
    expect(only("-  a()", " b()", "+a()")).toBe(false);
    // Spaces that aren't: a no-break one
    expect(only("-a b", "+a\u00A0b")).toBe(false);
  });

  test("where it may mean something it's a change: other languages, and what may be a text over several lines or a line that goes on", () => {
    for (const path of ["a.py", "a.yml", "a.md", "Makefile", "a.sh", "a.vue"]) {
      expect(spaceOnly(["-    b()", "+b()"], path)).toBe(false);
      expect(respaced(["-    b()", "+b()"], path).size).toBe(0);
    }
    for (const near of [" const a = `", ' """', ' say("one', " #define A \\"]) {
      expect(only(near, "-    b", "+  b")).toBe(false);
      expect(respaced([near, "-    b", "+  b"], "a.ts").size).toBe(0);
    }
  });

  test("respaced: in a run of removed lines and the added ones after it, each pair the same but for whitespace, the added line by its removed one", () => {
    expect([
      ...respaced(["-  a", "-x = 1", "+    a", "+x = 2", " c"], "a.ts"),
    ]).toEqual([[2, 0]]);
  });
});
