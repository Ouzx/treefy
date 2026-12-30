import { spawn } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";

import { lineOf } from "@treefy/core";
import * as fx from "@treefy/core/test/fixture";
import { saveNote } from "@treefy/local/shared/notes";
import { joined, nameTask, tasksSaid } from "@treefy/local/shared/tasks";
import { describe, expect, test } from "vitest";

import { CLI } from "../shared/fixture";
import { note, run, workspace } from "../shared/workspace";

/** What a task with no line says of it. */
const NONE =
  'It says nothing yet: treefy task set --says "<one sentence: what it does>"\n';

describe("treefy task: the branches that are one task (ADR-133)", () => {
  test("a branch name is a task wherever it is; another name joins it with --with, and leaves with --alone", () => {
    const { ws, wt, store } = workspace();
    fx.branch(ws, "wt/send", { "a.md": "a\n" });
    fx.branch(ws, "wt/send-docs", { "b.md": "b\n" });
    const top = ws.slice(ws.lastIndexOf("/") + 1);
    expect(run(["task"], wt)).toEqual([
      0,
      `wt/send is a task of one branch:\n- wt/send: ${top}, lib\n${NONE}`,
    ]);
    expect(run(["task", "wt/send-docs", "--with", "wt/send"], ws)).toEqual([
      0,
      `wt/send is a task of 2 branches:\n- wt/send: ${top}, lib\n- wt/send-docs: ${top}\n${NONE}`,
    ]);
    expect(joined(store)).toEqual({ "wt/send-docs": "wt/send" });
    expect(run(["task", "wt/send-docs", "--alone"], ws)).toEqual([
      0,
      `wt/send-docs is a task of one branch:\n- wt/send-docs: ${top}\n${NONE}`,
    ]);
    expect(joined(store)).toEqual({});
  });

  test("a link and the words are two calls: both in one are refused with nothing changed", () => {
    const { ws, store } = workspace();
    fx.branch(ws, "wt/a", { "a.md": "a\n" });
    fx.branch(ws, "wt/b", { "b.md": "b\n" });
    expect(
      run(["task", "set", "wt/a", "--with", "wt/b", "--after", "wt/b"], ws)[0]
    ).toBe(2);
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

  test("its line in the merge order: a sentence, what merges before it and which repo's PR goes first, each changed alone", () => {
    const { ws, wt, store } = workspace();
    fx.branch(ws, "wt/base", { "b.md": "b\n" });
    const says = "An empty batch is no longer sent.";
    // The order alone says nothing of the work
    expect(run(["task", "--after", "wt/base"], wt)[1]).toContain(
      "wt/send has no sentence yet"
    );
    expect(run(["task", "--says", says], wt)[1]).toMatch(
      /\nIt says: An empty batch is no longer sent\.\n$/
    );
    expect(
      run(["task", "--after", "wt/base", "--repos", "lib"], wt)[1]
    ).toContain(`It says: ${says}\nAfter: wt/base\nIts PRs in: lib\n`);
    run(["task", "--says", "Empty batches wait."], wt);
    expect(lineOf(tasksSaid(store), "wt/send")).toMatchObject({
      says: "Empty batches wait.",
      after: ["wt/base"],
      repos: ["lib"],
    });
    run(["task", "--after", "none"], wt);
    expect(lineOf(tasksSaid(store), "wt/send")?.after).toEqual([]);
    // One opened from another machine, which only origin has here, is waited for as any
    fx.git(wt, "update-ref", "refs/remotes/origin/wt/away", "HEAD");
    expect(run(["task", "--after", "wt/away"], wt)[1]).toContain(
      "\nAfter: wt/away\n"
    );
  });

  test("--title names its feature, kept as the rest changes; the person's own title is the one said (ADR-171)", () => {
    const { wt, store } = workspace();
    expect(
      run(
        ["task", "set", "--title", "Empty batches", "--says", "None sent."],
        wt
      )[1]
    ).toContain("\nIts title: Empty batches\nIt says: None sent.\n");
    run(["task", "--says", "An empty batch waits."], wt);
    expect(lineOf(tasksSaid(store), "wt/send")).toMatchObject({
      title: "Empty batches",
      says: "An empty batch waits.",
    });
    const long = run(["task", "--title", "x".repeat(41)], wt);
    expect([long[0], long[1]]).toEqual([1, expect.stringContaining("41 char")]);
    nameTask(store, "wt/send", "Quiet batches");
    expect(run(["task", "--title", "Other words"], wt)[1]).toContain(
      "\nIts title: Quiet batches\n"
    );
    nameTask(store, "wt/send", "");
    expect(run(["task"], wt)[1]).toContain("\nIts title: Other words\n");
  });

  test("a sentence saved while another call looks for the branch to merge after stays: both changes hold, as of an agent's two calls at once", async () => {
    const { ws, wt, store } = workspace();
    fx.branch(ws, "wt/base", { "b.md": "b\n" });
    run(["task", "--says", "Old words."], wt);
    // A git that waits, asked for that branch, until the other call is done
    const bin = fx.scratch();
    writeFileSync(
      `${bin}/git`,
      `#!/bin/sh\ncase "$*" in *refs/heads/wt/base*) touch ${bin}/asked; while [ ! -e ${bin}/go ]; do sleep 0.02; done;; esac\nPATH="${process.env.PATH}" exec git "$@"\n`,
      { mode: 0o755 }
    );
    const call = spawn("bun", [CLI, "task", "--after", "wt/base"], {
      cwd: wt,
      env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
    });
    const ended = new Promise((done) => call.once("exit", done));
    await expect
      .poll(() => existsSync(`${bin}/asked`), { timeout: 10_000 })
      .toBe(true);
    run(["task", "--says", "Empty batches wait."], wt);
    writeFileSync(`${bin}/go`, "");
    expect(await ended).toBe(0);
    expect(lineOf(tasksSaid(store), "wt/send")).toMatchObject({
      says: "Empty batches wait.",
      after: ["wt/base"],
    });
  });

  test("a line that names a branch or a repo that isn't here, or its own branch, is refused and changes nothing", () => {
    const { ws, wt, store } = workspace();
    run(["task", "--says", "One thing."], wt);
    const before = lineOf(tasksSaid(store), "wt/send");
    for (const [args, why] of [
      [["--after", "nope"], "no branch nope in the repos here"],
      [["--after", "wt/send"], "wt/send can't come after itself"],
      [
        ["--repos", "nope"],
        `no repo nope here: the repos are ${ws.slice(ws.lastIndexOf("/") + 1)}, lib`,
      ],
      [["--says", ""], "--says is empty"],
    ] as const) {
      const [code, said] = run(["task", ...args], wt);
      expect([code, said.includes(why)]).toEqual([1, true]);
    }
    expect(lineOf(tasksSaid(store), "wt/send")).toEqual(before);
  });

  test("a joined branch has its task's line, and its agent's session the notes on both", () => {
    const { ws, wt, store } = workspace();
    fx.branch(ws, "wt/send-docs", { "b.md": "b\n" });
    run(["task", "wt/send-docs", "--with", "wt/send"], ws);
    const as = (session: string, args: string[]) => {
      const before = process.env.CLAUDE_CODE_SESSION_ID;
      process.env.CLAUDE_CODE_SESSION_ID = session;
      try {
        return run(args, wt)[1];
      } finally {
        if (before === undefined) {
          delete process.env.CLAUDE_CODE_SESSION_ID;
        } else {
          process.env.CLAUDE_CODE_SESSION_ID = before;
        }
      }
    };
    as("me", ["task", "--says", "One thing."]);
    expect(lineOf(tasksSaid(store), "wt/send-docs")?.says).toBe("One thing.");
    saveNote(store, note("n-docs", "s1", 1, { entry: "branch:wt/send-docs" }));
    saveNote(store, note("n-other", "s1", 2, { entry: "branch:main" }));
    expect(as("me", ["notes", "--mine"])).toMatch(/^- n-docs on [^]*$/);
    expect(as("me", ["notes", "--mine"])).not.toContain("n-other");
    expect(as("someone else", ["notes", "--mine"])).toContain("No open note");
  });
});
