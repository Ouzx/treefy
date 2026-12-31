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
  commit(dir, { "api/spec/pay.yaml": "a: 1\n" }, "feat: a contract");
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
    ["feat: a contract", undefined],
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

test("a commit that records what a repo inside took is nothing to read again, where the change is read at that commit or a later one", async () => {
  const lib = repo({ "a.ts": "a\n" });
  const ws = repo({ "b.ts": "b\n" });
  git(ws, "submodule", "add", "-q", lib, "lib");
  git(ws, "commit", "-qam", "lib");
  const base = git(ws, "rev-parse", "HEAD").trim();
  git(ws, "checkout", "-qb", "wt/a");
  commit(`${ws}/lib`, { "test/a.test.ts": "check()\n" }, "test: a");
  git(ws, "commit", "-qam", "lib's test");
  const inside = git(`${ws}/lib`, "rev-parse", "HEAD").trim();
  const head = git(ws, "rev-parse", "HEAD").trim();
  const why = async (inner?: Record<string, string>) =>
    (await laterIn(io, ws, { base, head }, 0, inner)).map((x) => x.why);
  expect(await why({ lib: inside })).toEqual(["repos"]);
  // One read at an older commit, or not at all, has what no one read
  expect(
    await why({ lib: git(`${ws}/lib`, "rev-parse", "HEAD~").trim() })
  ).toEqual([undefined]);
  expect(await why()).toEqual([undefined]);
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
  expect(onlyComments(patch("a.ts", "+// why", "+"))).toBe(true);
  expect(
    onlyComments(patch("a.ts", "+/**", "+ * why", "+ */", " const a = 1;"))
  ).toBe(true);
  // A line within a comment that was there
  expect(
    onlyComments(patch("a.ts", " /**", "- * why", "+ * because", " */"))
  ).toBe(true);
  // Code put out of use, or back, by comments alone
  for (const [open, close] of [
    ["+/*", "+*/"],
    ["-/*", "-*/"],
  ] as const) {
    expect(onlyComments(patch("a.ts", open, " guard();", close))).toBe(false);
  }
  // What reads as a comment in a string of many lines is what a program says
  expect(
    onlyComments(patch("a.ts", " const q = `", "+// one more", " `;"))
  ).toBe(false);
  for (const [path, line] of [
    ["a.ts", "+x(); // why"],
    ["a.c", "+*p = 1;"],
    ["a.ts", "+ * b"],
    ["a.ts", "+/* why */ x();"],
    ["a.lua", "+--[["],
    ["a.ts", "+// @ts-expect-error"],
    ["a.ts", "+// eslint-disable-next-line no-eval"],
    ["a.py", "+# in a string, for all a line can tell"],
    ["a.sh", "+#!/bin/sh"],
    ["a.md", "+# A title"],
    ["a.txt", "+# why"],
  ] as const) {
    expect([line, onlyComments(patch(path, line))]).toEqual([line, false]);
  }
});
