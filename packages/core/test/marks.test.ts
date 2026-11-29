import { describe, expect, test } from "vitest";

import { changeMark, hunkMarks, reviewedIn, reviewFile } from "../src";
import type { FileChange, Reviewed } from "../src";

const hunk = (lines: string[], at = 1) => ({
  old: at,
  oldLines: lines.filter((l) => l[0] !== "+").length,
  new: at,
  newLines: lines.filter((l) => l[0] !== "-").length,
  context: "",
  lines,
});
const file = (path: string, ...hunks: string[][]): FileChange => ({
  path,
  status: "modified",
  hunks: hunks.map((l, i) => hunk(l, 1 + i * 20)),
});
const mine = (over: Partial<Reviewed> = {}): Reviewed => ({
  marks: [],
  marked: {},
  answers: {},
  ...over,
});

describe("reviewFile: the store's review.json as every part reads it", () => {
  const path = "/repo/.git/treefy/review.json";
  const text = JSON.stringify({
    version: 1,
    projects: { lib: { entries: { "branch:x": mine({ marks: ["c:a:1"] }) } } },
  });

  test("a repo's entries by its path from the home's root; none for another repo, or no file", () => {
    expect(reviewedIn(text, path, "lib")["branch:x"]!.marks).toEqual(["c:a:1"]);
    expect(reviewedIn(text, path, "")).toEqual({});
    expect(reviewedIn(undefined, path, "")).toEqual({});
  });

  test("a version it doesn't know, or text that isn't JSON, is an error that names the file", () => {
    expect(() => reviewFile('{"version":2}', path)).toThrow(
      `${path} is version 2`
    );
    expect(() => reviewFile("nope", path)).toThrow();
  });
});

describe("hunkMarks: what your review says of each code change", () => {
  const a = file("src/a.ts", [" x", "-old", "+new", " y"], [" p", "+q"]);
  const [h0, h1] = a.hunks.map((h) => h.lines);
  const key = (f: FileChange, i: number) => changeMark(f, i);

  test("no review of the entry, nothing marked: no marks", () => {
    expect(hunkMarks([a], undefined).size).toBe(0);
    expect(hunkMarks([a], mine()).size).toBe(0);
  });

  test("a change whose mark is in the review is reviewed, with when it was marked", () => {
    const marks = hunkMarks(
      [a],
      mine({
        marks: [key(a, 0)],
        marked: {
          [key(a, 0)]: { rev: "r", at: "2026-11-25T10:00:00.000Z" },
        },
      })
    );
    expect([...marks]).toEqual([
      ["src/a.ts:0", { state: "reviewed", at: "2026-11-25T10:00:00.000Z" }],
    ]);
  });

  test("a change that reads otherwise than the one you marked is changed since, with what you marked; one with no earlier version, or too unlike it, has no mark", () => {
    const before = file("src/a.ts", [" x", "-old", "+new", " y", "+extra"]);
    const then = {
      rev: "r1",
      at: "2026-11-25T10:00:00.000Z",
      file: "src/a.ts",
      lines: before.hunks[0]!.lines,
    };
    const review = mine({
      marks: [key(before, 0)],
      marked: { [key(before, 0)]: then },
    });
    expect([...hunkMarks([a], review)]).toEqual([
      ["src/a.ts:0", { state: "since", was: then }],
    ]);
    expect(h0).toBeDefined();
    expect(h1).toBeDefined();
    const other = file("src/b.ts", [" x", "-old", "+new", " y"]);
    expect(hunkMarks([other], review).size).toBe(0);
  });

  test("a mark whose change is still in the review is no earlier version of another", () => {
    const b = file(
      "src/a.ts",
      [" x", "-old", "+new", " y"],
      [" x", "-old", "+new", " z"]
    );
    const kept = {
      rev: "r",
      at: "2026-11-25T10:00:00.000Z",
      file: "src/a.ts",
      lines: b.hunks[0]!.lines,
    };
    const review = mine({ marks: [key(b, 0)], marked: { [key(b, 0)]: kept } });
    expect([...hunkMarks([b], review).keys()]).toEqual(["src/a.ts:0"]);
  });
});
