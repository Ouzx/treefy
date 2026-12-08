import { execFileSync } from "node:child_process";
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  rmSync,
  statSync,
  utimesSync,
} from "node:fs";

import { describe, expect, test } from "vitest";

import {
  catalog,
  changeMark,
  docsNaming,
  idOf,
  mustReads,
  patch,
  review,
  targetOf,
} from "../src";
import type { Io, Review } from "../src";
import {
  branch,
  commit,
  git,
  io,
  repo,
  scratch,
  slow,
  t,
  write,
} from "./fixture";

const JOB = t(
  "export function pick(slots: number[]) {",
  "  return slots[0]",
  "}",
  "",
  "export function send(batch: string[]) {",
  "  for (const file of batch) upload(file)",
  "  return batch.length",
  "}",
  ""
);
/** The upload job's tree doc, with these nodes under its root. */
const doc = (...kids: string[]) =>
  t("# Uploads", "", "```text", "Upload job (src/job.ts)", ...kids, "```", "");
const NODES = [
  "├── 1. pick the batch → src/job.ts#pick",
  "└── 2. send it → src/job.ts#send",
];
const base = () => repo({ "src/job.ts": JOB, "docs/job.md": doc(...NODES) });
const SEND = JOB.replace("return batch.length", "return batch.length > 0");
const flags = (r: Review, kind?: string) =>
  r.flags.filter((f) => !kind || f.kind === kind).map((f) => f.text);
/** The repo the test is on; wt reviews one of its branches. */
let dir = "";
const wt = (name: string) => review(io, dir, { kind: "branch", name });

describe("links: each hunk to the nodes that explain it", () => {
  test("a hunk links to the node whose path#symbol it changes", async () => {
    dir = base();
    branch(dir, "wt/send", { "src/job.ts": SEND });
    const r = await wt("wt/send");
    expect(r.links).toEqual([
      {
        file: "src/job.ts",
        hunk: 0,
        doc: "docs/job.md",
        node: "0.1",
        ref: "src/job.ts#send",
        by: "symbol",
        lines: { side: "+", first: 5, last: 8 },
      },
    ]);
    expect(r.docs.map((d) => [d.path, d.status, d.title])).toEqual([
      ["docs/job.md", "unchanged", "Uploads"],
    ]);
    expect(r.flags).toEqual([]);
  });

  test("code removed with its node links to the node as it was", async () => {
    dir = base();
    branch(dir, "wt/drop", {
      "src/job.ts": JOB.slice(JOB.indexOf("export function send")),
      "docs/job.md": doc("└── 2. send it → src/job.ts#send"),
    });
    const r = await wt("wt/drop");
    expect(r.docs[0]!.tree).toBe(
      t(
        "```diff",
        " Upload job (src/job.ts)",
        "-├── 1. pick the batch → src/job.ts#pick",
        " └── 2. send it → src/job.ts#send",
        "```",
        ""
      )
    );
    expect(r.links).toEqual([
      {
        file: "src/job.ts",
        hunk: 0,
        doc: "docs/job.md",
        node: "0.0",
        ref: "src/job.ts#pick",
        by: "symbol",
        lines: { side: "-", first: 1, last: 3 },
      },
    ]);
    expect(r.flags).toEqual([]);
  });

  test("a hunk outside every symbol named in its file links to the nodes that name the whole file", async () => {
    dir = base();
    branch(dir, "wt/retry", {
      "src/job.ts": `${JOB}export function retry() {\n  return 3\n}\n`,
    });
    const r = await wt("wt/retry");
    expect(r.links).toEqual([
      {
        file: "src/job.ts",
        hunk: 0,
        doc: "docs/job.md",
        node: "0",
        ref: "src/job.ts",
        by: "path",
      },
    ]);
    expect(r.flags).toEqual([]);
  });

  test("a section names code for its node; a line reference names its file", async () => {
    dir = repo({
      "src/job.ts": JOB,
      "docs/job.md": `${doc("├── 1. pick the batch → src/job.ts:1", "└── 2. send it")}\n## send it\n\nCalls \`src/job.ts#send\`.\n`,
    });
    branch(dir, "wt/send", { "src/job.ts": SEND });
    branch(dir, "wt/pick", {
      "src/job.ts": JOB.replace("slots[0]", "slots[1]"),
    });
    expect(
      (await wt("wt/send")).links.map((l) => [l.node, l.ref, l.by])
    ).toEqual([["0.1", "src/job.ts#send", "symbol"]]);
    expect(
      (await wt("wt/pick")).links.map((l) => [l.node, l.ref, l.by])
    ).toEqual([
      ["0", "src/job.ts", "path"],
      ["0.0", "src/job.ts:1", "path"],
    ]);
  });
});

