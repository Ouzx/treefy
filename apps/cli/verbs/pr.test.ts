import { writeFileSync } from "node:fs";
import { basename } from "node:path";

import * as fx from "@treefy/core/test/fixture";
import { t } from "@treefy/core/test/shape";
import { afterEach, describe, expect, test } from "vitest";

import { data, say, workspace } from "../shared/workspace";

const PATH = process.env.PATH;
afterEach(() => {
  process.env.PATH = PATH;
});

const pr = (number: number, head: string, more: object = {}) => ({
  number,
  title: `Fix ${head}`,
  state: "OPEN",
  isDraft: false,
  baseRefName: "main",
  headRefName: head,
  createdAt: "2026-12-20T10:00:00Z",
  url: `https://example.test/pull/${number}`,
  additions: 3,
  deletions: 1,
  files: [],
  ...more,
});
/** A workspace whose repos' PRs a fake gh lists: lib's 3, and its own 1, then 2 on it, and 9 merged. */
const made = () => {
  const { ws, wt } = workspace();
  fx.branch(ws, "wt/pack", { "a.md": "a\n" });
  const bin = fx.scratch();
  const lists = {
    lib: [
      pr(3, "wt/send", {
        reviewDecision: "APPROVED",
        mergeStateStatus: "CLEAN",
        statusCheckRollup: [
          { name: "tests", status: "COMPLETED", conclusion: "SUCCESS" },
        ],
      }),
    ],
    [basename(ws)]: [
      pr(1, "wt/pack", {
        statusCheckRollup: [
          {
            name: "tests",
            status: "COMPLETED",
            conclusion: "FAILURE",
            detailsUrl: "https://example.test/run/1",
          },
        ],
      }),
      pr(2, "wt/stamp", { baseRefName: "wt/pack", isDraft: true }),
      pr(9, "wt/old", { state: "MERGED", mergedAt: "2026-12-19T10:00:00Z" }),
    ],
  };
  for (const [repo, list] of Object.entries(lists)) {
    writeFileSync(`${bin}/${repo}.json`, JSON.stringify(list));
  }
  writeFileSync(
    `${bin}/gh`,
    `#!/bin/sh\n[ "$1 $2" = "pr list" ] && cat "${bin}/$(basename "$(pwd -P)").json" || exit 1\n`,
    { mode: 0o755 }
  );
  process.env.PATH = `${bin}:${PATH}`;
  return { ws, wt, top: basename(ws) };
};

describe("the PRs of every repo here", () => {
  test("each open one's state, checks, stack and what's failing, in words and as data", async () => {
    const { wt, top } = made();
    expect(await say(wt, ["prs"])).toBe(
      t(
        `${top}#1 wt/pack → main: Fix wt/pack`,
        "  open · checks failing · +3 −1 · https://example.test/pull/1",
        "  failing: tests https://example.test/run/1",
        `${top}#2 wt/stamp → wt/pack: Fix wt/stamp`,
        "  draft · +3 −1 · https://example.test/pull/2",
        `  stacked on ${top}#1`,
        "lib#3 wt/send → main: Fix wt/send",
        "  open · checks passing · approved on GitHub · can merge · +3 −1 · https://example.test/pull/3",
        ""
      )
    );
    const all = await data(wt, ["prs", "--all"]);
    expect(all.map((p: { name: string }) => p.name)).toContain(`${top}#9`);
  });

  test("one by its number, its repo's folder and number, or its branch; a link drawn to another, and taken away", async () => {
    const { wt, top } = made();
    for (const word of ["3", "lib#3", "#3", "pr#3@wt/send", "wt/send"]) {
      expect(await data(wt, ["pr", "get", word])).toMatchObject({
        name: "lib#3",
        checks: { state: "pass" },
        links: [],
      });
    }
    await say(wt, ["pr", "set", "3", "--link", "1", "--note", "one release"]);
    expect(await say(wt, ["pr", "get", "1"])).toContain(
      "  linked to lib#3: one release\n"
    );
    expect(await say(wt, ["pr", "set", "1", "--unlink", "3"])).toBe(
      `Took away the link between ${top}#1 and lib#3.\n`
    );
    await expect(say(wt, ["pr", "set", "1", "--unlink", "3"])).rejects.toThrow(
      "no link between"
    );
    await expect(say(wt, ["pr", "get", "77"])).rejects.toThrow(
      "no PR 77 here: treefy prs --all lists them"
    );
    await expect(say(wt, ["pr", "set", "1", "--link", "1"])).rejects.toThrow(
      "not to itself"
    );
  });

  test("the merge order as data, each piece with what it conflicts with", async () => {
    const { ws, wt } = made();
    fx.git(ws, "branch", "wt/stamp", "wt/pack");
    const list = await data(wt, ["order"]);
    expect(list.map((w: { id: string }) => w.id).sort()).toEqual([
      "wt/pack",
      "wt/send",
      "wt/stamp",
    ]);
    expect(list[0].conflicts).toEqual([]);
    await say(wt, ["order", "set", "wt/pack", "wt/stamp", "wt/send"]);
    expect((await data(wt, ["order"]))[1].id).toBe("wt/stamp");
  });
});
