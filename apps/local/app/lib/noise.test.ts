import type { FileChange } from "@treefy/core";
import { describe, expect, test } from "vitest";

import { generated, tally } from "./noise";

describe("tally: how many of a list are each kind of noise", () => {
  test("reviewed, tests, generated and deleted, a file counted under each it is", () => {
    const f = (
      path: string,
      status: FileChange["status"] = "modified"
    ): FileChange => ({ path, status, hunks: [] });
    const list: [FileChange, boolean][] = [
      [f("src/a.ts"), true],
      [f("src/a.test.ts", "deleted"), false],
      [f("bun.lock"), true],
      [f("src/b.ts"), false],
    ];
    expect(tally(list, generated([]))).toEqual({
      reviewed: 2,
      tests: 1,
      generated: 1,
      deleted: 1,
      space: 0,
    });
  });

  test("whitespace alone: a hunk whose lines only move spaces, or a file whose every hunk does", () => {
    const h = (lines: string[]) => ({
      old: 1,
      oldLines: 1,
      new: 1,
      newLines: 1,
      context: "",
      lines,
    });
    const f: FileChange = {
      path: "src/a.ts",
      status: "modified",
      hunks: [h(["-  a", "+    a"]), h(["-a", "+b"])],
    };
    expect(
      tally(
        [
          [f, false, 0],
          [f, false, 1],
          [f, false],
        ],
        generated([])
      ).space
    ).toBe(1);
    expect(
      tally([[{ ...f, hunks: [f.hunks[0]!] }, false]], generated([])).space
    ).toBe(1);
  });
});

describe("generated: a path made by a tool, which a review can hide", () => {
  test("a lockfile, at any depth", () => {
    const gen = generated([]);
    for (const p of [
      "bun.lock",
      "web/bun.lock",
      "package-lock.json",
      "a/yarn.lock",
      "pnpm-lock.yaml",
      "Cargo.lock",
      "go.sum",
      "poetry.lock",
      "Gemfile.lock",
    ]) {
      expect([p, gen(p)]).toEqual([p, true]);
    }
    for (const p of [
      "src/lock.ts",
      "bun.locked",
      "docs/package-lock.json.md",
    ]) {
      expect([p, gen(p)]).toEqual([p, false]);
    }
  });

  test("linguist-generated in .gitattributes, as git reads its patterns: a name at any depth, a path from its folder, ** for any folders", () => {
    const gen = generated([
      [
        "",
        [
          "# made by the build",
          "src/gen/** linguist-generated",
          "*.pb.go linguist-generated=true",
          "/dist/*.js linguist-generated",
          "**/fixtures/*.json linguist-generated",
        ].join("\n"),
      ],
    ]);
    for (const p of [
      "src/gen/a.ts",
      "src/gen/deep/b.ts",
      "api/v1/user.pb.go",
      "dist/app.js",
      "fixtures/a.json",
      "test/fixtures/b.json",
    ]) {
      expect([p, gen(p)]).toEqual([p, true]);
    }
    for (const p of [
      "src/a.ts",
      "gen/a.ts",
      "lib/dist/app.js",
      "dist/deep/app.js",
      "test/fixtures/deep/c.json",
    ]) {
      expect([p, gen(p)]).toEqual([p, false]);
    }
  });

  test("a later line, or a .gitattributes deeper in, unsets it", () => {
    const gen = generated([
      [
        "",
        "gen/** linguist-generated\ngen/keep.ts -linguist-generated\nlib/** linguist-generated",
      ],
      ["lib", "hand/*.ts linguist-generated=false"],
    ]);
    expect(
      ["gen/a.ts", "gen/keep.ts", "lib/x.ts", "lib/hand/y.ts"].map(gen)
    ).toEqual([true, false, true, false]);
  });

  test("a submodule's .gitattributes reads its paths from its own folder", () => {
    const gen = generated([["lib", "/out/** linguist-generated"]]);
    expect(["lib/out/a.js", "out/a.js", "lib/src/out/a.js"].map(gen)).toEqual([
      true,
      false,
      false,
    ]);
  });
});