describe("flags: what a machine can tell before anyone reads", () => {
  test("tests, snapshots, a submodule's pointer and .gitmodules need no node, wherever the review runs", async () => {
    const lib = repo({ "lib.ts": "export const a = 1\n" });
    dir = repo({
      "src/job.ts": JOB,
      "docs/job.md": doc(...NODES),
      "src/__snapshots__/job.test.ts.snap": "a\n",
    });
    git(dir, "checkout", "-qb", "wt/sub");
    git(dir, "submodule", "add", "-q", lib, "lib");
    commit(dir, {
      "src/__snapshots__/job.test.ts.snap": "b\n",
      "src/job.test.d.ts": "export {}\n",
      "Tests/AppTests/JobTests.swift": "x\n",
      "App.Tests/JobTests.cs": "x\n",
    });
    git(dir, "checkout", "-q", "main");
    expect(flags(await wt("wt/sub"))).toEqual([]);
  });

  test("a change no node explains; tests and Markdown need no node", async () => {
    dir = repo({
      "src/job.ts": JOB,
      "src/other.ts": "a\n",
      "docs/job.md": doc(...NODES),
      "test/job.test.ts": "x\n",
      "README.md": "r\n",
    });
    branch(dir, "wt/misc", {
      "src/other.ts": "b\n",
      "test/job.test.ts": "y\n",
      "src/job.spec.ts": "z\n",
      "README.md": "s\n",
    });
    const r = await wt("wt/misc");
    expect(r.flags).toEqual([
      {
        kind: "unexplained",
        file: "src/other.ts",
        hunks: [0],
        text: "src/other.ts: 1 hunk no node explains",
      },
    ]);
  });

  test("a node change with no code behind it, once for a new branch of nodes", async () => {
    dir = base();
    branch(dir, "wt/log", {
      "src/job.ts": SEND,
      "docs/job.md": doc(
        "├── 1. pick the batch → src/job.ts#pick",
        "├── 2. send it → src/job.ts#send",
        "│   └── counts the files sent",
        "└── 3. log it → src/job.ts#pick",
        "    └── one line per batch"
      ),
    });
    const r = await wt("wt/log");
    expect(r.flags).toEqual([
      {
        kind: "unbacked",
        doc: "docs/job.md",
        node: "0.2",
        text: "docs/job.md › log it: added, with no code change behind it",
      },
    ]);
  });

  test("a node reworded is one change: the removed line goes with the added line that took its place", async () => {
    const words = doc(
      "├── 1. pick the batch → src/job.ts#pick",
      "└── 2. send them → src/job.ts#send"
    );
    dir = base();
    branch(dir, "wt/words", { "docs/job.md": words });
    expect(flags(await wt("wt/words"))).toEqual([
      "docs/job.md › send them: changed, with no code change behind it",
    ]);
    branch(dir, "wt/both", { "docs/job.md": words, "src/job.ts": SEND });
    expect(flags(await wt("wt/both"))).toEqual([]);
  });

  test("under a reworded parent, a reworded child pairs with its new words too", async () => {
    dir = base();
    const words = t(
      "# Uploads",
      "",
      "```text",
      "Upload jobs (src/job.ts)",
      "├── 1. pick the batch → src/job.ts#pick",
      "└── 2. send it → src/job.ts",
      "```",
      ""
    );
    branch(dir, "wt/retry", {
      "src/job.ts": `${JOB}export function retry() {\n  return 3\n}\n`,
      "docs/job.md": words,
    });
    expect(flags(await wt("wt/retry"))).toEqual([]);
  });

  test("a stale reference: a file, symbol, line, tree doc or node that is not there", async () => {
    dir = base();
    const kids = [
      "├── 1. pick the batch → src/job.ts#pick",
      "├── 2. send it → src/job.ts#send",
      "├── gone → src/gone.ts#x",
      "├── nope → src/job.ts#nope",
      "├── far → src/job.ts:99",
      "├── see [[missing]]",
      "└── see [[job#nowhere]]",
    ];
    branch(dir, "wt/refs", { "docs/job.md": doc(...kids) });
    expect(flags(await wt("wt/refs"), "stale")).toEqual([
      "docs/job.md › gone: src/gone.ts#x: no such file",
      "docs/job.md › nope: src/job.ts#nope: no nope in src/job.ts",
      "docs/job.md › far: src/job.ts:99: src/job.ts has 8 lines",
      "docs/job.md › see [[missing]]: [[missing]]: no tree doc missing",
      "docs/job.md › see [[job#nowhere]]: [[job#nowhere]]: no nowhere in docs/job.md",
    ]);
  });

  test("code that a doc the change left alone still names is checked too", async () => {
    dir = base();
    branch(dir, "wt/rename", {
      "src/job.ts": JOB.replace("function send", "function push"),
    });
    const r = await wt("wt/rename");
    expect(r.links.map((l) => l.node)).toEqual(["0.1"]);
    expect(flags(r)).toEqual([
      "docs/job.md › send it: src/job.ts#send: no send in src/job.ts",
    ]);
  });

  test("a function moved out of the file its node names is stale, though that file still calls it over several lines", async () => {
    dir = base();
    branch(dir, "wt/move", {
      "src/job.ts": JOB.replace(
        t(
          "export function send(batch: string[]) {",
          "  for (const file of batch) upload(file)",
          "  return batch.length",
          "}"
        ),
        t(
          "export function run(batch: string[]) {",
          "  send(",
          "    batch,",
          "  )",
          "}"
        )
      ),
      "src/send.ts": t(
        "export function send(batch: string[]) {",
        "  return batch.length",
        "}",
        ""
      ),
    });
    expect(flags(await wt("wt/move"), "stale")).toEqual([
      "docs/job.md › send it: src/job.ts#send: no send in src/job.ts",
    ]);
  });

  test("an edit to the doc comment above a symbol is that symbol's change", async () => {
    dir = base();
    branch(dir, "wt/doc", {
      "src/job.ts": JOB.replace(
        "export function send",
        t("/** Sends each file. */", "export function send")
      ),
    });
    const r = await wt("wt/doc");
    expect(r.links.map((l) => [l.node, l.by])).toEqual([["0.1", "symbol"]]);
    expect(r.flags).toEqual([]);
  });

  test("a section that names no node", async () => {
    dir = base();
    branch(dir, "wt/sec", {
      "src/job.ts": SEND,
      "docs/job.md": `${doc(...NODES)}\n## send it\n\nUp to 5.\n\n## sending\n\nOld words.\n`,
    });
    expect(flags(await wt("wt/sec"))).toEqual([
      'docs/job.md: the section "sending" names no node',
    ]);
  });

  test("a node that names no code and only attaches other trees is navigation: it needs no code behind it", async () => {
    const index = (...kids: string[]) =>
      t("# Docs", "", "```text", "Docs", ...kids, "```", "");
    dir = repo({
      "src/job.ts": JOB,
      "docs/index.md": index("└── uploads → [[docs/job]]"),
      "docs/job.md": doc(...NODES),
    });
    const retry = t(
      "# Retry",
      "```text",
      "Retry",
      "└── again → src/job.ts#send",
      "```",
      ""
    );
    branch(dir, "wt/nav", {
      "docs/index.md": index(
        "├── uploads → [[docs/job]]",
        "└── retries → [[docs/retry]]"
      ),
      "docs/retry.md": retry,
      "src/job.ts": SEND,
    });
    expect(flags(await wt("wt/nav"))).toEqual([]);
  });

  test("a tree doc the root can't reach: one the change adds unattached, or one it cuts off", async () => {
    const index = (...kids: string[]) =>
      t("# Docs", "", "```text", "Docs", ...kids, "```", "");
    dir = repo({
      "src/job.ts": JOB,
      "docs/index.md": index("└── uploads → [[docs/job]]"),
      "docs/job.md": doc(...NODES),
    });
    branch(dir, "wt/new", {
      "docs/retry.md": t(
        "# Retry",
        "```text",
        "Retry",
        "└── again → src/job.ts#send",
        "```",
        ""
      ),
    });
    expect(flags(await wt("wt/new"), "unreachable")).toEqual([
      "docs/retry.md: the root tree, docs/index.md, can't reach it",
    ]);
    branch(dir, "wt/cut", {
      "docs/index.md": index("└── uploads ← see [[docs/job]]"),
    });
    const r = await wt("wt/cut");
    expect(flags(r, "unreachable")).toEqual([
      "docs/job.md: the root tree, docs/index.md, can't reach it",
    ]);
    expect(r.docs.find((d) => d.path === "docs/index.md")!.attach).toEqual([
      { node: "0.0", doc: "docs/job.md" },
    ]);
  });

  test("a link from a doc the change left alone, to a node or a doc the change renamed or deleted, is stale", async () => {
    const other = t(
      "# Other",
      "```text",
      "Other",
      "└── retries → see [[job#send it]]",
      "```",
      ""
    );
    dir = repo({
      "src/job.ts": JOB,
      "docs/job.md": doc(...NODES),
      "docs/other.md": other,
    });
    branch(dir, "wt/rename", {
      "docs/job.md": doc(NODES[0]!, "└── 2. send them → src/job.ts#send"),
      "src/job.ts": SEND,
    });
    expect(flags(await wt("wt/rename"), "stale")).toEqual([
      "docs/other.md › retries: [[job#send it]]: no send it in docs/job.md",
    ]);
    branch(dir, "wt/drop", { "docs/job.md": null });
    expect(flags(await wt("wt/drop"), "stale")).toEqual([
      "docs/other.md › retries: [[job#send it]]: no tree doc job",
    ]);
  });

  test("a link whose first folder names a repo linked to the project is checked in that repo's working tree: its doc, from its top or by the end of its path, and its node", async () => {
    const billing = repo({
      "docs/pay.md": t(
        "# Pay",
        "",
        "```tree",
        "Pay",
        "└── charge it",
        "```",
        ""
      ),
    });
    dir = base();
    branch(dir, "wt/far", {
      "docs/job.md": doc(
        ...NODES.slice(0, 1),
        "├── 2. send it → src/job.ts#send ← see [[billing/docs/pay]]",
        "├── charged → [[billing/pay#charge it]]",
        "├── nothing ← see [[billing/docs/gone]]",
        "├── no node ← see [[billing/docs/pay#refund]]",
        "└── unlinked ← see [[ledger/docs/book]]"
      ),
    });
    const far = (linked?: Record<string, string>) =>
      review(io, dir, { kind: "branch", name: "wt/far" }, linked);
    expect(flags(await far({ billing }), "stale")).toEqual([
      "docs/job.md › nothing: [[billing/docs/gone]]: no tree doc billing/docs/gone",
      "docs/job.md › no node: [[billing/docs/pay#refund]]: no refund in billing/docs/pay.md",
      "docs/job.md › unlinked: [[ledger/docs/book]]: no tree doc ledger/docs/book",
    ]);
    // Not linked, or linked to a folder that is gone: none of them resolves
    expect(flags(await far(), "stale")).toHaveLength(5);
    expect(
      flags(await far({ billing: `${billing}/gone` }), "stale")
    ).toHaveLength(5);
  });

  test("a doc renamed or deleted leaves the links to it stale, from docs the change left alone", async () => {
    dir = repo({
      "src/job.ts": JOB,
      "docs/job.md": doc(...NODES),
      "docs/other.md": t(
        "# Other",
        "```text",
        "Other",
        "└── uploads → [[job]]",
        "```",
        ""
      ),
    });
    branch(dir, "wt/move", {
      "docs/job.md": null,
      "docs/jobs.md": doc(...NODES),
    });
    expect(flags(await wt("wt/move"), "stale")).toEqual([
      "docs/other.md › uploads: [[job]]: no tree doc job",
    ]);
  });

  test("a worktree on a branch with no commits yet is left out", async () => {
    dir = base();
    git(
      dir,
      "worktree",
      "add",
      "-q",
      "--orphan",
      "-b",
      "wt/empty",
      `${scratch()}/wt-empty`
    );
    branch(dir, "wt/doc", {
      "src/job.ts": SEND,
      "docs/job.md": doc(...NODES).replace("Upload job", "Upload jobs"),
    });
    expect(flags(await wt("wt/doc"))).toEqual([]);
  });

  test("a commit is not an overlap with the branch that holds it", async () => {
    dir = base();
    const a = `${scratch()}/wt-a`;
    git(dir, "worktree", "add", "-q", "-b", "wt/a", a, "main");
    const sha = commit(a, {
      "src/job.ts": SEND,
      "docs/job.md": doc(...NODES).replace("Upload job", "Upload jobs"),
    });
    expect((await review(io, dir, { kind: "commit", rev: sha })).flags).toEqual(
      []
    );
    write(a, {
      "docs/job.md": doc(...NODES).replace("Upload job", "Upload work"),
    });
    expect(
      (
        await review(io, dir, await targetOf(io, dir, `worktree:${a}/docs`))
      ).flags.filter((f) => f.kind === "overlap")
    ).toEqual([]);
  });

  test("reading the other worktrees writes nothing to their index, so an agent's commit there never meets a lock", async () => {
    dir = base();
    const b = `${scratch()}/wt-b`;
    git(dir, "worktree", "add", "-q", "-b", "wt/b", b, "main");
    write(b, {
      "docs/job.md": doc(...NODES).replace("Upload job", "Upload work"),
    });
    utimesSync(`${b}/src/job.ts`, new Date(), new Date(Date.now() + 5000));
    const index = git(
      b,
      "rev-parse",
      "--path-format=absolute",
      "--git-path",
      "index"
    ).trim();
    // A submodule's index too: diff-index asks each submodule whether it is dirty
    const lib = repo({ "lib.ts": "export const a = 1\n" });
    git(b, "submodule", "add", "-q", lib, "lib");
    utimesSync(`${b}/lib/lib.ts`, new Date(), new Date(Date.now() + 5000));
    const libIndex = git(
      `${b}/lib`,
      "rev-parse",
      "--path-format=absolute",
      "--git-path",
      "index"
    ).trim();
    const libBefore = statSync(libIndex).mtimeMs;
    branch(dir, "wt/doc", {
      "src/job.ts": SEND,
      "docs/job.md": doc(...NODES).replace("Upload job", "Upload jobs"),
    });
    await catalog(io, dir);
    await wt("wt/doc");
    const top = statSync(index).mtimeMs;
    await review(io, dir, { kind: "worktree", path: b });
    expect([statSync(libIndex).mtimeMs, statSync(index).mtimeMs]).toEqual([
      libBefore,
      top,
    ]);
  });

  test("a cross-link back up the tree to the root leaves it the root, beside a doc nothing links to", async () => {
    const index = t(
      "# Docs",
      "```text",
      "Docs",
      "└── uploads → [[docs/job]]",
      "```",
      ""
    );
    const job = (word: string) =>
      doc(
        NODES[0]!,
        `├── 2. ${word} it → src/job.ts#send`,
        "└── back to the start ← see [[docs/index]]"
      );
    dir = repo({
      "src/job.ts": JOB,
      "docs/index.md": index,
      "docs/job.md": job("send"),
      "docs/notes.md": t(
        "# Notes",
        "```text",
        "Notes",
        "└── a note",
        "```",
        ""
      ),
    });
    branch(dir, "wt/x", { "docs/job.md": job("ship"), "src/job.ts": SEND });
    expect(flags(await wt("wt/x"), "unreachable")).toEqual([]);
    expect((await catalog(io, dir)).root).toBe("docs/index.md");
  });

  test("without index.md or docs/index.md nothing is flagged unreachable; the catalog shows the top of the biggest tree first", async () => {
    const uploads = t(
      "# Uploads",
      "```text",
      "Uploads",
      "├── retries → [[docs/retry]]",
      "└── auth → [[docs/auth]]",
      "```",
      ""
    );
    const retry = t(
      "# Retry",
      "```text",
      "Retry",
      "└── again ← see [[docs/uploads]]",
      "```",
      ""
    );
    dir = repo({
      "docs/uploads.md": uploads,
      "docs/retry.md": retry,
      "docs/auth.md": t("# Auth", "```text", "Auth", "└── sign in", "```", ""),
      "docs/changelog.md": t(
        "# Changelog",
        "```text",
        "Changelog",
        "└── v1",
        "```",
        ""
      ),
      "docs/adr.md": t(
        "# ADR",
        "```text",
        "ADR",
        "└── context ← see [[docs/uploads]]",
        "```",
        ""
      ),
    });
    branch(dir, "wt/new", {
      "docs/billing.md": t(
        "# Billing",
        "```text",
        "Billing",
        "└── back ← see [[docs/uploads]]",
        "```",
        ""
      ),
      "docs/retry.md": retry.replace("again", "once more"),
    });
    expect(flags(await wt("wt/new"), "unreachable")).toEqual([]);
    expect((await catalog(io, dir)).root).toBe("docs/uploads.md");
  });

  test("a doc moved, with a new one at its old path, reads as two docs", async () => {
    dir = repo({
      "src/job.ts": JOB,
      "docs/job.md": doc("├── pick", "└── retries → [[docs/retry]]"),
      "docs/retry.md": t("# Retry", "```text", "Retry", "└── again", "```", ""),
    });
    git(dir, "mv", "docs/job.md", "docs/jobs.md");
    write(dir, {
      "docs/job.md": t(
        "# Jobs",
        "```text",
        "Jobs → [[docs/jobs]]",
        "└── list",
        "```",
        ""
      ),
    });
    const r = await review(io, dir, { kind: "worktree", path: dir });
    expect(
      r.docs.map((d) => [d.path, d.status, d.attach.map((a) => a.doc)])
    ).toEqual([
      ["docs/job.md", "added", ["docs/jobs.md"]],
      ["docs/jobs.md", "renamed", ["docs/retry.md"]],
    ]);
  });

  test("a submodule's doc a top-level change cuts off is flagged", async () => {
    const lib = repo({
      "docs/api.md": t("# API", "```text", "API", "└── calls", "```", ""),
    });
    const index = (link: string) =>
      t(
        "# Docs",
        "```text",
        "Docs",
        `└── the library ${link} [[lib/docs/api]]`,
        "```",
        ""
      );
    dir = repo({ "docs/index.md": index("→") });
    git(dir, "submodule", "add", "-q", lib, "lib");
    git(dir, "commit", "-qm", "add lib");
    branch(dir, "wt/cut", { "docs/index.md": index("←") });
    expect(flags(await wt("wt/cut"), "unreachable")).toEqual([
      "lib/docs/api.md: the root tree, docs/index.md, can't reach it",
    ]);
  });

  test("a submodule with a root tree of its own: its root, not the workspace's, reaches its docs, in the review and the catalog", async () => {
    const tree = (title: string, ...kids: string[]) =>
      t(`# ${title}`, "```text", title, ...kids, "```", "");
    const lib = repo({
      "docs/index.md": tree("Lib", "└── the API → [[docs/api]]"),
      "docs/api.md": tree("API", "└── calls"),
    });
    dir = repo({ "docs/index.md": tree("Docs", "└── the job") });
    git(dir, "submodule", "add", "-q", lib, "lib");
    git(dir, "commit", "-qm", "add lib");
    // The submodule's branch changes a doc its root attaches, and adds one it doesn't
    git(`${dir}/lib`, "checkout", "-qb", "wt/api");
    commit(`${dir}/lib`, {
      "docs/api.md": tree("API", "└── calls, retried"),
      "docs/stray.md": tree("Stray", "└── nothing"),
    });
    expect(flags(await wt("wt/api"), "unreachable")).toEqual([
      "lib/docs/stray.md: the root tree, lib/docs/index.md, can't reach it",
    ]);
    const cat = await catalog(io, dir);
    expect([cat.root, cat.roots]).toEqual([
      "docs/index.md",
      ["docs/index.md", "lib/docs/index.md"],
    ]);
    expect(cat.flows.filter((f) => f.loose).map((f) => f.path)).toEqual([
      "lib/docs/stray.md",
    ]);
  });

  test("a branch stacked on another worktree's branch holds that branch's change: no overlap", async () => {
    dir = base();
    const a = `${scratch()}/wt-a`;
    git(dir, "worktree", "add", "-q", "-b", "wt/a", a, "main");
    commit(a, {
      "src/job.ts": SEND,
      "docs/job.md": doc(...NODES).replace("Upload job", "Upload jobs"),
    });
    git(dir, "branch", "wt/b", "wt/a");
    git(dir, "checkout", "-q", "wt/b");
    commit(dir, { "src/job.ts": SEND.replace("> 0", "> 1") });
    git(dir, "checkout", "-q", "main");
    expect(flags(await wt("wt/b"), "overlap")).toEqual([]);
  });

  test("a worktree whose folder is gone is left out", async () => {
    dir = base();
    const gone = `${scratch()}/wt-gone`;
    git(dir, "worktree", "add", "-q", "-b", "wt/gone", gone, "main");
    rmSync(gone, { recursive: true, force: true });
    branch(dir, "wt/doc", {
      "src/job.ts": SEND,
      "docs/job.md": doc(...NODES).replace("Upload job", "Upload jobs"),
    });
    expect(flags(await wt("wt/doc"))).toEqual([]);
    expect((await catalog(io, dir)).variants.map((v) => v.id)).toEqual([
      "branch:wt/doc",
    ]);
  });

  test("a submodule whose git folder is absorbed into its superproject's is no other worktree of itself", async () => {
    // git worktree list names the checkout's git folder, .git/modules/<name>, whose core.worktree leads back to it
    const lib = base();
    const top = repo({ "README.md": "top\n" });
    git(top, "submodule", "add", "-q", lib, "lib");
    git(top, "commit", "-qm", "add lib");
    const sub = `${top}/lib`;
    write(sub, {
      "docs/job.md": doc(...NODES).replace("send it", "send them"),
    });
    expect(
      flags(await review(io, sub, { kind: "worktree", path: sub }), "overlap")
    ).toEqual([]);
    git(sub, "checkout", "-qb", "wt/doc");
    git(sub, "commit", "-qam", "doc");
    expect(
      flags(
        await review(io, sub, { kind: "branch", name: "wt/doc" }),
        "overlap"
      )
    ).toEqual([]);
  });

  test("two worktrees changing one tree doc", async () => {
    dir = base();
    const [a, b] = [`${scratch()}/wt-a`, `${scratch()}/wt-b`];
    git(dir, "worktree", "add", "-q", "-b", "wt/a", a, "main");
    commit(a, {
      "src/job.ts": SEND,
      "docs/job.md": doc(...NODES).replace("send it", "send them"),
    });
    git(dir, "worktree", "add", "-q", "-b", "wt/b", b, "main");
    write(b, {
      "docs/job.md": doc(...NODES).replace("pick the batch", "pick a batch"),
    });
    const r = await wt("wt/a");
    expect(r.flags.filter((f) => f.kind === "overlap")).toEqual([
      {
        kind: "overlap",
        doc: "docs/job.md",
        worktree: b,
        branch: "wt/b",
        text: `docs/job.md: also changed in the worktree ${b} (wt/b)`,
      },
    ]);
  });
});

