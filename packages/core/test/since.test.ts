import { describe, expect, test, vi } from "vitest";

import { lastReviewed, movedSince } from "../src";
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

describe("movedSince: a hunk as a diff from what it was when you checked it", () => {
  test("a line that came since is added, one you read that's gone is removed, the rest are as you left them", () => {
    expect(
      movedSince(
        [" a", "-old", "+one", "+two", " z"],
        [" a", "-old", "+one", "+2", "+three", " z"]
      )
    ).toEqual([" a", " one", "-two", "+2", "+three", " z"]);
  });

  test("a line the change takes away only now is removed, one it no longer takes away is back", () => {
    expect(
      movedSince([" a", " b", "-c", " d"], [" a", "-b", " c", " d"])
    ).toEqual([" a", "-b", "+c", " d"]);
  });

  test("a hunk grown past what you read: the lines around it now are the file's, what it changes there is new", () => {
    expect(
      movedSince([" a", "+b", " c"], [" a", "+b", " c", "-d", "+e", " f"])
    ).toEqual([" a", " b", " c", "-d", "+e", " f"]);
    // And one that shrank says nothing of the lines it no longer holds
    expect(
      movedSince([" a", "+b", " c", " d"], [" a", "+b", "+x", " c"])
    ).toEqual([" a", " b", "+x", " c"]);
  });

  test("only lines around it moved, as a rebase brings them: nothing of its own did", () => {
    expect(
      movedSince([" a", "-b", "+c", " d"], [" other", "-b", "+c", " d"])
    ).toEqual([" other", " c", " d"]);
  });

  test("a file's last line without its newline is no line", () => {
    expect(
      movedSince(["+a", "\\ No newline at end of file"], ["+a", "+b"])
    ).toEqual([" a", "+b"]);
  });
});

describe("lastReviewed: the earlier version of a hunk you reviewed", () => {
  test("one that has grown to many times what you read, all of that still in it", () => {
    const read = { lines: [" a", "-x", "+b", " c"], at: "2026-12-01" };
    const more = Array.from({ length: 20 }, (_, i) => `+${i}`);
    expect(lastReviewed([" a", "-x", "+b", " c", ...more], [read])).toBe(read);
    expect(
      lastReviewed([" a", "-x", "+B", " c", ...more], [read])
    ).toBeUndefined();
  });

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

  test("a mark of a line or two is passed over by its length alone, as is one of more than twice the lines", () => {
    const now = Array.from({ length: 9 }, (_, i) => `+${i}`);
    const few = { lines: now.slice(0, 2), rev: "r1", at: at(9) };
    const many = {
      lines: [...now, ...now.map((l) => `${l}!`), "+x"],
      rev: "r3",
      at: at(10),
    };
    const half = { lines: now.slice(0, 5), rev: "r2", at: at(8) };
    vi.mocked(merge).mockClear();
    expect(lastReviewed(now, [few, many])).toBeUndefined();
    expect(merge).not.toHaveBeenCalled();
    expect(lastReviewed(now, [few, half])).toBe(half);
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
    expect(lastReviewed(now, [a, b])).toBe(b);
    expect(merge).toHaveBeenCalledTimes(2);
    // A check elsewhere asks again, of the same two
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
