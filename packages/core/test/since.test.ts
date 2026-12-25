import { describe, expect, test, vi } from "vitest";

import { lastReviewed, priorOf, since } from "../src";
import { merge } from "../src/diff";

// The line diff, counted: an earlier mark is compared with a hunk once
vi.mock(import("../src/diff"), async (real) => {
  const diff = await real();
  // A mock of a generic function types as the function with its type parameter unknown
  return {
    ...diff,
    merge: vi.fn<typeof diff.merge>(diff.merge) as typeof diff.merge,
  };
});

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

  test("a mark that can't share half the longer of the two is passed over by its length alone", () => {
    const now = Array.from({ length: 9 }, (_, i) => `+${i}`);
    const few = { lines: now.slice(0, 4), rev: "r1", at: at(9) };
    const half = { lines: now.slice(0, 5), rev: "r2", at: at(8) };
    vi.mocked(merge).mockClear();
    expect(lastReviewed(now, [few])).toBeUndefined();
    expect(merge).not.toHaveBeenCalled();
    expect(lastReviewed(now, [few, half])).toBe(half);
  });

  test("a hunk whose lines are all as you reviewed them has nothing since, though its mark is another, as its file was made executable", () => {
    const lines = ["-a", "+b"];
    const marked = {
      "c:a.sh:x": { file: "a.sh", lines, rev: "r1", at: at(9) },
    };
    expect(priorOf(new Set(), marked, "a.sh", [...lines])).toBeUndefined();
    expect(priorOf(new Set(), marked, "a.sh", ["-a", "+b", "+c"])).toBe(
      marked["c:a.sh:x"]
    );
  });

  test("each mark is compared with a hunk's lines once: a check elsewhere, which keeps both, diffs neither again", () => {
    const now = ["+one", "+two", "+three", "+four"];
    const a = {
      file: "f.ts",
      lines: ["+one", "+two", "+old"],
      rev: "r1",
      at: at(9),
    };
    const b = {
      file: "f.ts",
      lines: ["+one", "+two", "+three"],
      rev: "r2",
      at: at(10),
    };
    vi.mocked(merge).mockClear();
    expect(priorOf(new Set(), { a, b }, "f.ts", now)).toBe(b);
    expect(merge).toHaveBeenCalledTimes(2);
    // A check elsewhere: a new record of the marks, these two in it as they were
    const other = { file: "g.ts", lines: ["+x"], rev: "r3", at: at(11) };
    expect(priorOf(new Set(), { a, b, other }, "f.ts", now)).toBe(b);
    expect(lastReviewed(now, [a, b])).toBe(b);
    expect(merge).toHaveBeenCalledTimes(2);
    // Another hunk's lines, or a mark made since, are compared
    expect(lastReviewed([...now], [a, b])).toBe(b);
    expect(merge).toHaveBeenCalledTimes(4);
    const c = { ...b, at: at(11) };
    expect(lastReviewed(now, [a, b, c])).toBe(c);
    expect(merge).toHaveBeenCalledTimes(5);
  });
});