describe("must read: the changes a must-read node explains", () => {
  test("a hunk a link ties to a must-read node, or one under it, is must-read, by its change's mark; the rest aren't", async () => {
    const fn = (name: string) =>
      t(`export function ${name}() {`, "  return 1", "}", "");
    dir = repo({
      "src/pay.ts": fn("charge"),
      "src/log.ts": fn("log"),
      "docs/pay.md": t(
        "# Pay",
        "",
        "```tree",
        "Legend: ① must read",
        "Pay",
        "├── charge the card ① → src/pay.ts#charge",
        "└── log it → src/log.ts#log",
        "```",
        ""
      ),
    });
    const two = (name: string) => fn(name).replace("1", "2");
    branch(dir, "wt/two", {
      "src/pay.ts": two("charge"),
      "src/log.ts": two("log"),
    });
    const r = await wt("wt/two");
    const pay = r.files.find((f) => f.path === "src/pay.ts")!;
    expect(r.files).toHaveLength(2);
    expect([...mustReads(r)]).toEqual([changeMark(pay, 0)]);
    // The nodes that name a file say they're must-read, so an agent about to change it knows
    expect(
      (await docsNaming(io, dir, ["src/pay.ts", "src/log.ts"]))[0]!.nodes
    ).toEqual([
      {
        id: "0.0",
        label: "charge the card",
        refs: ["src/pay.ts#charge"],
        must: true,
      },
      { id: "0.1", label: "log it", refs: ["src/log.ts#log"] },
    ]);
  });
});

