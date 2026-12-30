import { describe, expect, test } from "vitest";

import { changeMark, hash, reviewFile } from "../src";
import type { FileChange, Hunk, Reviewed } from "../src";
import { cost } from "./fixture";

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
    expect(
      reviewFile(text, path).projects.lib?.entries["branch:x"]!.marks
    ).toEqual(["c:a:1"]);
    expect(reviewFile(text, path).projects[""]).toBeUndefined();
    expect(reviewFile(undefined, path).projects).toEqual({});
  });

  test("a version it doesn't know, or text that isn't JSON, is an error that names the file", () => {
    expect(() => reviewFile('{"version":2}', path)).toThrow(
      `${path} is version 2`
    );
    expect(() => reviewFile("nope", path)).toThrow(`${path} can't be read: `);
  });
});

describe("changeMark: a code change's mark, by its file and what it says", () => {
  const hunk = (...lines: string[]): Hunk => ({
    old: 1,
    oldLines: 1,
    new: 1,
    newLines: 1,
    context: "",
    lines,
  });
  const file = (...hunks: Hunk[]): FileChange => ({
    path: "src/a.ts",
    status: "modified",
    hunks,
  });

  test("a hunk's mark is its file and a hash of its lines; marks made before stay the same", () => {
    const f = file(hunk(" a", "-b", "+c"), hunk(" x", "-y", "+z"));
    expect([changeMark(f, 0), changeMark(f, 1)]).toEqual([
      "c:src/a.ts:zea519",
      "c:src/a.ts:u45ryu",
    ]);
  });

  test("a hunk repeated in its file gets its own mark: the second and later of the same lines are numbered", () => {
    const same = hunk(" a", "-b", "+c");
    const f = file(same, hunk(" x", "-y", "+z"), { ...same }, { ...same });
    expect([0, 1, 2, 3].map((i) => changeMark(f, i))).toEqual([
      "c:src/a.ts:zea519",
      "c:src/a.ts:u45ryu",
      "c:src/a.ts:zea519:2",
      "c:src/a.ts:zea519:3",
    ]);
  });

  test("a file of thousands of changes has its marks in one pass, each repeat numbered", async () => {
    const f = file(
      ...Array.from({ length: 10_000 }, (_, i) => hunk(" a", `+${i % 5000}`))
    );
    const marks = new Set<string>();
    expect(
      await cost(() => f.hunks.forEach((_, i) => marks.add(changeMark(f, i))))
    ).toBeLessThan(100);
    expect(marks.size).toBe(10_000);
  });

  test("a file made executable after its lines were checked is to check again: with its first change, or alone", () => {
    const f = file(hunk(" a", "-b", "+c"), hunk(" x", "-y", "+z"));
    const now = { ...f, executable: true };
    expect([changeMark(now, 0), changeMark(now, 1)]).toEqual([
      "c:src/a.ts:zea519:+x",
      "c:src/a.ts:u45ryu",
    ]);
    expect(changeMark({ ...file(), executable: false }, -1)).toBe(
      "c:src/a.ts:modified:-x"
    );
  });

  test("a binary's mark follows its content: a hash of its new blob id; with none, its status", () => {
    const png = (blob?: string): FileChange => ({
      path: "logo.png",
      status: "modified",
      binary: true,
      ...(blob && { blob }),
      hunks: [],
    });
    expect(changeMark(png("2222222"), -1)).toBe(
      `c:logo.png:${hash("2222222")}`
    );
    expect(changeMark(png("2222222"), -1)).not.toBe(
      changeMark(png("3333333"), -1)
    );
    expect(changeMark(png(), -1)).toBe("c:logo.png:modified");
  });
});
