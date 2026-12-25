import { describe, expect, test } from "vitest";

import { amongIts, doubtsIn } from "../src";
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

/** A file as a change that adds all of it, or with `from` lines there before it, the ones led by a space. */
const added = (text: string[]): FileChange => ({
  ...file("src/job.ts", [1, text.map((l) => `+${l}`)]),
  status: "added",
});
/** A doubt said on a line of a file, as the change and the file read then. */
const said = (line: number, text: string[], change: FileChange) => {
  const d = doubt({ line, lines: [text[line - 1]!] });
  return { ...d, among: amongIts(d, [change], text) };
};
/** Where a change has a doubt now: its lines, or nowhere. */
const at = (d: Doubt, ...files: FileChange[]) =>
  doubtsIn(files, [d]).map((x) => [x.hunk, ...x.lines]);

describe("a doubt on one of several places that read the same stays on its own (ADR-168)", () => {
  const TWO = [
    "export function move(job) {",
    "  return save(job);",
    "}",
    "",
    "export function back(job) {",
    "  refund(job);",
    "  return save(job);",
    "}",
  ];
  const HEAD = ["// Jobs, and where they go", "const MOST = 3;", "", ""];

  test("two in one hunk: the one it was said on, wherever lines come above", () => {
    const d = said(7, TWO, added(TWO));
    expect(at(d, added(TWO))).toEqual([[0, 7, 7]]);
    expect(at(said(2, TWO, added(TWO)), added(TWO))).toEqual([[0, 2, 2]]);
    // Five lines more put the first where the second was
    const more = [...HEAD, "let n = 0;", ...TWO];
    expect(at(d, added(more))).toEqual([[0, 12, 12]]);
  });

  test("two in two hunks between the same lines: the one it was said on, wherever lines come above", () => {
    // As git shows a hunk: three lines on each side
    const guard = [
      "   log();",
      "   count++;",
      "   const user = await me();",
      "+  if (!user) return;",
      "   const x = 1;",
      "   x += 1;",
      "   save(x);",
    ];
    const change = file("src/job.ts", [10, guard], [30, guard]);
    const text = Array.from({ length: 40 }, (_, i) => `line ${i + 1}`);
    for (const n of [10, 30]) {
      text.splice(n - 1, guard.length, ...guard.map((l) => l.slice(1)));
    }
    const d = said(33, text, change);
    expect(at(d, change)).toEqual([[1, 33, 33]]);
    // Moved so far that the first is the nearer one to where it was
    const top = HEAD.map((l) => `+${l}`);
    const moved = file("src/job.ts", [1, top], [29, guard], [49, guard]);
    expect(at(d, moved)).toEqual([[2, 52, 52]]);
    // A line beside it edited: the other has more of what was around it now, and is still not it
    const near = guard.with(4, "+  const x = 2;");
    const beside = file("src/job.ts", [10, guard], [30, near]);
    expect(at(d, beside)).toEqual([[1, 33, 33]]);
  });

  test("one more line like it, above: told by the lines around it, or not at all", () => {
    const d = said(7, TWO, added(TWO));
    const more = ["function first(job) {", "  return save(job);", "}", ...TWO];
    expect(at(d, added(more))).toEqual([[0, 10, 10]]);
    // One of those edited too: what's left tells it still. All of them, and there's no way to know: no place, never a guess
    const one = more.map((l) => l.replace("refund(job)", "refund(job, 1)"));
    expect(at(d, added(one))).toEqual([[0, 10, 10]]);
    const all = one.map((l) => l.replace("back(job)", "undo(job)"));
    expect(at(d, added(all))).toEqual([]);
  });

  test("its own line edited: never the other that still reads so", () => {
    const d = said(7, TWO, added(TWO));
    const now = TWO.with(6, "  return save(job, 1);");
    expect(at(d, added(now))).toEqual([]);
    // Nor where the two stand between the same lines
    const block = ["a();", "b();", "c();", "go();", "d();", "e();", "f();"];
    const same = [...block, ...block];
    const one = said(11, same, added(same));
    expect(at(one, added([...HEAD, ...same]))).toEqual([[0, 15, 15]]);
    expect(at(one, added(same.with(10, "stop();")))).toEqual([]);
  });

  test("as many as before, but not the same ones: the two functions swapped, or its line edited and one like it written elsewhere", () => {
    const d = said(7, TWO, added(TWO));
    const swapped = [...TWO.slice(4), "", ...TWO.slice(0, 3)];
    expect(at(d, added(swapped))).toEqual([[0, 3, 3]]);
    const other = [
      ...TWO.with(6, "  return save(job, 1);"),
      "",
      "export function last(job) {",
      "  return save(job);",
      "}",
    ];
    expect(at(d, added(other))).toEqual([]);
    // Only the line before it edited: the one after still says it's the same
    expect(at(d, added(TWO.with(5, "  refund(job, 1);")))).toEqual([[0, 7, 7]]);
  });

  test("the lines moved with what's around them: with them; nothing left of that: nowhere, though nothing else reads like it", () => {
    const d = said(6, TWO, added(TWO));
    expect(at(d, added([...TWO.slice(4), "", ...HEAD]))).toEqual([[0, 2, 2]]);
    expect(at(d, added(["x();", "  refund(job);", "y();"]))).toEqual([]);
  });

  test("several lines, the last ones as they were before the change: as its hunk shows them", () => {
    const text = ["go();", "if (a) {", "  b();", "}", "c();", "d();", "e();"];
    const change = file("src/job.ts", [
      1,
      [" go();", "+if (a) {", "   b();", " }", " c();"],
    ]);
    const d = doubt({ line: 2, lines: text.slice(1, 5) });
    const kept = { ...d, among: amongIts(d, [change], text) };
    expect(at(kept, change)).toEqual([[0, 2, 5]]);
  });

  test("said on a line another repo's file of that name has too: its own, by the lines around it", () => {
    const d = said(7, TWO, added(TWO));
    const lib = { ...added(TWO), path: "lib/src/job.ts" };
    const app = {
      ...added(TWO.with(5, "  log(job);")),
      path: "app/src/job.ts",
    };
    expect(doubtsIn([app, lib], [d])).toMatchObject([
      { file: "lib/src/job.ts", lines: [7, 7] },
    ]);
  });

  test("one from before this, with its line alone: the nearest to it; with none, the first", () => {
    const line = doubt({ line: 6, lines: ["  return save(job);"] });
    expect(at(line, added(TWO))).toEqual([[0, 7, 7]]);
    const none = { ...line, line: undefined } as unknown as Doubt;
    expect(at(none, added(TWO))).toEqual([[0, 2, 2]]);
  });
});