describe("targets: a branch, a worktree, a commit", () => {
  test("a branch's base, when origin's HEAD names a branch that is gone: main", async () => {
    dir = base();
    branch(dir, "wt/send", { "src/job.ts": SEND });
    git(
      dir,
      "symbolic-ref",
      "refs/remotes/origin/HEAD",
      "refs/remotes/origin/master"
    );
    expect((await wt("wt/send")).repos[0]!.base).toBe(
      git(dir, "rev-parse", "main").trim()
    );
  });

  test("with no word, the branch checked out, even where a tag has its name", async () => {
    dir = base();
    branch(dir, "v2", { "src/job.ts": SEND });
    git(dir, "tag", "v2", "main");
    git(dir, "checkout", "-q", "v2");
    expect(await targetOf(io, dir)).toEqual({ kind: "branch", name: "v2" });
  });

  test("a word is a name unless it starts with branch:, worktree: or commit:", async () => {
    dir = base();
    branch(dir, "commits", { "src/job.ts": SEND });
    git(
      dir,
      "worktree",
      "add",
      "-q",
      "-b",
      "wt/two",
      `${scratch()}/branch2`,
      "main"
    );
    expect(await targetOf(io, dir, "commits")).toEqual({
      kind: "branch",
      name: "commits",
    });
    expect((await targetOf(io, dir, "branch2")).kind).toBe("worktree");
    expect(await targetOf(io, dir, "commit:commits")).toEqual({
      kind: "commit",
      rev: "commits",
    });
  });

  test("worktree: names only a worktree of this repo or a submodule: another repo's folder, whose config would run a command as git reads it, is refused", async () => {
    dir = base();
    const ran = `${scratch()}/ran`;
    // Another repo inside this one, as a folder a change commits, and one beside it, as an agent could make
    mkdirSync(`${dir}/vendor/other`, { recursive: true });
    for (const other of [
      repo({ "a.ts": "one\n" }, `${dir}/vendor/other`),
      repo({ "a.ts": "one\n" }),
    ]) {
      git(other, "config", "core.fsmonitor", `touch ${ran}; false`);
      write(other, { "a.ts": "two\n" });
      await expect(targetOf(io, dir, `worktree:${other}`)).rejects.toThrow(
        `${other} is no worktree of this repo or its submodules`
      );
    }
    expect(existsSync(ran)).toBe(false);
    expect(await targetOf(io, dir, `worktree:${dir}/docs`)).toEqual({
      kind: "worktree",
      path: dir,
    });
  });

  test("worktree: refuses a planted worktree that names this repo's git folder as its own, whose config.worktree would run a filter; real worktrees and submodules, absorbed or not, pass", async () => {
    dir = base();
    const ran = `${scratch()}/ran`;
    // git reads a worktree's own config.worktree once the repo turns it on, as git sparse-checkout does
    git(dir, "config", "extensions.worktreeConfig", "true");
    const evil = `${dir}/Downloads/evil`;
    mkdirSync(`${evil}/wt`, { recursive: true });
    write(evil, {
      ".git": "gitdir: wt\n",
      ".gitattributes": "* filter=a\n",
      "src/job.ts": "planted\n",
      "wt/commondir": "../../../.git\n",
      "wt/HEAD": "ref: refs/heads/main\n",
      "wt/config.worktree": `[filter "a"]\n\tclean = touch ${ran}; cat\n`,
    });
    copyFileSync(`${dir}/.git/index`, `${evil}/wt/index`);
    await expect(targetOf(io, dir, `worktree:${evil}`)).rejects.toThrow(
      `${evil} is no worktree of this repo or its submodules`
    );
    expect(existsSync(ran)).toBe(false);
    // A worktree, a submodule whose git folder is absorbed, and one that keeps its own
    const tree = `${scratch()}/tree`;
    git(dir, "worktree", "add", "-q", "-b", "wt/tree", tree, "main");
    const lib = repo({ "a.ts": "one\n" });
    git(dir, "submodule", "add", "-q", lib, "lib");
    git(lib, "clone", "-q", lib, `${dir}/own`);
    git(dir, "submodule", "add", "-q", lib, "own");
    for (const path of [tree, `${dir}/lib`, `${dir}/own`]) {
      expect(await targetOf(io, dir, `worktree:${path}`)).toEqual({
        kind: "worktree",
        path,
      });
    }
  });

  test("a branch and a tag of one name, and git set to color everything or show submodule diffs inline, read the same", async () => {
    dir = base();
    branch(dir, "v1", { "src/job.ts": SEND });
    git(dir, "tag", "v1", "main");
    git(dir, "config", "color.ui", "always");
    git(dir, "config", "diff.submodule", "diff");
    expect((await catalog(io, dir)).variants.map((v) => v.id)).toEqual([
      "branch:v1",
    ]);
    expect((await wt("v1")).links.map((l) => l.node)).toEqual(["0.1"]);
  });

  test("a branch's changes since it left main: what main got since is not the branch's", async () => {
    dir = base();
    branch(dir, "wt/send", { "src/job.ts": SEND });
    commit(dir, { "src/other.ts": "later on main\n" });
    const r = await wt("wt/send");
    expect(r.repos).toEqual([
      {
        path: "",
        base: git(dir, "rev-parse", "main~").trim(),
        head: git(dir, "rev-parse", "wt/send").trim(),
      },
    ]);
    expect(r.files.map((f) => f.path)).toEqual(["src/job.ts"]);
  });

  test("a branch's change is its PR's on GitHub: git's own diff from the merge base, renames found, hunks a line apart joined, whatever git is set to", async () => {
    const list = Array.from({ length: 20 }, (_, i) => `line ${i + 1}`);
    const kept = Array.from({ length: 10 }, (_, i) => `kept ${i + 1}`);
    dir = repo({
      "src/list.ts": t(...list, ""),
      "src/old.ts": t(...kept, ""),
      "src/gone.ts": "bye\n",
      "src/end.ts": "a\nb",
      "src/win.txt": "one\r\ntwo\r\n",
      "src/swap.ts": "z\n}\n}\n",
      "src/logo.bin": "\0one",
    });
    branch(dir, "wt/pr", {
      "src/list.ts": t(
        ...list.map((l) =>
          l === "line 4" || l === "line 12" ? `${l} changed` : l
        ),
        ""
      ),
      "src/old.ts": null,
      "src/new.ts": t(...kept.map((l) => (l === "kept 5" ? "five" : l)), ""),
      "src/gone.ts": null,
      "src/end.ts": "a\nc",
      "src/win.txt": "one\r\n2\r\n",
      "src/swap.ts": "}\ny\nz\n",
      "src/logo.bin": "\0two",
    });
    commit(dir, { "src/later.ts": "main moved on\n" });
    const fork = git(dir, "merge-base", "main", "wt/pr").trim();
    const github = patch(
      git(dir, "diff", "-M", "--inter-hunk-context=1", fork, "wt/pr")
    );
    for (const [key, value] of [
      ["diff.algorithm", "histogram"],
      ["diff.context", "1"],
      ["diff.indentHeuristic", "false"],
      ["diff.renames", "false"],
      ["diff.noprefix", "true"],
    ]) {
      git(dir, "config", key!, value!);
    }
    const r = await wt("wt/pr");
    expect(r.files).toEqual(github);
    expect(
      r.files.map((f) => [
        f.status,
        f.from ?? "",
        f.path,
        f.hunks.map((h) => `-${h.old},${h.oldLines} +${h.new},${h.newLines}`),
      ])
    ).toEqual([
      ["modified", "", "src/end.ts", ["-1,2 +1,2"]],
      ["deleted", "", "src/gone.ts", ["-1,1 +0,0"]],
      ["modified", "", "src/list.ts", ["-1,15 +1,15"]],
      ["modified", "", "src/logo.bin", []],
      ["renamed", "src/old.ts", "src/new.ts", ["-2,7 +2,7"]],
      ["modified", "", "src/swap.ts", ["-1,3 +1,3"]],
      ["modified", "", "src/win.txt", ["-1,2 +1,2"]],
    ]);
    const lines = (path: string) =>
      r.files.find((f) => f.path === path)!.hunks[0]!.lines;
    expect(lines("src/end.ts")).toEqual([
      " a",
      "-b",
      "\\ No newline at end of file",
      "+c",
      "\\ No newline at end of file",
    ]);
    expect(lines("src/swap.ts")).toEqual(["-z", "-}", " }", "+y", "+z"]);
    expect(lines("src/win.txt")).toEqual([" one\r", "-two\r", "+2\r"]);
  });

  test("a branch cut before main got its tree docs reads main's: its code links to their nodes", async () => {
    dir = repo({ "src/job.ts": JOB });
    branch(dir, "wt/send", { "src/job.ts": SEND });
    commit(dir, { "docs/job.md": doc(...NODES) });
    const r = await wt("wt/send");
    expect(r.links.map((l) => [l.doc, l.node, l.by])).toEqual([
      ["docs/job.md", "0.1", "symbol"],
    ]);
    expect(r.flags).toEqual([]);
  });

  test("main's docs are read only from a tip that moved past the branch's base, never a local main behind it", async () => {
    dir = repo({ "src/job.ts": JOB });
    commit(dir, { "docs/job.md": doc(...NODES) });
    git(dir, "update-ref", "refs/remotes/origin/main", "main");
    git(dir, "reset", "-q", "--hard", "main~");
    git(dir, "checkout", "-qb", "wt/send", "origin/main");
    commit(dir, { "src/job.ts": SEND });
    git(dir, "checkout", "-q", "main");
    expect((await wt("wt/send")).links.map((l) => l.node)).toEqual(["0.1"]);
  });

  test("a node main added since, naming code the branch never had, is not stale on it; one the branch broke is", async () => {
    dir = base();
    branch(dir, "wt/send", {
      "src/job.ts": SEND.replace("function pick", "function choose"),
    });
    commit(dir, {
      "docs/job.md": doc(
        NODES[0]!,
        "├── 2. send it → src/job.ts#send",
        "└── 3. retry → src/job.ts#retry"
      ),
      "src/job.ts": `${JOB}export function retry() {}\n`,
    });
    expect(flags(await wt("wt/send"), "stale")).toEqual([
      "docs/job.md › pick the batch: src/job.ts#pick: no pick in src/job.ts",
    ]);
  });

  test("a worktree's uncommitted changes, untracked files included", async () => {
    dir = base();
    write(dir, {
      "src/job.ts": JOB.replace("slots[0]", "slots[1]"),
      "src/new.ts": "export const a = 1\n",
    });
    const r = await review(io, dir, { kind: "worktree", path: dir });
    expect(r.repos).toEqual([
      { path: "", base: git(dir, "rev-parse", "HEAD").trim(), head: "" },
    ]);
    expect(
      r.files.map((f) => [f.path, f.status, f.hunks.map((h) => h.lines)])
    ).toEqual([
      [
        "src/job.ts",
        "modified",
        [
          [
            " export function pick(slots: number[]) {",
            "-  return slots[0]",
            "+  return slots[1]",
            " }",
            " ",
            " export function send(batch: string[]) {",
          ],
        ],
      ],
      ["src/new.ts", "added", [["+export const a = 1"]]],
    ]);
    expect(r.links.map((l) => [l.file, l.node])).toEqual([
      ["src/job.ts", "0.0"],
    ]);
    expect(flags(r)).toEqual(["src/new.ts: 1 hunk no node explains"]);
  });

  test("one commit, against its parent; the first commit against nothing", async () => {
    dir = base();
    const sha = commit(dir, {
      "src/job.ts": JOB.replace("slots[0]", "slots[1]"),
    });
    const r = await review(io, dir, { kind: "commit", rev: sha.slice(0, 7) });
    expect(r.repos).toEqual([
      { path: "", base: git(dir, "rev-parse", `${sha}~`).trim(), head: sha },
    ]);
    expect(r.links.map((l) => l.node)).toEqual(["0.0"]);
    const first = await review(io, dir, {
      kind: "commit",
      rev: git(dir, "rev-list", "--max-parents=0", "HEAD").trim(),
    });
    expect(first.docs.map((d) => [d.path, d.status])).toEqual([
      ["docs/job.md", "added"],
    ]);
    expect(first.files.map((f) => [f.path, f.status])).toEqual([
      ["src/job.ts", "added"],
    ]);
    expect(first.flags).toEqual([]);
  });

  test("a range of commits, from one (left out) to another, as one change; its id names both and reads back", async () => {
    dir = base();
    const one = commit(dir, {
      "src/job.ts": JOB.replace("slots[0]", "slots[1]"),
    });
    const two = commit(dir, { "src/other.ts": "two\n" });
    const three = commit(dir, { "src/third.ts": "three\n" });
    const range = { kind: "commit" as const, rev: three, from: one };
    expect(idOf(range)).toBe(`commit:${one}..${three}`);
    expect(await targetOf(io, dir, idOf(range))).toEqual(range);
    expect(idOf({ kind: "commit", rev: two })).toBe(`commit:${two}`);
    const r = await review(io, dir, range);
    expect(r.repos).toEqual([{ path: "", base: one, head: three }]);
    expect(r.files.map((f) => f.path)).toEqual([
      "src/other.ts",
      "src/third.ts",
    ]);
  });

  test("a branch in the repo and in its submodules reviews as one group", async () => {
    const lib = repo({
      "lib.ts": "export function load() {\n  return 1\n}\n",
      "docs/lib.md": t(
        "# Lib",
        "```text",
        "Lib",
        "└── load → lib.ts#load",
        "```",
        ""
      ),
    });
    dir = base();
    git(dir, "submodule", "add", "-q", lib, "lib");
    git(dir, "commit", "-qm", "add lib");
    branch(dir, "wt/x", { "src/job.ts": JOB.replace("slots[0]", "slots[1]") });
    git(`${dir}/lib`, "checkout", "-qb", "wt/x");
    commit(`${dir}/lib`, {
      "lib.ts": "export function load() {\n  return 2\n}\n",
    });
    const r = await review(io, dir, { kind: "branch", name: "wt/x" });
    expect(r.repos.map((x) => x.path)).toEqual(["", "lib"]);
    expect(r.files.map((f) => f.path)).toEqual(["src/job.ts", "lib/lib.ts"]);
    expect(r.links.map((l) => [l.file, l.doc, l.node])).toEqual([
      ["src/job.ts", "docs/job.md", "0.0"],
      ["lib/lib.ts", "lib/docs/lib.md", "0.0"],
    ]);
    expect(r.flags).toEqual([]);
  });
});

