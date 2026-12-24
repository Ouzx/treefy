import { mkdirSync } from "node:fs";

import { describe, expect, test } from "vitest";

import { catalog, review } from "../src";
import type { Review, Target } from "../src";
import { branch, commit, git, io, repo, scratch, t, write } from "./fixture";
import { JOB, doc, NODES, base, SEND, flags } from "./review-helpers";

/** The repo the test is on; wt reviews one of its branches. */
let dir = "";
const wt = (name: string) => review(io, dir, { kind: "branch", name });

describe("flags: what a machine can tell before anyone reads", () => {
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

  test("a doc the change leaves no tree doc, words written before its tree, leaves the links to it stale, as deleting it does", async () => {
    const index = t(
      "# Docs",
      "",
      "```tree",
      "Docs",
      "└── uploads → [[docs/job]]",
      "```",
      ""
    );
    // One with no root line too: its diff tree still holds a bare root, which is no tree
    for (const job of [
      doc(...NODES),
      doc(...NODES).replace("Upload job (src/job.ts)\n", ""),
    ]) {
      dir = repo({
        "src/job.ts": JOB,
        "docs/index.md": index,
        "docs/job.md": job,
      });
      branch(dir, "wt/words", {
        "docs/job.md": job.replace("# Uploads\n", "# Uploads\n\nFirst.\n"),
      });
      const r = await wt("wt/words");
      expect(flags(r, "stale")).toEqual([
        "docs/index.md › uploads: [[docs/job]]: no tree doc docs/job",
      ]);
      expect(flags(r, "unreachable")).toEqual([]);
    }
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

  test("a link whose first folder is the repo's own name, its top folder's or its main worktree's, resolves in the repo itself as the review reads it, never in a repo linked by that name", async () => {
    const top = `${scratch()}/shop`;
    mkdirSync(top);
    const index = (...kids: string[]) =>
      t("# Shop", "", "```tree", "Shop", ...kids, "```", "");
    dir = repo(
      {
        "src/job.ts": JOB,
        "docs/job.md": doc(...NODES),
        "docs/index.md": index("└── jobs → [[shop/docs/job]]"),
      },
      top
    );
    branch(dir, "wt/self", {
      "docs/pay.md": t(
        "# Pay",
        "",
        "```tree",
        "Pay",
        "└── refund it",
        "```",
        ""
      ),
      "docs/index.md": index(
        "├── jobs → [[shop/docs/job]]",
        "├── pay → [[shop/docs/pay]]",
        "├── refunds ← see [[shop/docs/pay#refund it]]",
        "└── nothing ← see [[shop/docs/gone]]"
      ),
    });
    const elsewhere = repo({ "docs/pay.md": "# Pay\n" });
    const self = (root: string, linked?: Record<string, string>) =>
      review(io, root, { kind: "branch", name: "wt/self" }, linked);
    const wt2 = `${scratch()}/wt-shop-self`;
    git(dir, "worktree", "add", "-q", wt2, "wt/self");
    // From its top, from a worktree of it, and with a repo linked by its name
    for (const r of [
      await self(dir),
      await self(wt2),
      await self(dir, { shop: elsewhere }),
    ]) {
      expect(flags(r).filter((f) => !f.includes("no code change"))).toEqual([
        "docs/index.md › nothing: [[shop/docs/gone]]: no tree doc shop/docs/gone",
      ]);
      expect(
        r.docs.find((d) => d.path === "docs/index.md")!.attach.map((a) => a.doc)
      ).toEqual(["docs/job.md", "docs/pay.md"]);
    }
    // The catalog's flows attach by it too, so the doc it reaches isn't loose
    const job = (await catalog(io, dir)).flows.find(
      (f) => f.path === "docs/index.md"
    )!;
    expect(job.attach.map((a) => a.doc)).toEqual(["docs/job.md"]);
    // A doc the change left alone is checked where its link names a doc the change touched
    branch(dir, "wt/drop", { "docs/job.md": null });
    expect(
      flags(await review(io, dir, { kind: "branch", name: "wt/drop" }), "stale")
    ).toEqual([
      "docs/index.md › jobs: [[shop/docs/job]]: no tree doc shop/docs/job",
    ]);
  });

  test("a link into a linked repo, in a branch's review, is checked in that repo's worktree on the branch; without one, for a branch it doesn't have, or a review that isn't a branch's, in its linked folder", async () => {
    const pay = (...kids: string[]) =>
      t(
        "# Pay",
        "",
        "```tree",
        "Pay",
        ...kids.map((k, i) => `${i < kids.length - 1 ? "├──" : "└──"} ${k}`),
        "```",
        ""
      );
    const billing = repo({ "docs/pay.md": pay("charge it") });
    const beside = `${scratch()}/billing-far`;
    git(billing, "worktree", "add", "-qb", "wt/far", beside);
    // Read as the worktree holds it, committed or not
    write(beside, { "docs/pay.md": pay("charge it", "refund it") });
    branch(billing, "wt/other", { "docs/pay.md": pay("charge it", "void it") });
    dir = base();
    const job = doc(
      "├── 1. pick the batch → src/job.ts#pick ← see [[billing/docs/pay#refund it]]",
      "└── 2. send it → src/job.ts#send ← see [[billing/docs/pay#void it]]"
    );
    for (const name of ["wt/far", "wt/other", "wt/near"]) {
      branch(dir, name, { "docs/job.md": job });
    }
    const refund =
      "docs/job.md › pick the batch: [[billing/docs/pay#refund it]]: no refund it in billing/docs/pay.md";
    const voided =
      "docs/job.md › send it: [[billing/docs/pay#void it]]: no void it in billing/docs/pay.md";
    const of = async (target: Target) =>
      flags(await review(io, dir, target, { billing }), "stale");
    expect(await of({ kind: "branch", name: "wt/far" })).toEqual([voided]);
    expect(await of({ kind: "branch", name: "wt/other" })).toEqual([
      refund,
      voided,
    ]);
    expect(await of({ kind: "branch", name: "wt/near" })).toEqual([
      refund,
      voided,
    ]);
    expect(
      await of({ kind: "commit", rev: git(dir, "rev-parse", "wt/far").trim() })
    ).toEqual([refund, voided]);
    // A worktree on the branch follows it too: its uncommitted changes read beside billing's worktree on that branch
    const mine = `${scratch()}/job-far`;
    git(dir, "worktree", "add", "-q", mine, "wt/far");
    write(mine, { "docs/job.md": `${job}\nThe batch, then the send.\n` });
    expect(await of({ kind: "worktree", path: mine })).toEqual([voided]);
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

  test("a doc the branch renamed stays renamed when main moves on, or changes it too: never read again at its old path", async () => {
    const tree = (title: string, ...kids: string[]) =>
      t(`# ${title}`, "```text", title, ...kids, "```", "");
    dir = repo({
      "docs/index.md": tree("Docs", "└── the job → [[docs/a]]"),
      "docs/a.md": tree("A", "└── step"),
    });
    git(dir, "checkout", "-qb", "wt/move");
    git(dir, "mv", "docs/a.md", "docs/b.md");
    commit(dir, { "docs/index.md": tree("Docs", "└── the job → [[docs/b]]") });
    git(dir, "checkout", "-q", "main");
    commit(dir, { "src/x.ts": "x\n" });
    const docs = (r: Review) => r.docs.map((d) => [d.path, d.status]);
    let r = await wt("wt/move");
    expect(r.flags).toEqual([]);
    expect(docs(r)).toEqual([
      ["docs/b.md", "renamed"],
      ["docs/index.md", "modified"],
    ]);
    // Main changes the doc too, and attaches a node the branch's version doesn't have
    commit(dir, {
      "docs/a.md": tree("A", "├── step", "└── retries → [[docs/c]]"),
      "docs/c.md": tree("C", "└── again"),
    });
    r = await wt("wt/move");
    expect(r.flags).toEqual([]);
    expect(docs(r)).toEqual([
      ["docs/b.md", "renamed"],
      ["docs/index.md", "modified"],
    ]);
  });

  test("a renamed doc's references before the change are read from its old folder", async () => {
    // Words under the tree, so git finds the rename
    const flow = (node: string) =>
      t(
        "# Flow",
        "```text",
        "Flow",
        `└── ${node}`,
        "```",
        "",
        "The job sends each batch it picked, one upload per file, and",
        "counts what it sent, so the caller knows how many went out.",
        ""
      );
    dir = repo({
      "src/job.ts": JOB,
      "lib/job.ts": JOB,
      "src/flow.md": flow("send it → job.ts#send"),
    });
    git(dir, "checkout", "-qb", "wt/move");
    commit(dir, {
      "src/flow.md": null,
      "docs/flow.md": flow("send them → ../src/job.ts#send"),
      "src/job.ts": SEND,
    });
    git(dir, "checkout", "-q", "main");
    const r = await wt("wt/move");
    expect(r.docs.map((d) => [d.path, d.from, d.status])).toEqual([
      ["docs/flow.md", "src/flow.md", "renamed"],
    ]);
    // The removed node's job.ts is src/job.ts, beside its doc as it was; from docs/ it would match two files
    expect(r.links.map((l) => [l.file, l.node, l.by])).toEqual([
      ["src/job.ts", "0.0", "symbol"],
      ["src/job.ts", "0.1", "symbol"],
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

  test("a link from another repo of the workspace, one the review leaves out or one it reviews too, to a node or a doc the change renamed, is stale", async () => {
    const index = t(
      "# Docs",
      "```text",
      "Docs",
      "├── uploads → [[lib/docs/job#send it]]",
      "└── more ← see [[lib/docs/job]]",
      "```",
      ""
    );
    dir = repo({ "docs/index.md": index });
    git(dir, "submodule", "add", "-q", base(), "lib");
    git(dir, "commit", "-qm", "add lib");
    const lib = `${dir}/lib`;
    // The top repo has no branch by the name: the review leaves it out
    git(lib, "checkout", "-qb", "wt/rename", "main");
    commit(lib, {
      "docs/job.md": doc(NODES[0]!, "└── 2. send them → src/job.ts#send"),
      "src/job.ts": SEND,
    });
    expect(flags(await wt("wt/rename"), "stale")).toEqual([
      "docs/index.md › uploads: [[lib/docs/job#send it]]: no send it in lib/docs/job.md",
    ]);
    git(lib, "checkout", "-qb", "wt/move", "main");
    commit(lib, { "docs/job.md": null, "docs/jobs.md": doc(...NODES) });
    expect(flags(await wt("wt/move"), "stale")).toEqual([
      "docs/index.md › uploads: [[lib/docs/job#send it]]: no tree doc lib/docs/job",
      "docs/index.md › more: [[lib/docs/job]]: no tree doc lib/docs/job",
    ]);
    // Both repos have the branch: the top repo's part checks its links to the docs the submodule's part changed
    git(lib, "checkout", "-q", "wt/rename");
    branch(dir, "wt/rename", { "notes.txt": "later\n" });
    expect(flags(await wt("wt/rename"), "stale")).toEqual([
      "docs/index.md › uploads: [[lib/docs/job#send it]]: no send it in lib/docs/job.md",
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
});
