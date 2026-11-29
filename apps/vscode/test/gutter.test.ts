import { changeMark } from "@treefy/core";
import type { FileChange, Review, Reviewed } from "@treefy/core";
import { expect, test } from "vitest";

import { gutterOf } from "../src/gutter";

const hunk = (at: number, lines: string[]) => ({
  old: at,
  oldLines: lines.filter((l) => l[0] !== "+").length,
  new: at,
  newLines: lines.filter((l) => l[0] !== "-").length,
  context: "",
  lines,
});
const file: FileChange = {
  path: "src/a.ts",
  status: "modified",
  hunks: [
    hunk(3, [" a", "-b", "+B", " c"]),
    hunk(40, [" x", "+y", " z"]),
    hunk(60, [" p", "-q", " r"]),
  ],
};
const r = { files: [file, { ...file, path: "src/b.ts" }] } as Review;

const mine = (over: Partial<Reviewed>): Reviewed => ({
  marks: [],
  marked: {},
  answers: {},
  ...over,
});

test("a file's changes your review marked, by their lines from 0: reviewed, and changed since you marked them", () => {
  const was = [" x", "+y", "+y2", " z"];
  const old = "c:src/a.ts:old";
  const review = mine({
    marks: [changeMark(file, 0), old],
    marked: {
      [old]: {
        rev: "",
        at: "2026-11-25T10:00:00.000Z",
        file: "src/a.ts",
        lines: was,
      },
      [changeMark(file, 0)]: { rev: "", at: "2026-11-25T11:00:00.000Z" },
    },
  });
  expect(gutterOf(r, review, "src/a.ts")).toEqual([
    { lines: [2, 4], state: "reviewed", at: "2026-11-25T11:00:00.000Z" },
    {
      lines: [39, 41],
      state: "since",
      at: "2026-11-25T10:00:00.000Z",
    },
  ]);
});

test("a file the review doesn't hold, a change with no mark, and no review: nothing", () => {
  const review = mine({ marks: [changeMark(file, 1)] });
  expect(gutterOf(r, review, "src/other.ts")).toEqual([]);
  expect(gutterOf(r, review, "src/b.ts")).toEqual([]);
  expect(gutterOf(r, undefined, "src/a.ts")).toEqual([]);
});
