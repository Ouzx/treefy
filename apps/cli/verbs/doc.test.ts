import { spawn } from "node:child_process";
import { existsSync, readdirSync, readFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import * as fx from "@treefy/core/test/fixture";
import { t } from "@treefy/core/test/shape";
import { describe, expect, test } from "vitest";

import { CLI } from "../shared/fixture";
import { inRepo } from "../shared/repo";
import { JOB, SEND, run, workspace } from "../shared/workspace";

const JOB_DOC = t(
  "# Uploads",
  "",
  "```tree",
  "Upload job (src/job.ts)",
  "└── send it → src/job.ts#send",
  "```",
  "",
  "## old",
  "",
  "A section whose node is gone.",
  ""
);

/** A repo whose root tree attaches the job's doc, on a branch with a commit of its own, as an agent's work is. */
const fixture = () => {
  const dir = fx.repo({
    "src/job.ts": JOB,
    "docs/job.md": JOB_DOC,
    "docs/index.md": t(
      "# Jobs",
      "",
      "```tree",
      "Jobs",
      "└── uploads → [[docs/job]]",
      "```",
      ""
    ),
    "notes.md": t("# Notes", "", "Words, no tree.", ""),
  });
  fx.git(dir, "checkout", "-qb", "wt/send");
  fx.commit(dir, { "src/job.ts": SEND }, "send only a full batch");
  return dir;
};

/** How long treefy lets Claude Code's shell's own stdin stay silent, in ms (shared/stdin.ts, which the CLI alone loads). */
const SILENT = 5000;

/**
 * Runs a command as Claude Code's shell does, its stdin a socket: each piece of words written after its wait, in ms, then closed; with
 * none, left open, as Claude Code leaves its shell's in a call that holds a heredoc. Its exit code and what it prints, errors included.
 */
const agent = async (
  cwd: string,
  argv: string[],
  pieces: [number, string][] = []
) => {
  const child = spawn(argv[0]!, argv.slice(1), {
    cwd,
    env: { ...process.env, CLAUDECODE: "1" },
  });
  let out = "";
  child.stdout.on("data", (d: Buffer) => (out += d.toString()));
  child.stderr.on("data", (d: Buffer) => (out += d.toString()));
  const ended = new Promise<number | null>((done) => child.on("close", done));
  for (const [wait, words] of pieces) {
    await sleep(wait);
    child.stdin.write(words);
  }
  if (pieces.length) {
    child.stdin.end();
  }
  const code = await Promise.race([ended, sleep(SILENT + 20_000, "waiting")]);
  child.kill();
  return [code, out] as const;
};

const read = (dir: string, path: string) =>
  readFileSync(`${dir}/${path}`, "utf-8");

describe("treefy doc add, treefy doc edit and treefy section set", () => {
  test("treefy doc add writes a new tree doc, its folders too: the title, then the tree on stdin in a tree fence as Tidy draws it; a doc the root can't reach is flagged with its fix", () => {
    const dir = fixture();
    expect(
      run(
        ["doc", "add", "docs/flows/retry.md", "Retries"],
        dir,
        t(
          "```tree",
          "Retry job",
          "├──  1. wait ...... a minute → src/job.ts#send",
          "└── 2. try again",
          "```"
        )
      )
    ).toEqual([
      0,
      t(
        "Wrote docs/flows/retry.md; the review flags it, each with its fix:",
        "- docs/flows/retry.md: the root tree, docs/index.md, can't reach it → link it from a node of a doc the root reaches",
        ""
      ),
    ]);
    expect(read(dir, "docs/flows/retry.md")).toBe(
      t(
        "# Retries",
        "",
        "```tree",
        "Retry job",
        "├── 1. wait ... a minute → src/job.ts#send",
        "└── 2. try again",
        "```",
        ""
      )
    );
  });

  test("from a workspace's top, a doc in a worktree under it is reviewed in that worktree, its flags read from the worktree's top", () => {
    const { ws } = workspace();
    expect(
      run(
        ["doc", "add", "worktrees/wt-lib-send/docs/retry.md", "Retries"],
        ws,
        "Retry job\n└── try again → src/job.ts#retry\n"
      )
    ).toEqual([
      0,
      t(
        "Wrote worktrees/wt-lib-send/docs/retry.md; the review flags it, each with its fix:",
        "- docs/retry.md › try again: src/job.ts#retry: no retry in src/job.ts → point it at what exists, or drop it",
        "- docs/retry.md: the root tree, docs/index.md, can't reach it → link it from a node of a doc the root reaches",
        ""
      ),
    ]);
    expect(
      run(["doc", "add", "../elsewhere.md", "Away"], ws, "A\n└── b\n")
    ).toEqual([1, `treefy: ../elsewhere.md: outside the repo at ${ws}\n`]);
  });

  test("a folder or a doc the repo holds as a link out of it is outside the repo by its real path: refused, nothing written there", () => {
    const dir = fixture();
    const out = fx.scratch();
    fx.write(out, { "ext.md": JOB_DOC });
    symlinkSync(out, join(dir, "docs/shared"));
    symlinkSync(join(out, "ext.md"), join(dir, "docs/ext.md"));
    symlinkSync(join(out, "new.md"), join(dir, "docs/new.md"));
    fx.git(dir, "add", "-A");
    fx.git(dir, "commit", "-qm", "links");
    for (const [args, path] of [
      [["doc", "add", "docs/shared/x.md", "Away"], "docs/shared/x.md"],
      [["doc", "add", "docs/new.md", "Away"], "docs/new.md"],
      [["doc", "edit", "docs/ext.md"], "docs/ext.md"],
      [["section", "set", "docs/ext.md#send it"], "docs/ext.md"],
    ] as const) {
      expect(run([...args], dir, "A\n└── b\n")).toEqual([
        1,
        `treefy: ${path}: outside the repo at ${dir}\n`,
      ]);
    }
    expect(readdirSync(out)).toEqual(["ext.md"]);
    expect(read(out, "ext.md")).toBe(JOB_DOC);
    // In-process, as the CLI's coverage counts what its tests load (ADR-114); a link to a file inside is inside
    symlinkSync(join(dir, "docs/job.md"), join(dir, "docs/same.md"));
    expect(
      ["docs/shared/x.md", "docs/new.md", "docs/same.md", "docs/a/b.md"].map(
        (p) => inRepo(dir, join(dir, p))
      )
    ).toEqual([false, false, true, true]);
  });

  test("treefy doc add refuses a file already there and a tree that isn't one, writing nothing", () => {
    const dir = fixture();
    expect(
      run(["doc", "add", "docs/job.md", "Uploads"], dir, "Jobs\n└── a\n")
    ).toEqual([
      1,
      "treefy: docs/job.md: already there: treefy doc set rewrites its tree\n",
    ]);
    expect(read(dir, "docs/job.md")).toBe(JOB_DOC);
    expect(
      run(["doc", "add", "docs/new.md", "New"], dir, "No tree here.\n")
    ).toEqual([
      1,
      "treefy: docs/new.md: no tree given: a tree's lines start with ├── or └──, fenced or not\n",
    ]);
    expect(existsSync(`${dir}/docs/new.md`)).toBe(false);
    // treefy reads .md files alone: a path as a link writes one would make a doc nothing finds
    expect(
      run(["doc", "add", "docs/new", "New"], dir, "Jobs\n└── a\n")
    ).toEqual([1, "treefy: docs/new: a tree doc's file ends in .md\n"]);
    expect(existsSync(`${dir}/docs/new`)).toBe(false);
  });

  test("treefy doc edit sets a doc's tree from stdin, from any folder, its title and sections kept; the uncommitted write is read on a branch with commits of its own, a reference that names nothing and a section that names no node flagged with their fixes", () => {
    const dir = fixture();
    expect(
      run(
        ["doc", "edit", "job.md"],
        `${dir}/docs`,
        t(
          "Upload job (src/job.ts)",
          "├── send it → src/job.ts#send",
          "└── retry it → src/job.ts#retry",
          ""
        )
      )
    ).toEqual([
      0,
      t(
        "Wrote docs/job.md; the review flags it, each with its fix:",
        "- docs/job.md › retry it: src/job.ts#retry: no retry in src/job.ts → point it at what exists, or drop it",
        '- docs/job.md: the section "old" names no node → rename it to a node\'s label, or remove it',
        ""
      ),
    ]);
    expect(read(dir, "docs/job.md")).toBe(
      JOB_DOC.replace(
        "└── send it → src/job.ts#send",
        "├── send it → src/job.ts#send\n└── retry it → src/job.ts#retry"
      )
    );
  });

  test("treefy doc edit refuses a missing file, one that isn't a tree doc, two trees and a diff tree, writing nothing", () => {
    const dir = fixture();
    const tree = "Upload job\n└── send it\n";
    expect(run(["doc", "edit", "docs/nope.md"], dir, tree)).toEqual([
      1,
      "treefy: docs/nope.md: no such file: treefy doc add writes a new doc\n",
    ]);
    expect(run(["doc", "edit", "notes.md"], dir, tree)).toEqual([
      1,
      'treefy: notes.md: not a tree doc: it starts with a "# <title>" line, then its tree in a fence\n',
    ]);
    expect(
      run(
        ["doc", "edit", "docs/job.md"],
        dir,
        t("```tree", tree, "```", "```tree", tree, "```")
      )
    ).toEqual([1, "treefy: docs/job.md: 2 trees given: give one\n"]);
    expect(
      run(
        ["doc", "edit", "docs/job.md"],
        dir,
        t("```diff", " Upload job", "-└── send it", "+└── send them", "```")
      )
    ).toEqual([
      1,
      "treefy: docs/job.md: a diff tree given: write the tree as it should read\n",
    ]);
    expect(read(dir, "docs/job.md")).toBe(JOB_DOC);
    expect(read(dir, "notes.md")).toBe(t("# Notes", "", "Words, no tree.", ""));
  });

  test("treefy doc edit --title sets a doc's title with its tree, or alone with nothing on stdin; a title that isn't one line is refused", () => {
    const dir = fixture();
    const tree = "Upload job (src/job.ts)\n└── send them → src/job.ts#send\n";
    expect(
      run(["doc", "edit", "docs/job.md", "--title", "Sends"], dir, tree)
    ).toEqual([
      0,
      t(
        "Wrote docs/job.md; the review flags it, each with its fix:",
        '- docs/job.md: the section "old" names no node → rename it to a node\'s label, or remove it',
        ""
      ),
    ]);
    const both = JOB_DOC.replace("# Uploads", "# Sends").replace(
      "send it →",
      "send them →"
    );
    expect(read(dir, "docs/job.md")).toBe(both);
    expect(
      run(["doc", "edit", "docs/job.md", "--title", " Batches "], dir, "")[0]
    ).toBe(0);
    expect(read(dir, "docs/job.md")).toBe(both.replace("# Sends", "# Batches"));
    expect(run(["doc", "edit", "docs/job.md", "--title", ""], dir, "")).toEqual(
      [1, "treefy: docs/job.md: the title is one line of words\n"]
    );
    expect(run(["doc", "edit", "docs/job.md"], dir, "")).toEqual([
      1,
      "treefy: docs/job.md: no tree given: a tree's lines start with ├── or └──, fenced or not\n",
    ]);
    expect(read(dir, "docs/job.md")).toBe(both.replace("# Sends", "# Batches"));
    expect(run(["doc", "edit", "docs/job.md", "--title"], dir, "")[0]).toBe(2);
  });

  test.skipIf(process.platform !== "linux")(
    "in a shell of Claude Code's that leaves its own stdin open, a title alone or a section with no words says so and ends, writing nothing; words are waited for, however late their second half, or their first from who started treefy itself",
    async () => {
      const [alone, late, slow] = [fixture(), fixture(), fixture()];
      const sh = (...lines: string[]) => ["sh", "-c", t(...lines)];
      const treefy = `bun ${CLI}`;
      const tree = "Upload job (src/job.ts)\n└── send them → src/job.ts#send\n";
      const half = tree.indexOf("└──");
      const past = SILENT + 1000;
      const [open, halves, own] = await Promise.all([
        agent(
          alone,
          sh(
            `${treefy} doc edit docs/job.md --title Sends; echo "exit $?"`,
            `${treefy} doc edit docs/job.md --title Sends </dev/null >/dev/null; echo "exit $?"`
          )
        ),
        agent(
          late,
          sh(`${treefy} doc edit docs/job.md --title Sends`, "echo done"),
          [
            [200, tree.slice(0, half)],
            [past, tree.slice(half)],
          ]
        ),
        agent(
          slow,
          ["bun", CLI, "section", "set", "docs/job.md#send it"],
          [[past, "Words that took their time.\n"]]
        ),
      ]);
      expect(open).toEqual([
        0,
        "treefy: nothing came on stdin, which this shell leaves open, so nothing is written: give the tree or the words there, or </dev/null for a title alone or to take words away\nexit 1\nexit 0\n",
      ]);
      expect(read(alone, "docs/job.md")).toBe(
        JOB_DOC.replace("# Uploads", "# Sends")
      );
      expect([halves[0], own[0]]).toEqual([0, 0]);
      expect(read(late, "docs/job.md")).toBe(
        JOB_DOC.replace("# Uploads", "# Sends").replace(
          "send it →",
          "send them →"
        )
      );
      expect(read(slow, "docs/job.md")).toBe(
        `${JOB_DOC}\n## send it\n\nWords that took their time.\n`
      );
    }
  );

  test("treefy section set <path>#, no label, sets the root's words from stdin, between the tree and the first section; nothing on stdin removes them", () => {
    const dir = fixture();
    expect(
      run(
        ["section", "set", "docs/job.md#"],
        dir,
        "Uploads, one batch at a time.\n"
      )[0]
    ).toBe(0);
    const words = JOB_DOC.replace(
      "```\n\n## old",
      "```\n\nUploads, one batch at a time.\n\n## old"
    );
    expect(read(dir, "docs/job.md")).toBe(words);
    expect(run(["section", "set", "docs/job.md#"], dir, "")[0]).toBe(0);
    expect(read(dir, "docs/job.md")).toBe(JOB_DOC);
  });

  test("treefy section set writes a node's section from stdin; nothing on stdin removes one, one that names no node too; words for a label no node has are refused", () => {
    const dir = fixture();
    expect(
      run(
        ["section", "set", "docs/job.md#send it"],
        dir,
        "Only full batches.\n"
      )
    ).toEqual([
      0,
      t(
        "Wrote docs/job.md; the review flags it, each with its fix:",
        '- docs/job.md: the section "old" names no node → rename it to a node\'s label, or remove it',
        ""
      ),
    ]);
    expect(read(dir, "docs/job.md")).toBe(
      `${JOB_DOC}\n## send it\n\nOnly full batches.\n`
    );
    expect(run(["section", "set", "docs/job.md#old"], dir, "")).toEqual([
      0,
      "Wrote docs/job.md.\n",
    ]);
    const done = JOB_DOC.replace(
      "## old\n\nA section whose node is gone.\n",
      "## send it\n\nOnly full batches.\n"
    );
    expect(read(dir, "docs/job.md")).toBe(done);
    expect(
      run(["section", "set", "docs/job.md#nope"], dir, "Words.\n")
    ).toEqual([
      1,
      'treefy: docs/job.md: no node "nope" in its tree: treefy nodes lists them\n',
    ]);
    expect(
      run(["section", "set", "notes.md#send it"], dir, "Words.\n")
    ).toEqual([
      1,
      'treefy: notes.md: not a tree doc: it starts with a "# <title>" line, then its tree in a fence\n',
    ]);
    expect(read(dir, "docs/job.md")).toBe(done);
    expect(run(["section", "set", "docs/job.md"], dir, "Words.\n")[0]).toBe(2);
  });
});
