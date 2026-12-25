import { spawnSync } from "node:child_process";

import * as fx from "@treefy/core/test/fixture";
import { t } from "@treefy/core/test/shape";
import type { Note } from "@treefy/local/app/types";

import { run as command } from "../commands";
import { CLI } from "./fixture";

export const JOB =
  "export function send(batch: string[]) {\n  return batch.length\n}\n";
export const SEND = JOB.replace("batch.length", "batch.length > 0");
export const DOC = t(
  "# Uploads",
  "",
  "```text",
  "Upload job (src/job.ts)",
  "└── send it → src/job.ts#send",
  "```",
  ""
);
export const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;

/** Runs the CLI in a folder, `input` on its stdin: its exit code, and what it prints, errors included. */
export const run = (args: string[], cwd: string, input?: string) => {
  const done = spawnSync("bun", [`${CLI}`, ...args], {
    cwd,
    encoding: "utf-8",
    input,
  });
  return [
    done.status,
    done.stdout.toString() + done.stderr.toString(),
  ] as const;
};

/**
 * A workspace with a map of its own and a lib submodule; lib has a worktree under worktrees/ on wt/send, which commits a change.
 * The agent works in that worktree; the notes and tours are kept in the workspace's store.
 */
export const workspace = () => {
  const lib = fx.repo({
    "src/job.ts": JOB,
    "scripts/job.ts": "send([])\n",
    "docs/job.md": DOC,
    "docs/index.md": t(
      "# Lib",
      "",
      "```text",
      "Lib",
      "└── jobs → [[docs/job]]",
      "```",
      ""
    ),
  });
  const ws = fx.repo({
    ".gitignore": "worktrees/\n",
    "docs/index.md": t(
      "# Workspace",
      "",
      "```text",
      "Workspace",
      "└── uploads → [[lib/docs/job]]",
      "```",
      ""
    ),
  });
  fx.git(ws, "submodule", "add", "-q", lib, "lib");
  fx.commit(ws, {}, "add lib");
  const wt = `${ws}/worktrees/wt-lib-send`;
  fx.git(`${ws}/lib`, "worktree", "add", "-q", "-b", "wt/send", wt);
  fx.commit(wt, { "src/job.ts": SEND }, "send only a full batch");
  return { ws, wt, store: `${ws}/.git/treefy` };
};

export const note = (
  id: string,
  session: string,
  minute: number,
  more: Partial<Note> = {}
): Note => ({
  id,
  session,
  entry: "branch:wt/send",
  at: {},
  text: `${id}.`,
  created: `2026-11-25T10:${String(minute).padStart(2, "0")}:00.000Z`,
  ...more,
});

export const TOUR = t(
  "# Send only full batches",
  "",
  "The job sent empty batches; now it doesn't.",
  "",
  "## The job's flow",
  "at: docs/job.md › send it",
  "code: src/job.ts#send",
  "",
  "`send` returns early on an empty batch:",
  "",
  "```markdown",
  "## not a step: a fence holds it",
  "```",
  "",
  "## Where it hangs",
  "at: docs/index.md › uploads",
  "",
  "The workspace's map: a path from the workspace's top is its own, before lib's that ends with it.",
  "",
  "## A line to check",
  "code: src/job.ts:2",
  "",
  "The guard.",
  ""
);

export const PRE = t(
  "# Ready but for the guard",
  "",
  "## ✗ The guard",
  "at: docs/job.md › send it",
  "",
  "A batch of one is still sent.",
  "",
  "## ? The return",
  "code: src/job.ts#send",
  "",
  "Callers read a count.",
  ""
);

/** Runs a command as treefy does, in this process, `text` on its stdin: what it says; one that ends in another code than 0 says so. */
export const say = async (dir: string, words: string[], text = "") => {
  const said = await command(words, { dir, stdin: async () => text });
  return said.code ? `[${said.code}] ${said.text}` : said.text;
};
/** The same with --json, read. */
export const data = async (dir: string, words: string[], text?: string) =>
  JSON.parse(await say(dir, [...words, "--json"], text));
