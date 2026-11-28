import { describe, expect, test } from "vitest";

import { lastReviewed, since } from "./since";

describe("since: what changed in a hunk since you reviewed it", () => {
  test("a line diff of its lines then and now: the same, gone and new; a line only around the change that differs moved with the base", () => {
    const then = [" a", "-b", "+B", " c"];
    const now = [" a2", "-b", "+B2", "+X", " c"];
    expect(since(then, now)).toEqual([
      { kind: "gone", line: " a", base: true },
      { kind: "new", line: " a2", base: true },
      { kind: "same", line: "-b", base: false },
      { kind: "gone", line: "+B", base: false },
      { kind: "new", line: "+B2", base: false },
      { kind: "new", line: "+X", base: false },
      { kind: "same", line: " c", base: false },
    ]);
  });

  test("nothing changed: every line the same", () => {
    expect(
      since(["+a", "+b"], ["+a", "+b"]).every((r) => r.kind === "same")
    ).toBe(true);
  });
});

describe("lastReviewed: the earlier version of a hunk you reviewed", () => {
  const at = (h: number) =>
    `2026-11-28T${String(h).padStart(2, "0")}:00:00.000Z`;

  test("of the hunks reviewed in its file, the one sharing most of its lines after the change, half of them at least; the newest on a tie", () => {
    const now = ["+one", "+two", "+three", "+four"];
    const a = { lines: ["+one", "+two", "+old"], rev: "r1", at: at(9) };
    const b = { lines: ["+one", "+two", "+three"], rev: "r2", at: at(10) };
    const c = { lines: ["+one", "+two", "+three"], rev: "r3", at: at(11) };
    const far = { lines: ["+zzz"], rev: "r0", at: at(12) };
    expect(lastReviewed(now, [a, b, c, far])).toBe(c);
    expect(lastReviewed(now, [far])).toBeUndefined();
    expect(lastReviewed(now, [])).toBeUndefined();
  });
});
