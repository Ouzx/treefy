import { spawnSync } from "node:child_process";

import { cardFor } from "@treefy/core";
import * as fx from "@treefy/core/test/fixture";
import { t } from "@treefy/core/test/shape";
import {
  card,
  notes,
  proofs,
  saveCard,
  saveNote,
} from "@treefy/local/shared/notes";
import { joinTask } from "@treefy/local/shared/tasks";
import { describe, expect, test } from "vitest";

import { CLI } from "../shared/fixture";
import { ISO, note, run, workspace } from "../shared/workspace";

const CARD = t(
  "# Send only full batches",
  "",
  "## What it does",
  "",
  "An empty batch is no longer sent.",
  "",
  "## Does it work",
  "",
  "- proven: The job reads: `test -f src/job.ts`",
  "",
  "## Needs you",
  "",
  "Nothing.",
  "",
  "## Merge order",
  "",
  "Any order.",
  ""
);
/** The CLI run in a folder as a Claude session runs it. */
const as = (session: string, args: string[], cwd: string, input?: string) => {
  const done = spawnSync("bun", [CLI, ...args], {
    cwd,
    encoding: "utf-8",
    input,
    env: { ...process.env, CLAUDE_CODE_SESSION_ID: session },
  });
  return [done.status, done.stdout + done.stderr] as const;
};

