import type { FileChange } from "@treefy/core";
import { expect, test } from "vitest";

import { brought } from "./brought";

const file = (path: string, ...lines: string[]): FileChange => ({
  path,
  status: "modified",
  hunks: [{ old: 1, oldLines: 1, new: 1, newLines: 1, context: "", lines }],
});

test("what came with the base is a run of lines its change of that file has, never one line that reads like one of it elsewhere", () => {
  const base = [
    file("a.ts", "+if (x) {", "+  stop();", "+}", " y", "-old"),
    file("b.ts", "+return null;"),
  ];
  const now = [
    // The base's run, part of one, an agent's own closing brace, and what the base took out, added
    file("a.ts", "+if (x) {", "+  stop();", "+}", " k", "+}", " y", "+old"),
    file("c.ts", "+return null;"),
  ];
  expect(brought(now, base)).toEqual({ "a.ts": [0, 1, 2] });
  expect(
    brought([file("a.ts", " k", "+  stop();", "+}", " y", "-old")], base)
  ).toEqual({ "a.ts": [1, 2, 4] });
  expect(brought(now, [])).toEqual({});
  // One line of the base's, taken out in two places: which is the base's can't be told, so neither is
  const gone = [file("a.ts", " a", "-check(user);", " b")];
  const two = file("a.ts", " a", "-check(user);", " b", "-check(user);");
  expect(brought([two], gone)).toEqual({});
  expect(brought(gone, gone)).toEqual({ "a.ts": [1] });
  expect(brought([two], [two])).toEqual({ "a.ts": [1, 3] });
});
