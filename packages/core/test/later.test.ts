import { expect, test } from "vitest";

import { laterIn } from "../src";
import { onlyComments } from "../src/review/later";
import { commit, git, io, repo, write } from "./fixture";

test("the commits after a time, each with why it's nothing to read again: tests, comments, a merge git makes by itself", async () => {
  const dir = repo({ "src/a.ts": "export const a = 1;\n", "src/z.ts": "z\n" });
  const at = (rev: string) => git(dir, "rev-parse", rev).trim();
  git(dir, "checkout", "-qb", "wt/a");
  commit(dir, { "src/a.ts": "export const a = 2;\n" }, "feat: two");
  const why = async () =>
    (
      await laterIn(
        io,
        dir,
        {
          base: git(dir, "merge-base", "main", "wt/a").trim(),
          head: at("wt/a"),
        },
        0
      )
    ).map((x) => [x.title, x.why]);
  commit(dir, { "test/a.test.ts": "check(a)\n" }, "test: a");
  commit(
    dir,
    { "src/a.ts": "// Two, as there are two\nexport const a = 2;\n" },
    "docs: why"
  );
  git(dir, "checkout", "-q", "main");
  commit(dir, { "src/z.ts": "zz\n" }, "feat: main goes on");
  git(dir, "checkout", "-q", "wt/a");
  git(dir, "merge", "-q", "--no-edit", "main");
  commit(dir, { "src/a.ts": "export const a = 3;\n" }, "fix: three");
  expect(await why()).toEqual([
    ["feat: two", undefined],
    ["test: a", "tests"],
    ["docs: why", "comments"],
    ["Merge branch 'main' into wt/a", "merge"],
    ["fix: three", undefined],
  ]);
  // One settled by hand holds what no one read
  git(dir, "checkout", "-q", "main");
  commit(dir, { "src/z.ts": "zzz\n" }, "feat: more");
  git(dir, "checkout", "-q", "wt/a");
  git(dir, "merge", "-q", "--no-commit", "main");
  write(dir, { "src/a.ts": "export const a = 4;\n" });
  git(dir, "commit", "-qam", "merge by hand");
  expect((await why()).at(-1)).toEqual(["merge by hand", undefined]);
});

test("comments alone: no line of code beside them, none that turns a check off, and by the file's language", () => {
  const patch = (path: string, ...lines: string[]) =>
    [
      `diff --git a/${path} b/${path}`,
      `--- a/${path}`,
      `+++ b/${path}`,
      "@@ -1 +1 @@",
      ...lines,
    ].join("\n");
  expect(onlyComments(patch("a.ts", "+// why", "+ * a line", "+"))).toBe(true);
  expect(onlyComments(patch("a.py", "+# why"))).toBe(true);
  for (const [path, line] of [
    ["a.ts", "+x(); // why"],
    ["a.c", "+*p = 1;"],
    ["a.ts", "+// @ts-expect-error"],
    ["a.ts", "+// eslint-disable-next-line no-eval"],
    ["a.sh", "+#!/bin/sh"],
    ["a.md", "+# A title"],
    ["a.txt", "+# why"],
  ] as const) {
    expect([line, onlyComments(patch(path, line))]).toEqual([line, false]);
  }
});
