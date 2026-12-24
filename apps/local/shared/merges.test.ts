import type { Io } from "@treefy/core";
import { branch, commit, git, repo } from "@treefy/core/test/fixture";
import { expect, test } from "vitest";

import { io } from "./io";
import { mergeAhead, merging } from "./merges";

test("merges asked for ahead are made by one git, each as asked for alone, but for two with no history in common", async () => {
  const dir = repo({ "a.ts": "a\n", "é b.ts": "b\n" });
  branch(dir, "clean", { "c.ts": "c\n" });
  branch(dir, "one", { "a.ts": "1\n", "é b.ts": "1\n" });
  branch(dir, "two", { "a.ts": "2\n", "é b.ts": "2\n" });
  git(dir, "checkout", "-q", "--orphan", "alone");
  commit(dir, { "x.ts": "x\n" }, "alone");
  const at = (b: string) => git(dir, "rev-parse", b).trim();
  const asked: string[][] = [];
  const spy: Io = { ...io, git: (args) => (asked.push(args), io.git(args)) };
  const pairs = [
    ["one", "two"],
    ["one", "clean"],
    ["one", "alone"],
    ["two", "clean"],
  ].map((p) => p.map(at) as [string, string]);
  await mergeAhead(dir, pairs);
  const files = async () => {
    const out: (string[] | undefined)[] = [];
    for (const [a, b] of pairs) {
      out.push((await merging(spy, dir, a, b))?.files);
    }
    return out;
  };
  const want = [["a.ts", "é b.ts"], [], undefined, []];
  expect(await files()).toEqual(want);
  // The one git can't make is asked for alone, and again, as its commits may come; so is the last, one alone after it
  expect(asked).toHaveLength(2);
  expect(await files()).toEqual(want);
  expect(asked).toHaveLength(3);
  // The tree is what a merge would write
  git(dir, "checkout", "-q", "clean");
  git(dir, "merge", "-q", "--no-edit", "one");
  expect((await merging(io, dir, pairs[1]![0], pairs[1]![1]))!.tree).toBe(
    git(dir, "rev-parse", "HEAD^{tree}").trim()
  );
});