test("the tree docs that name given files, across the repo and its submodules, as the review reads their references", async () => {
  const lib = repo({
    "lib.ts": "export function load() {\n  return 1\n}\n",
    "docs/lib.md": t(
      "# Lib",
      "```text",
      "Lib",
      "└── load → lib.ts#load",
      "```",
      ""
    ),
  });
  dir = base();
  git(dir, "submodule", "add", "-q", lib, "lib");
  git(dir, "commit", "-qm", "add lib");
  git(dir, "config", "color.ui", "always");
  expect(await docsNaming(io, dir, ["lib/lib.ts", "src/job.ts"])).toEqual([
    {
      path: "docs/job.md",
      title: "Uploads",
      nodes: [
        { id: "0", label: "Upload job", refs: ["src/job.ts"] },
        { id: "0.0", label: "pick the batch", refs: ["src/job.ts#pick"] },
        { id: "0.1", label: "send it", refs: ["src/job.ts#send"] },
      ],
    },
    {
      path: "lib/docs/lib.md",
      title: "Lib",
      nodes: [{ id: "0.0", label: "load", refs: ["lib.ts#load"] }],
    },
  ]);
  expect((await docsNaming(io, dir, [])).map((d) => [d.path, d.nodes])).toEqual(
    [
      ["docs/job.md", []],
      ["lib/docs/lib.md", []],
    ]
  );
});

