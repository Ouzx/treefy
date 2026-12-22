import * as fx from "@treefy/core/test/fixture";
import { card } from "@treefy/local/shared/notes";
import { joined } from "@treefy/local/shared/tasks";
import { describe, expect, test } from "vitest";

import { run, workspace } from "../shared/workspace";

const CARD = `# Send only full batches

## What it does

An empty batch is no longer sent.

## Does it work

- proven: The job reads: \`test -f src/job.ts\`

## Needs you

Nothing.

## Merge order

Any order.
`;

describe("treefy task: the branches that are one task (ADR-133)", () => {
  test("a branch name is a task wherever it is; another name joins it with --with, and leaves with --alone", () => {
    const { ws, wt, store } = workspace();
    fx.branch(ws, "wt/send", { "a.md": "a\n" });
    fx.branch(ws, "wt/send-docs", { "b.md": "b\n" });
    const top = ws.slice(ws.lastIndexOf("/") + 1);
    expect(run(["task"], wt)).toEqual([
      0,
      `wt/send is a task of one branch:\n- wt/send: ${top}, lib\n`,
    ]);
    expect(run(["task", "wt/send-docs", "--with", "wt/send"], ws)).toEqual([
      0,
      `wt/send is a task of 2 branches:\n- wt/send: ${top}, lib\n- wt/send-docs: ${top}\n`,
    ]);
    expect(joined(store)).toEqual({ "wt/send-docs": "wt/send" });
    expect(run(["task", "wt/send-docs", "--alone"], ws)).toEqual([
      0,
      `wt/send-docs is a task of one branch:\n- wt/send-docs: ${top}\n`,
    ]);
    expect(joined(store)).toEqual({});
  });

  test("a name no repo here has is refused, and nothing is saved; so are both options at once", () => {
    const { wt, store } = workspace();
    for (const [args, code] of [
      [["task", "--with", "nope"], 1],
      [["task", "branch:nope"], 1],
      [["task", "HEAD", "--with", "wt/send"], 1],
      [["task", "--with", "wt/send"], 1],
      [["task", "--with", "wt/send", "--alone"], 2],
      [["task", "a", "b"], 2],
    ] as const) {
      expect([args, run([...args], wt)[0]]).toEqual([args, code]);
    }
    expect(run(["task", "branch:nope"], wt)[1]).toContain(
      "no branch nope in the repos here"
    );
    expect(joined(store)).toEqual({});
  });

  test("a joined branch has its task's card, whose runs count from either branch", () => {
    const { ws, wt, store } = workspace();
    fx.branch(ws, "wt/send-docs", { "b.md": "b\n" });
    expect(run(["task", "wt/send-docs", "--with", "wt/send"], ws)[0]).toBe(0);
    expect(run(["card", "wt/send-docs", "--write", "-"], ws, CARD)[0]).toBe(0);
    expect(card(store, "branch:wt/send")?.title).toBe("Send only full batches");
    expect(run(["proof", "--", "test", "-f", "src/job.ts"], wt)[0]).toBe(0);
    // The run was in lib, which the other branch isn't in
    expect(run(["ready", "wt/send-docs"], ws)[1]).not.toMatch(
      /proven line|No task card/
    );
  });
});
