import { generated } from "@treefy/core";
import type { FileChange } from "@treefy/core";
import { describe, expect, test } from "vitest";

import { tally } from "./noise";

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
    // More than its lines changed: a new name, a new mode, or bytes that read alike
    for (const more of [
      { status: "renamed", from: "src/b.ts" },
      { executable: true },
      { blob: "1f" },
    ] as const) {
      expect(
        tally(
          [[{ ...f, hunks: [f.hunks[0]!], ...more }, false, 0]],
          generated([])
        ).space
      ).toBe(0);
    }
  });
});
