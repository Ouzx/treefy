import { spawnSync } from "node:child_process";
import { writeFileSync } from "node:fs";
import { join } from "node:path";

import type { Flag } from "@treefy/core";
import * as fx from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import { CLI } from "../shared/fixture";
import { run } from "../shared/workspace";
import { answeredIn, answers, commitFlags } from "./commit";

describe("treefy check --commit: a commit refused while a flag of what it holds is neither fixed nor answered (the commit-msg hook)", () => {
  const job =
    "export function send(batch: string[]) {\n  return batch.length\n}\n";
  const doc = (tail = "") =>
    `# Uploads\n\n\`\`\`text\nUpload job (src/job.ts)\n└── send it → src/job.ts#send\n\`\`\`\n${tail}`;
  const msg = (dir: string, text: string) => {
    const file = join(dir, ".git", "COMMIT_EDITMSG");
    writeFileSync(file, text);
    return file;
  };

  test("a staged file no node explains refuses the commit, naming the flag and how to answer it", () => {
    const dir = fx.repo({ "src/job.ts": job, "docs/job.md": doc() });
    fx.write(dir, { "src/other.ts": "export const x = 1;\n" });
    fx.git(dir, "add", "src/other.ts");
    const [status, out] = run(
      ["check", "--commit", msg(dir, "feat: other\n")],
      dir
    );
    expect(status).toBe(1);
    expect(out).toContain("src/other.ts: 1 hunk no node explains");
    expect(out).toContain("Flags answered:");
  });

  test("answered under a Flags answered: paragraph naming the flag's place, it passes; a doc's node by its doc and its label's first words", () => {
    const dir = fx.repo({ "src/job.ts": job, "docs/job.md": doc() });
    fx.write(dir, { "src/other.ts": "export const x = 1;\n" });
    fx.git(dir, "add", "-A");
    const answered =
      "feat: other\n\nFlags answered:\n- src/other.ts: a scratch file, not a flow\n\nCo-Authored-By: x\n";
    expect(run(["check", "--commit", msg(dir, answered)], dir)[0]).toBe(0);
    // A tree doc's node changed with no code: its doc › its label
    fx.git(dir, "commit", "-qm", "other");
    fx.write(dir, { "docs/job.md": doc().replace("send it", "send them") });
    fx.git(dir, "add", "-A");
    const [refused, out] = run(
      ["check", "--commit", msg(dir, "docs: words\n")],
      dir
    );
    expect([refused, out]).toEqual([
      1,
      expect.stringContaining("docs/job.md › send them"),
    ]);
    expect(
      run(
        [
          "check",
          "--commit",
          msg(
            dir,
            "docs: words\n\nFlags answered:\n- docs/job.md › send them: words only\n"
          ),
        ],
        dir
      )[0]
    ).toBe(0);
  });

  test("only what the commit holds counts: a flag of a file left unstaged doesn't hold it back; nothing staged, nothing to check", () => {
    const dir = fx.repo({ "src/job.ts": job, "docs/job.md": doc() });
    fx.write(dir, {
      "src/other.ts": "export const x = 1;\n",
      "notes.txt": "a\n",
    });
    fx.git(dir, "add", "notes.txt");
    const [status, out] = run(
      ["check", "--commit", msg(dir, "chore: notes\n")],
      dir
    );
    expect(out).not.toContain("src/other.ts");
    expect(out).toContain("notes.txt");
    expect(status).toBe(1);
    fx.git(dir, "reset", "-q");
    expect(
      run(["check", "--commit", msg(dir, "chore: nothing\n")], dir)[0]
    ).toBe(0);
  });

  // Run in-process: the CLI's coverage counts what its tests load (ADR-114)
  const open = async (dir: string, text: string) =>
    (await commitFlags(dir, msg(dir, text))).map((f) => f.text);

  test("what's staged is reviewed, as the commit it makes: a doc fixed only in the working tree explains nothing, an unstaged hunk holds nothing back", async () => {
    const dir = fx.repo({ "src/job.ts": job, "docs/job.md": doc() });
    fx.write(dir, {
      "src/other.ts": "export const x = 1;\n",
      "docs/job.md": doc().replace(
        "└── send it → src/job.ts#send",
        "├── send it → src/job.ts#send\n└── other → src/other.ts"
      ),
    });
    fx.git(dir, "add", "src/other.ts");
    expect(await open(dir, "feat: other\n")).toEqual([
      "src/other.ts: 1 hunk no node explains",
    ]);
    // A hunk of a staged file left unstaged is no part of the commit
    const pay =
      "export function pay(n: number) {\n  return n\n}\n\n\n\n\n\n\nexport function refund(n: number) {\n  return -n\n}\n";
    const two = fx.repo({
      "src/pay.ts": pay,
      "docs/pay.md":
        "# Pay\n\n```text\nPay\n└── pay it → src/pay.ts#pay\n```\n",
    });
    fx.write(two, {
      "src/pay.ts": pay.replace("return n\n", "return n + 0\n"),
    });
    fx.git(two, "add", "-A");
    fx.write(two, {
      "src/pay.ts": pay
        .replace("return n\n", "return n + 0\n")
        .replace("return -n", "return 0 - n"),
    });
    expect(await open(two, "fix: pay\n")).toEqual([]);
  });

  test("a commit that breaks a reference in a doc it leaves alone is refused: the doc's stale flag counts", async () => {
    const dir = fx.repo({ "src/job.ts": job, "docs/job.md": doc() });
    fx.write(dir, { "src/job.ts": job.replace("send", "dispatch") });
    fx.git(dir, "add", "src/job.ts");
    expect(await open(dir, "refactor: dispatch\n")).toContain(
      "docs/job.md › send it: src/job.ts#send: no send in src/job.ts"
    );
  });

  test("git's comment lines and what follows the scissors line answer nothing", async () => {
    const dir = fx.repo({ "src/job.ts": job, "docs/job.md": doc() });
    fx.write(dir, { "src/other.ts": "export const x = 1;\n" });
    fx.git(dir, "add", "src/other.ts");
    const template = [
      "feat: other",
      "",
      "Flags answered:",
      "- docs/job.md › send it: words",
      "# Please enter the commit message for your changes. Lines starting",
      "# with '#' will be ignored.",
      "#",
      "# Changes to be committed:",
      "#\tnew file:   src/other.ts",
      "#",
      "# A template's example: - src/other.ts: why",
    ].join("\n");
    expect(await open(dir, template)).toEqual([
      "src/other.ts: 1 hunk no node explains",
    ]);
    const verbose = [
      "feat: other",
      "",
      "Flags answered:",
      "- docs/job.md › send it: words",
      "# ------------------------ >8 ------------------------",
      "# Do not modify or remove the line above.",
      "- src/other.ts: a line of the diff",
    ].join("\n");
    expect(await open(dir, verbose)).toEqual([
      "src/other.ts: 1 hunk no node explains",
    ]);
  });

  test("in a linked worktree, through git's own hook, another worktree is read as it is: no false overlap", () => {
    const dir = fx.repo({ "src/job.ts": job, "docs/job.md": doc() });
    const wt = join(fx.scratch(), "wt");
    fx.git(dir, "worktree", "add", "-qb", "wt/words", wt);
    const hooks = fx.scratch();
    writeFileSync(
      join(hooks, "commit-msg"),
      `#!/bin/sh\nexec bun "${CLI}" check --commit "$1"\n`,
      { mode: 0o755 }
    );
    fx.write(wt, { "docs/job.md": doc().replace("send it", "send them") });
    const commit = (...args: string[]) =>
      spawnSync(
        "git",
        [
          "-C",
          wt,
          "-c",
          `core.hooksPath=${hooks}`,
          "-c",
          "user.name=t",
          "-c",
          "user.email=t@t",
          "-c",
          "commit.gpgsign=false",
          "commit",
          "-q",
          ...args,
          "-m",
          "docs: words\n\nFlags answered:\n- docs/job.md › send them: words only",
        ],
        { encoding: "utf-8" }
      );
    const done = commit("-a");
    expect([done.status, done.stderr]).toEqual([0, ""]);
  });

  test("an answer names its place as a token, before its ': ': not inside a longer path, a doc not by one of its nodes, a label not by a longer one", () => {
    const file = (f: string): Flag => ({
      kind: "unexplained",
      file: f,
      hunks: [0],
      text: `${f}: 1 hunk no node explains`,
    });
    const node = (d: string, label: string): Flag => ({
      kind: "stale",
      doc: d,
      node: "n",
      ref: "r",
      text: `${d} › ${label}: r: no such file`,
    });
    const overlap: Flag = {
      kind: "overlap",
      doc: "docs/index.md",
      worktree: "/w",
      text: "docs/index.md: also changed in the worktree /w",
    };
    expect(answers(["- src/a.ts: why"], file("a.ts"))).toBe(false);
    expect(answers(["- apps/x/a.ts: why"], file("x/a.ts"))).toBe(false);
    expect(answers(["- x/a.ts: why"], file("x/a.ts"))).toBe(true);
    expect(answers(["- x/a.ts and y.ts: why"], file("x/a.ts"))).toBe(true);
    expect(
      answers(["- docs/x.md › Pay: moved to src/pay.ts"], file("src/pay.ts"))
    ).toBe(false);
    expect(answers(["- docs/index.md › Pay: why"], overlap)).toBe(false);
    expect(answers(["- docs/index.md: why"], overlap)).toBe(true);
    expect(
      answers(["- docs/x.md › Refund money: why"], node("docs/x.md", "Refund"))
    ).toBe(false);
    expect(
      answers(["- docs/x.md › Refund: why"], node("docs/x.md", "Refund"))
    ).toBe(true);
    expect(
      answers(
        ["- docs/decisions.md › ADR-079, ADR-083: why"],
        node("docs/decisions.md", "ADR-083 · the gate")
      )
    ).toBe(true);
    expect(
      answers(
        ["- docs/decisions.md › ADR-0791: why"],
        node("docs/decisions.md", "ADR-079 · the gate")
      )
    ).toBe(false);
    // A label's own colon ends the place, so its words before it stand for it
    expect(
      answers(
        ["- docs/x.md › Doubts: why"],
        node("docs/x.md", "Doubts: where it was unsure")
      )
    ).toBe(true);
  });

  test("a blank line right after Flags answered: starts the paragraph at its first line", () => {
    expect(
      answeredIn(
        "feat: x\n\nFlags answered:\n\n- src/a.ts: why\n- src/b.ts: why\n\nCo-Authored-By: x\n"
      )
    ).toEqual(["- src/a.ts: why", "- src/b.ts: why"]);
  });
});
