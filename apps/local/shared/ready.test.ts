import type { Proof } from "@treefy/core";
import { branch, commit, git, repo } from "@treefy/core/test/fixture";
import { expect, test } from "vitest";

import { io } from "./io";
import { saveProof } from "./notes";
import { repoName, runsOf, treeHere } from "./ready";

test("the runs of a change ask git once of the same commits and trees, and nothing of a run no line of its card names", async () => {
  const dir = repo({ "a.ts": "1\n" });
  const store = `${dir}/.git/treefy`;
  branch(dir, "wt/a", { "a.ts": "2\n" });
  git(dir, "checkout", "-q", "wt/a");
  const run = (command: string, more: Partial<Proof> = {}) =>
    saveProof(store, "branch:wt/a", {
      repo: name,
      command,
      code: 0,
      tree: treeHere(dir).tree,
      ms: 1,
      at: "2026-12-22T00:00:00.000Z",
      tail: "",
      ...more,
    });
  const name = await repoName(io, dir);
  run("pnpm test");
  run("pnpm lint", { tree: "a".repeat(40) });
  // Docs after it leave it current: git says so by the two trees
  const head = commit(dir, { "a.md": "words\n" });
  const asked: string[][] = [];
  const ask = async (text: string) => {
    asked.length = 0;
    const { runs, now } = await runsOf(
      { git: (args) => (asked.push(args), io.git(args)) },
      store,
      dir,
      {
        target: { kind: "branch", name: "wt/a" },
        repos: [{ path: "", base: "main", head }],
      },
      [{ proven: true, text }]
    );
    return [runs.map((p) => [p.command, now(p)]), asked.length > 0];
  };
  expect(await ask("It holds: `pnpm check`")).toEqual([[], false]);
  const ran = [["pnpm test", true]];
  expect(await ask("It holds: `pnpm test`")).toEqual([ran, true]);
  expect(await ask("It holds: `pnpm test`")).toEqual([ran, false]);
  // One of a tree git no longer has is asked of once too
  expect(await ask("It holds: `pnpm lint`")).toEqual([
    [["pnpm lint", false]],
    true,
  ]);
  expect(await ask("It holds: `pnpm lint`")).toEqual([
    [["pnpm lint", false]],
    false,
  ]);
});
