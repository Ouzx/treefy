import { readFileSync } from "node:fs";

import { TOOLS } from "@treefy/cli/tools";
import { commit, repo, t } from "@treefy/core/test/fixture";
import { io } from "@treefy/local/io";
import { describe, expect, test } from "vitest";

import pkg from "../package.json" with { type: "json" };
import { namedIn } from "../src/flows";
import { statusOf } from "../src/status";
import { threadsOf } from "../src/threads";

const JOB = t(
  "export function pick(slots: number[]) {",
  "  return slots[0]",
  "}",
  "",
  "export function send(batch: string[]) {",
  "  return batch.length",
  "}",
  ""
);
/** A shop: a root tree that attaches the upload flow, which names the job's symbols and the log's file. */
const shop = () =>
  repo({
    "docs/index.md": t(
      "# Shop",
      "",
      "```text",
      "Shop",
      "└── uploads → [[docs/upload]]",
      "```",
      ""
    ),
    "docs/upload.md": t(
      "# Uploads",
      "",
      "```text",
      "Upload job (src/job.ts)",
      "├── 1. pick the batch → src/job.ts#pick",
      "└── 2. send it",
      "    └── logged → src/log.ts",
      "```",
      ""
    ),
    "src/job.ts": JOB,
    "src/log.ts": "log()\n",
  });

describe("the flow in the editor", () => {
  test("each node that names a file: its symbol's lines, its line in the doc, and the path to it from the root tree", async () => {
    const dir = shop();
    expect(await namedIn(io, dir, "src/job.ts", JOB)).toEqual([
      {
        doc: "docs/upload.md",
        title: "Uploads",
        id: "0",
        label: "Upload job",
        ref: "src/job.ts",
        lines: [0, 0],
        at: 3,
        path: ["Shop", "uploads", "Uploads"],
      },
      {
        doc: "docs/upload.md",
        title: "Uploads",
        id: "0.0",
        label: "pick the batch",
        ref: "src/job.ts#pick",
        lines: [0, 2],
        at: 4,
        path: ["Shop", "uploads", "Uploads", "pick the batch"],
      },
    ]);
    expect(
      (await namedIn(io, dir, "src/log.ts", "log()\n")).map((n) => [
        n.label,
        n.lines,
        n.at,
        n.path,
      ])
    ).toEqual([
      [
        "logged",
        [0, 0],
        6,
        ["Shop", "uploads", "Uploads", "send it", "logged"],
      ],
    ]);
    expect(await namedIn(io, dir, "README.md", "")).toEqual([]);
  });

  test("a symbol the file no longer holds draws at its top", async () => {
    const dir = shop();
    commit(dir, {
      "src/job.ts": JOB.replace("function pick", "function choose"),
    });
    const text = readFileSync(`${dir}/src/job.ts`, "utf-8");
    expect((await namedIn(io, dir, "src/job.ts", text))[1]?.lines).toEqual([
      0, 0,
    ]);
  });
});

describe("the review session as comment threads", () => {
  test("a note on lines of a file is a thread there, from the home's root: its words, its suggestion, the agent's reply", () => {
    const at = { file: "lib/src/job.ts", lines: [5, 7] as [number, number] };
    const base = { session: "s1", created: "2026-11-25T10:00:00.000Z" };
    expect(
      threadsOf(
        [
          {
            ...base,
            id: "n-1",
            kind: "must-fix",
            at,
            text: "Send only full batches.",
            suggest: {
              from: "  return batch.length",
              to: "  return batch.length > 0",
            },
          },
          {
            ...base,
            id: "n-2",
            at: { ...at, lines: [1, 1] },
            text: "Why?",
            resolved: "2026-11-25T11:00:00.000Z",
            reply: "It's the API's.",
          },
          {
            ...base,
            id: "n-3",
            at: { doc: "docs/upload.md", node: "send it" },
            text: "Not on code.",
          },
        ],
        "/ws"
      )
    ).toEqual([
      {
        id: "n-1",
        file: "/ws/lib/src/job.ts",
        lines: [4, 6],
        resolved: false,
        label: "must-fix",
        comments: [
          {
            author: "you",
            body: t(
              "Send only full batches.",
              "",
              "```diff",
              "-  return batch.length",
              "+  return batch.length > 0",
              "```"
            ),
          },
        ],
      },
      {
        id: "n-2",
        file: "/ws/lib/src/job.ts",
        lines: [0, 0],
        resolved: true,
        label: "note",
        comments: [
          { author: "you", body: "Why?" },
          { author: "agent", body: "It's the API's." },
        ],
      },
    ]);
  });
});

test("the status bar: the open notes and the flags, and what a press does", () => {
  expect(statusOf(2, 1)).toEqual({
    text: "$(comment-discussion) 2 $(warning) 1",
    tooltip: "treefy: 2 open notes, 1 flag. Open in treefy",
  });
  expect(statusOf(0, 0)).toEqual({
    text: "$(comment-discussion) 0",
    tooltip: "treefy: no open notes, no flags. Open in treefy",
  });
});

test("VS Code's agents get treefy's tools as the CLI describes them, each named treefy_<verb>", () => {
  expect(pkg.contributes.languageModelTools).toEqual(
    TOOLS.map((x) => ({
      name: `treefy_${x.name}`,
      toolReferenceName: `treefy-${x.name}`,
      displayName: `treefy ${x.name}`,
      canBeReferencedInPrompt: true,
      modelDescription: x.description,
      inputSchema: x.inputSchema,
    }))
  );
});