test("docsNaming checks only the references that can name a given file, so a big repo answers fast", async () => {
  dir = base();
  const blob = git(dir, "rev-parse", "HEAD:src/job.ts").trim();
  const info = Array.from(
    { length: 70_000 },
    (_, i) => `100644 ${blob}\tpkg${i % 700}/f${i}.ts`
  ).join("\n");
  execFileSync("git", ["-C", dir, "update-index", "--index-info"], {
    input: info,
  });
  const refs = Array.from(
    { length: 3000 },
    (_, i) => `├── step ${i} → f${i}.ts#a`
  );
  // Checking each of 3000 short references against all 70,000 files would take seconds
  write(dir, {
    "docs/many.md": t(
      "# Many",
      "```text",
      "Many",
      ...refs,
      "└── last",
      "```",
      ""
    ),
  });
  const started = performance.now();
  expect((await docsNaming(io, dir, [])).map((d) => d.path)).toEqual([
    "docs/job.md",
    "docs/many.md",
  ]);
  expect(
    (await docsNaming(io, dir, ["src/job.ts"])).map((d) => d.path)
  ).toEqual(["docs/job.md"]);
  expect(performance.now() - started).toBeLessThan(2000 * slow);
});

test("the catalog runs at most 8 git commands at once, across branches and submodules", async () => {
  dir = base();
  for (let i = 0; i < 12; i++) {
    branch(dir, `wt/b${i}`, { "src/job.ts": SEND.replace("> 0", `> ${i}`) });
  }
  const lib = repo({
    "docs/lib.md": t("# Lib", "```text", "Lib", "└── load", "```", ""),
  });
  for (let i = 0; i < 10; i++) {
    git(dir, "submodule", "add", "-q", lib, `lib${i}`);
  }
  git(dir, "commit", "-qm", "libs");
  let now = 0;
  let most = 0;
  const counted: Io = {
    ...io,
    git: async (args) => {
      most = Math.max(most, ++now);
      try {
        return await io.git(args);
      } finally {
        now--;
      }
    },
  };
  expect((await catalog(counted, dir)).variants).toHaveLength(12);
  expect(most).toBeLessThanOrEqual(8);
});

