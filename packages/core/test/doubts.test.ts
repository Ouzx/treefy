import { describe, expect, test } from "vitest";

import { doubtsIn } from "../src";
import type { Doubt, FileChange } from "../src";

const file = (path: string, ...hunks: [number, string[]][]): FileChange => ({
  path,
  status: "modified",
  hunks: hunks.map(([at, lines]) => ({
    old: at,
    oldLines: lines.filter((l) => l[0] !== "+").length,
    new: at,
    newLines: lines.filter((l) => l[0] !== "-").length,
    context: "",
    lines,
  })),
});
const doubt = (over: Partial<Doubt>): Doubt => ({
  id: "d1",
  file: "src/job.ts",
  line: 2,
  lines: ["  if (batch.length < 5) return"],
  why: "I guessed five is the batch's size",
  created: "2026-11-30T20:00:00.000Z",
  ...over,
});
const JOB = file("src/job.ts", [
  10,
  [
    " export function send(batch) {",
    "-  if (!batch.length) return",
    "+",
    "+    if (batch.length < 5) return",
    "   upload(batch)",
  ],
]);

describe("doubtsIn: each doubt in a change, on the hunk that adds its lines", () => {
  test("a doubt whose lines a hunk adds lands on it, with those lines after the change; indents and blank lines don't count", () => {
    expect(doubtsIn([JOB], [doubt({})])).toEqual([
      { doubt: doubt({}), file: "src/job.ts", hunk: 0, lines: [12, 12] },
    ]);
  });

  test("a path from a submodule's or a worktree's top finds the review's path that ends with it, at a folder's edge", () => {
    const lib = { ...JOB, path: "lib/src/job.ts" };
    expect(doubtsIn([lib], [doubt({})])[0]).toMatchObject({
      file: "lib/src/job.ts",
    });
    expect(doubtsIn([lib], [doubt({ file: "rc/job.ts" })])).toEqual([]);
  });

  test("lines the change left alone, or no longer there, land nowhere; so does another file's doubt", () => {
    const kept = doubt({ lines: ["export function send(batch) {"] });
    const gone = doubt({ lines: ["  if (batch.length < 9) return"] });
    expect(doubtsIn([JOB], [kept, gone])).toEqual([]);
    expect(doubtsIn([JOB], [doubt({ file: "src/other.ts" })])).toEqual([]);
  });

  test("several lines land where they run in order, an unchanged line among them, the hunk's own lines counted", () => {
    const two = doubt({
      lines: ["if (batch.length < 5) return", "", "upload(batch)"],
    });
    expect(doubtsIn([JOB], [two])[0]).toMatchObject({ lines: [12, 13] });
  });
});