describe("treefy card: the task card an agent writes for its reviewer (ADR-132)", () => {
  test("--write saves it with the session that wrote it; treefy card prints it back; an incomplete one is refused and nothing saved", () => {
    const { ws, wt, store } = workspace();
    const [code, said] = run(["card"], wt);
    expect(code).toBe(1);
    expect(said).toContain(
      "no task card for branch:wt/send: write one with treefy card --write -, the card on stdin, or --write <card.md>. The format:\n\n# <the task in a few words>\n"
    );
    const [refused, why] = run(
      ["card", "--write", "-"],
      wt,
      CARD.replace(/## Merge order[^]*/, "")
    );
    expect(refused).toBe(1);
    expect(why).toContain('- no "## Merge order"');
    expect(card(store, "branch:wt/send")).toBeUndefined();

    expect(as("s-1", ["card", "--write", "-"], wt, CARD)).toEqual([0, ""]);
    expect(card(store, "branch:wt/send")).toMatchObject({
      entry: "branch:wt/send",
      title: "Send only full batches",
      session: "s-1",
      written: expect.stringMatching(ISO),
    });
    expect(run(["card", "wt/send"], ws)).toEqual([0, CARD]);
  });

  test("treefy notes --mine: the open notes on the changes whose card this session wrote, whatever session they're in", () => {
    const { wt, store } = workspace();
    as("s-1", ["card", "--write", "-"], wt, CARD);
    saveNote(store, note("n-1", "one", 1, { text: "Fix the guard." }));
    saveNote(store, note("n-2", "two", 2, { entry: "branch:main" }));
    const [, mine] = as("s-1", ["notes", "--mine"], wt);
    expect(mine).toContain("n-1");
    expect(mine).not.toContain("n-2");
    expect(as("s-2", ["notes", "--mine"], wt)[1]).toContain(
      "No open note on a change this session wrote the card of."
    );
    expect(notes(store, "one")).toHaveLength(1);
    // A note on another branch of its task is on its work too
    saveNote(store, note("n-3", "two", 3, { entry: "branch:wt/send-docs" }));
    joinTask(store, "wt/send-docs", "wt/send");
    expect(as("s-1", ["notes", "--mine"], wt)[1]).toContain("n-3");
    // One with a card of its own is its writer's
    const other = cardFor(CARD, {
      entry: "branch:wt/send-docs",
      session: "s-2",
      written: "2026-12-22T00:00:00.000Z",
    });
    saveCard(store, other);
    expect(as("s-1", ["notes", "--mine"], wt)[1]).not.toContain("n-3");
    const [, theirs] = as("s-2", ["notes", "--mine"], wt);
    expect(theirs).toContain("n-3");
    expect(theirs).not.toContain("n-1");
  });
});

describe("treefy proof: a command run and kept with the code it ran on", () => {
  test("passes the command's output and exit code through, and keeps the last run of each", () => {
    const { wt, store } = workspace();
    const [code, out] = run(
      ["proof", "--", "sh", "-c", "echo one; exit 3"],
      wt
    );
    expect(code).toBe(3);
    expect(out).toContain("one\n");
    expect(out).toContain(
      "treefy: kept for branch:wt/send: sh -c 'echo one; exit 3', exit 3"
    );
    // One word with spaces is a shell's line
    expect(run(["proof", "--", "echo two && true"], wt)[0]).toBe(0);
    expect(run(["proof", "--", "echo two && true"], wt)[0]).toBe(0);
    expect(
      proofs(store, "branch:wt/send").map((p) => [
        p.repo,
        p.command,
        p.code,
        p.tail,
      ])
    ).toEqual([
      ["lib", "sh -c 'echo one; exit 3'", 3, "one"],
      ["lib", "echo two && true", 0, "two"],
    ]);
    const [, list] = run(["proof"], wt);
    expect(list).toContain("- failed, exit 3: sh -c 'echo one; exit 3'");
    expect(list).toContain("- passed on this code: echo two && true");
  });

  test("a run before the commit still holds once those files are committed, and after a commit of docs alone; a change of code makes it old", () => {
    const { wt } = workspace();
    const last = () => run(["proof"], wt)[1];
    fx.write(wt, { "src/job.ts": "export const a = 1\n" });
    run(["proof", "--", "true"], wt);
    expect(last()).toContain("passed, but not on this code: true");
    // The change of the worktree itself holds its uncommitted files
    expect(run(["proof", `worktree:${wt}`], wt)[1]).toContain(
      "passed on this code: true"
    );
    fx.commit(wt, {}, "the job");
    expect(last()).toContain("passed on this code: true");
    fx.commit(wt, { "docs/more.md": "words\n" }, "words");
    expect(last()).toContain("passed on this code: true");
    fx.commit(wt, { "src/job.ts": "export const a = 2\n" }, "again");
    expect(last()).toContain("passed, but not on this code: true");
  });

  test("a command is kept once in each folder it runs in: failed in one and passed in another, its line failed", () => {
    const { wt, store } = workspace();
    fx.write(wt, { "a/ok": "", "b/no": "" });
    const works = "- proven: It is there: `test -f ok`";
    run(["card", "--write", "-"], wt, CARD.replace(/- proven: .*/, works));
    expect(run(["proof", "--", "test", "-f", "ok"], `${wt}/b`)[0]).toBe(1);
    expect(run(["proof", "--", "test", "-f", "ok"], `${wt}/a`)[0]).toBe(0);
    expect(
      proofs(store, "branch:wt/send").map((p) => [p.repo, p.dir, p.code])
    ).toEqual([
      ["lib", "b", 1],
      ["lib", "a", 0],
    ]);
    expect(run(["proof"], wt)[1]).toContain(
      "- failed, exit 1: test -f ok (lib/b, "
    );
    expect(run(["ready"], wt)[1]).toContain(
      "It is there: `test -f ok`: failed, exit 1, in lib/b"
    );
  });

  test("a run at the top of a workspace whose repos have code its commits don't hold proves nothing, and says to run it there", () => {
    const { ws } = workspace();
    fx.git(ws, "checkout", "-qb", "wt/top");
    fx.git(`${ws}/lib`, "checkout", "-qb", "wt/top");
    const proof = () => run(["proof", "--", "true"], ws)[1];
    const now = () => run(["proof"], ws)[1];
    const loose =
      "but it proves nothing: lib has code this repo's commits don't hold. Run it there.";
    fx.write(`${ws}/lib`, { "src/job.ts": "export const a = 1\n" });
    expect(proof()).toContain(loose);
    expect(now()).toContain("passed, but not on this code: true");
    // Committed there, and its pointer still where it was
    fx.commit(`${ws}/lib`, {}, "the job");
    expect(proof()).toContain(loose);
    fx.commit(ws, {}, "the job's pointer");
    expect(now()).toContain("passed, but not on this code: true");
    expect(proof()).not.toContain("proves nothing");
    expect(now()).toContain("passed on this code: true");
    // The repo inside goes on: the top's tree says the same, the code isn't what ran
    fx.commit(`${ws}/lib`, { "src/job.ts": "export const a = 2\n" }, "again");
    expect(now()).toContain("passed, but not on this code: true");
  });
});