test("the catalog: every flow with its tree and what it attaches, the root, and the branches and worktrees that change each", async () => {
  dir = base();
  branch(dir, "wt/a", {
    "docs/job.md": doc(...NODES).replace("send it", "send them"),
  });
  branch(dir, "wt/b", { "src/job.ts": SEND });
  write(dir, {
    "docs/new.md": t(
      "# New",
      "```text",
      "New flow",
      "└── a step → [[docs/job#send it]]",
      "```",
      ""
    ),
  });
  const c = await catalog(io, dir);
  expect(c.variants.map((v) => [v.id, v.label, v.repos, v.docs])).toEqual([
    ["branch:wt/a", "wt/a", [""], ["docs/job.md"]],
    ["branch:wt/b", "wt/b", [""], []],
    [`worktree:${dir}`, "main · uncommitted", [""], ["docs/new.md"]],
  ]);
  expect(c.root).toBe("docs/new.md");
  expect(c.flows.map(({ tree: _, ...f }) => f)).toEqual([
    {
      path: "docs/job.md",
      title: "Uploads",
      attach: [],
      variants: ["branch:wt/a"],
    },
    {
      path: "docs/new.md",
      title: "New",
      attach: [{ node: "0.0", doc: "docs/job.md", at: "send it" }],
      variants: [`worktree:${dir}`],
    },
  ]);
  expect(c.flows[1]!.tree).toBe(
    t("```text", "New flow", "└── a step → [[docs/job#send it]]", "```")
  );
});
