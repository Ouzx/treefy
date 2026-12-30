import { writeFileSync } from "node:fs";

import type { Io } from "@treefy/core";
import {
  branch,
  commit,
  git,
  repo,
  scratch,
  signed,
} from "@treefy/core/test/fixture";
import { describe, expect, onTestFinished, test, vi } from "vitest";

import { isoDate } from "../../shared/data";
import { io } from "../../shared/io";
import { deleteLink, links, saveLink } from "../../shared/notes";
import { gh, pr } from "./fixture";
import { lanes } from "./lanes";
import { basesKept, basesOf, gh as ghCli, NoAnswer, prGraph } from "./prs";
import type { Gh } from "./prs";

describe("gh: the GitHub CLI, run in a repo's folder", () => {
  test("one that never answers is ended, so the PRs are read again; a clone and a checkout take as long as they need", async () => {
    // A gh on the PATH that takes 20 s to list, longer than the 0.2 s it's given for the rest, in a program it starts itself, as one
    // waiting on a dead network or a keyring's window
    const bin = scratch();
    writeFileSync(
      `${bin}/gh`,
      '#!/bin/sh\ncase "$2" in list) sleep 20 ;; *) sleep 0.5 ;; esac\necho done\n',
      { mode: 0o755 }
    );
    const path = process.env.PATH;
    process.env.PATH = `${bin}:${path}`;
    onTestFinished(() => void (process.env.PATH = path));
    const start = Date.now();
    const late = await ghCli(["pr", "list"], bin, 200).catch((e: unknown) => e);
    expect(late).toBeInstanceOf(NoAnswer);
    expect(String(late)).toContain("gh pr list didn't answer in 0.2 s");
    expect(Date.now() - start).toBeLessThan(15_000);
    for (const args of [
      ["repo", "clone", "a/b"],
      ["pr", "checkout", "7"],
    ]) {
      expect(await ghCli(args, bin, 200)).toBe("done\n");
    }
  });

  test("the git it runs is told what it's given, beside what the environment says", async () => {
    const bin = scratch();
    writeFileSync(
      `${bin}/gh`,
      "#!/bin/sh\ngit config user.name\ngit config core.hooksPath\n",
      { mode: 0o755 }
    );
    const path = process.env.PATH;
    process.env.PATH = `${bin}:${path}`;
    onTestFinished(() => void (process.env.PATH = path));
    expect(
      await ghCli(["pr", "checkout", "7"], bin, undefined, [
        ["core.hooksPath", "/mine/.githooks"],
      ])
    ).toBe("t\n/mine/.githooks\n");
  });
});

describe("prGraph: the PRs and the branches with none, as the PR atlas draws them", () => {
  test("a branch of signed commits is drawn as any other, whether or not your git config has git log say who signed each", async () => {
    const dir = repo({ "src/job.ts": "job\n" });
    git(dir, "checkout", "-qb", "retry");
    commit(dir, { "src/job.ts": "again\n" }, "Try again");
    signed(dir);
    const g = await prGraph(io, dir, gh([]));
    expect(g.prs.map((p) => [p.id, p.title, p.author])).toEqual([
      ["branch:retry", "Try again", "t"],
    ]);
  });

  test("GitHub's PRs: their states, drafts, a stack where one's base is another's head, and the PRs each names", async () => {
    const dir = repo({ "src/job.ts": "job\n" });
    const g = await prGraph(
      io,
      dir,
      gh([
        pr(1, "auth", "main", {
          state: "MERGED",
          mergedAt: "2026-11-25T12:00:00Z",
        }),
        pr(2, "retry", "main", {
          body: "Builds on #1; see also #9, which is not here.\r\n\r\n## Flags\r\n\r\n- src/a.ts: 1 hunk no node explains → a log line\r\n- src/b.ts: 1 hunk no node explains",
        }),
        pr(3, "retry-ui", "retry", { isDraft: true, title: "Retry UI (#2)" }),
        pr(4, "refunds", "main", {
          state: "CLOSED",
          closedAt: "2026-11-27T09:00:00Z",
          files: [{ path: "src/pay.ts" }],
        }),
      ])
    );
    expect(g.base).toBe("main");
    expect(g.source).toBe("github");
    expect(g.prs.map((p) => [p.id, p.state, p.parent, p.mentions])).toEqual([
      ["pr:1", "merged", undefined, []],
      ["pr:2", "open", undefined, ["pr:1"]],
      ["pr:3", "draft", "pr:2", ["pr:2"]],
      ["pr:4", "closed", undefined, []],
    ]);
    // The answers an open one's body gives its flags, and no more of it
    expect(g.prs.map((p) => p.said)).toEqual([
      undefined,
      "- src/a.ts: 1 hunk no node explains → a log line",
      undefined,
      undefined,
    ]);
    expect(g.prs[0]).toEqual({
      id: "pr:1",
      number: 1,
      title: "PR 1",
      state: "merged",
      base: "main",
      head: "auth",
      author: "sam",
      created: "2026-11-21T10:00:00Z",
      closed: "2026-11-25T12:00:00Z",
      url: "https://example.com/pull/1",
      additions: 3,
      deletions: 1,
      files: ["src/job.ts"],
      mentions: [],
    });
  });

  test("no PR hangs from itself: one into the base is stacked on none, and bases that go round stack until they would close the loop", async () => {
    const dir = repo({ "src/job.ts": "job\n" });
    const g = await prGraph(
      io,
      dir,
      gh([
        pr(1, "dev", "main"),
        pr(2, "main", "dev"),
        pr(3, "x", "y"),
        pr(4, "y", "x"),
      ])
    );
    expect(g.prs.map((p) => [p.id, p.parent])).toEqual([
      ["pr:1", undefined],
      ["pr:2", "pr:1"],
      ["pr:3", "pr:4"],
      ["pr:4", undefined],
    ]);
  });

  test("branches here with no PR, each on the branch it was built on, else the base; a PR whose branch is here can be reviewed", async () => {
    const dir = repo({ "src/job.ts": "job\n" });
    branch(dir, "retry", { "src/job.ts": "retry\n" });
    git(dir, "checkout", "-qb", "retry-ui", "retry");
    commit(dir, { "src/ui.ts": "ui\n" }, "retry ui");
    git(dir, "checkout", "-q", "main");
    branch(dir, "docs-only", { "README.md": "hi\n" });
    commit(dir, { "src/more.ts": "more\n" }, "main moves on");

    const g = await prGraph(io, dir, gh([pr(2, "retry", "main")]));
    expect(
      g.prs.map((p) => [p.id, p.state, p.base, p.parent, p.entry])
    ).toEqual([
      ["pr:2", "open", "main", undefined, "branch:retry"],
      ["branch:docs-only", "local", "main", undefined, "branch:docs-only"],
      ["branch:retry-ui", "local", "retry", "pr:2", "branch:retry-ui"],
    ]);
    const ui = g.prs.find((p) => p.id === "branch:retry-ui")!;
    expect([ui.title, ui.files, ui.additions, ui.deletions]).toEqual([
      "retry ui",
      ["src/ui.ts"],
      1,
      0,
    ]);
  });

  test("a branch named like a folder at the top, or like a tag, is itself in the graph and the lanes: its row, its review, what it's built on; the base too", async () => {
    const dir = repo({ "docs/a.md": "a\n", "main/a.ts": "a\n" });
    commit(dir, { "main/a.ts": "b\n" }, "main moves on");
    branch(dir, "docs", { "docs/a.md": "docs\n" });
    branch(dir, "v2", { "src/v2.ts": "v2\n" });
    git(dir, "checkout", "-qb", "v2-ui", "v2");
    commit(dir, { "src/ui.ts": "ui\n" }, "v2 ui");
    git(dir, "checkout", "-q", "main");
    for (const tag of ["v2", "v2-ui", "main"]) {
      git(dir, "tag", tag, "refs/heads/main~1");
    }
    const sha = git(dir, "rev-parse", "refs/heads/v2").trim();
    const g = await prGraph(
      io,
      dir,
      gh([pr(2, "v2", "main", { headRefOid: sha })])
    );
    expect([g.base, g.on]).toEqual(["main", "main"]);
    expect(
      g.prs.map((p) => [p.id, p.entry, p.base, p.parent, p.files])
    ).toEqual([
      ["pr:2", "branch:v2", "main", undefined, ["src/job.ts"]],
      ["branch:docs", "branch:docs", "main", undefined, ["docs/a.md"]],
      ["branch:v2-ui", "branch:v2-ui", "v2", "pr:2", ["src/ui.ts"]],
    ]);
    expect(g.prs[0]!.commits).toBe(1);
    const l = await lanes(io, dir);
    expect([l.base, l.commits.length]).toEqual(["main", 2]);
    expect(
      l.lanes.map((x) => [x.name, x.ahead, x.behind, x.on]).sort()
    ).toEqual([
      ["docs", 1, 0, undefined],
      ["v2", 1, 0, undefined],
      ["v2-ui", 2, 0, "v2"],
    ]);
  });

  test("where a branch stands against the base is asked of git once for its commit and the base's, and again as either moves", async () => {
    const dir = repo({ "src/job.ts": "job\n" });
    branch(dir, "wt/a", { "src/a.ts": "a\n" });
    const asked: string[] = [];
    const told: Io = {
      ...io,
      git: (args) => (asked.push(args[2]!), io.git(args)),
    };
    const read = async () => {
      asked.length = 0;
      const [a] = (await lanes(told, dir)).lanes;
      const placed = asked.filter((x) => /^(merge-base|rev-list)$/.test(x));
      return [a!.ahead, a!.behind, placed.length > 0];
    };
    expect(await read()).toEqual([1, 0, true]);
    expect(await read()).toEqual([1, 0, false]);
    commit(dir, { "src/b.ts": "b\n" }, "main moves on");
    expect(await read()).toEqual([1, 1, true]);
  });

  test("in a clone made whole, where a branch stands is counted again, though neither it nor the base moved", async () => {
    const up = repo({ a: "0\n" });
    git(up, "checkout", "-qb", "side");
    for (const n of [1, 2, 3, 4]) {
      commit(up, { side: `${n}\n` }, `side ${n}`);
    }
    git(up, "checkout", "-q", "main");
    for (const n of [1, 2]) {
      commit(up, { a: `${n}\n` }, `main ${n}`);
    }
    branch(up, "feat", { feat: "1\n" });
    git(up, "merge", "-q", "--no-ff", "-m", "merge side", "side");
    const dir = `${scratch()}/clone`;
    const all = ["--no-single-branch", "-b", "main"];
    git(up, "clone", "-q", "--depth", "3", ...all, `file://${up}`, dir);
    git(dir, "branch", "-q", "feat", "origin/feat");
    const behind = async () => (await lanes(io, dir)).lanes[0]!.behind;
    const cut = await behind();
    git(dir, "fetch", "-q", "--unshallow", "origin");
    const whole = Number(git(dir, "rev-list", "--count", "feat..main"));
    expect([cut < whole, await behind()]).toEqual([true, whole]);
  });

  test("a branch with no PR names its files as they are now: a renamed one by its new path, one with an accent unquoted", async () => {
    const lines = "1\n2\n3\n4\n5\n";
    const dir = repo({ "src/a/job.ts": lines, "src/é.ts": "1\n" });
    branch(dir, "wt/move", {
      "src/a/job.ts": null,
      "src/b/job.ts": lines.replace("3", "three"),
      "src/é.ts": "2\n",
    });
    const g = await prGraph(io, dir, gh([]));
    expect(g.prs[0]).toMatchObject({
      id: "branch:wt/move",
      files: ["src/b/job.ts", "src/é.ts"],
      additions: 2,
      deletions: 2,
    });
  });

  test("a branch that moved past its merged or closed PR shows its new work as a branch with no PR yet, beside that PR", async () => {
    const dir = repo({ "src/job.ts": "job\n" });
    branch(dir, "dev", { "src/job.ts": "first\n" });
    const merged = git(dir, "rev-parse", "dev").trim();
    git(dir, "checkout", "-q", "dev");
    commit(dir, { "src/job.ts": "after\n" }, "new work");
    git(dir, "checkout", "-q", "main");
    const g = await prGraph(
      io,
      dir,
      gh([pr(3, "dev", "main", { state: "MERGED", headRefOid: merged })])
    );
    expect(g.prs.map((p) => [p.id, p.state])).toEqual([
      ["pr:3", "merged"],
      ["branch:dev", "local"],
    ]);
  });

  test("with no gh, or a repo GitHub doesn't know, the branches alone", async () => {
    const dir = repo({ "src/job.ts": "job\n" });
    branch(dir, "retry", { "src/job.ts": "retry\n" });
    const g = await prGraph(io, dir, async () => {
      throw new Error("gh: no GitHub remote here");
    });
    expect([g.source, g.prs.map((p) => p.id)]).toEqual([
      "local",
      ["branch:retry"],
    ]);
  });

  test("checks, reviews and merging, as GitHub rolls them up: a failing check names its run, a web page's only; what a field doesn't say is left out", async () => {
    const dir = repo({ "src/job.ts": "job\n" });
    const asked: string[][] = [];
    const run = (c: object) => ({
      __typename: "CheckRun",
      status: "COMPLETED",
      conclusion: "SUCCESS",
      detailsUrl: "",
      ...c,
    });
    const status = (c: object) => ({
      __typename: "StatusContext",
      state: "SUCCESS",
      targetUrl: "",
      ...c,
    });
    const g = await prGraph(io, dir, async (args) => {
      asked.push(args);
      return JSON.stringify([
        pr(5, "red", "main", {
          statusCheckRollup: [
            run({ name: "build" }),
            run({
              name: "lint",
              conclusion: "FAILURE",
              detailsUrl: "https://ci.example.com/run/2",
            }),
            status({
              context: "deploy",
              state: "ERROR",
              targetUrl: "javascript:alert(1)",
            }),
            run({ name: "docs", conclusion: "SKIPPED" }),
          ],
          reviewDecision: "CHANGES_REQUESTED",
          mergeable: "CONFLICTING",
          mergeStateStatus: "DIRTY",
          updatedAt: "2026-11-27T08:00:00Z",
          headRefOid: "a".repeat(40),
        }),
        pr(6, "slow", "main", {
          statusCheckRollup: [
            run({ name: "build", status: "IN_PROGRESS", conclusion: "" }),
            status({ context: "deploy", state: "PENDING" }),
            run({ name: "unit" }),
          ],
          reviewDecision: "APPROVED",
          mergeable: "MERGEABLE",
          mergeStateStatus: "BEHIND",
        }),
        pr(7, "green", "main", {
          statusCheckRollup: [
            run({ name: "build" }),
            run({ name: "flaky", conclusion: "NEUTRAL" }),
          ],
          reviewDecision: "REVIEW_REQUIRED",
          mergeable: "MERGEABLE",
          mergeStateStatus: "BLOCKED",
        }),
        pr(8, "quiet", "main", {
          statusCheckRollup: [],
          reviewDecision: "",
          mergeable: "UNKNOWN",
          mergeStateStatus: "UNKNOWN",
          headRefOid: "--output=x",
        }),
        pr(9, "ready", "main", {
          statusCheckRollup: null,
          mergeable: "MERGEABLE",
          mergeStateStatus: "CLEAN",
        }),
      ]);
    });
    expect(asked[0]!.join(" ")).toContain(
      "statusCheckRollup,reviewDecision,mergeable,mergeStateStatus"
    );
    expect(g.prs.map((p) => [p.id, p.checks, p.review, p.merge])).toEqual([
      [
        "pr:5",
        {
          state: "fail",
          pass: 2,
          fail: 2,
          pending: 0,
          failing: [
            { name: "lint", url: "https://ci.example.com/run/2" },
            { name: "deploy" },
          ],
        },
        "changes",
        "conflicts",
      ],
      [
        "pr:6",
        { state: "pending", pass: 1, fail: 0, pending: 2, failing: [] },
        "approved",
        "behind",
      ],
      [
        "pr:7",
        { state: "pass", pass: 2, fail: 0, pending: 0, failing: [] },
        "required",
        "blocked",
      ],
      ["pr:8", undefined, undefined, undefined],
      ["pr:9", undefined, undefined, "ready"],
    ]);
    // A head that's no commit id is left out: git commands take it
    expect([g.prs[0]!.updated, g.prs[0]!.sha, g.prs[3]!.sha]).toEqual([
      "2026-11-27T08:00:00Z",
      "a".repeat(40),
      undefined,
    ]);
  });

  test("conflicts before any PR, by git's merge-tree: each live branch here with the base, and with each other, with the files", async () => {
    const dir = repo({
      "src/pay.ts": "pay\n",
      "src/job.ts": "job\n",
      "src/mail.ts": "mail\n",
    });
    branch(dir, "wt/refunds", { "src/pay.ts": "refunds\n" });
    branch(dir, "wt/receipts", {
      "src/pay.ts": "receipts\n",
      "src/mail.ts": "receipts\n",
    });
    branch(dir, "wt/jobs", { "src/job.ts": "jobs\n" });
    branch(dir, "wt/mail", { "src/mail.ts": "mail, once\n" });
    branch(dir, "old", { "src/pay.ts": "old\n" });
    commit(dir, { "src/job.ts": "main moves on\n" }, "main moves on");
    const before = git(dir, "for-each-ref");
    const g = await prGraph(
      io,
      dir,
      gh([
        pr(3, "wt/refunds", "main"),
        pr(4, "old", "main", { state: "MERGED" }),
      ])
    );
    expect(g.prs.map((p) => [p.id, p.conflicts])).toEqual([
      ["pr:3", [{ with: "wt/receipts", files: ["src/pay.ts"] }]],
      ["pr:4", undefined],
      ["branch:wt/jobs", [{ with: "main", files: ["src/job.ts"] }]],
      ["branch:wt/mail", [{ with: "wt/receipts", files: ["src/mail.ts"] }]],
      [
        "branch:wt/receipts",
        [
          { with: "wt/refunds", files: ["src/pay.ts"] },
          { with: "wt/mail", files: ["src/mail.ts"] },
        ],
      ],
    ]);
    // Nothing checked out, no ref moved
    expect([
      git(dir, "for-each-ref"),
      git(dir, "status", "--porcelain"),
    ]).toEqual([before, ""]);
  });

  test("only the ten newest live branches here are paired, so the cost stays bounded; each still meets the base", async () => {
    const dir = repo({ "src/pay.ts": "pay\n" });
    const at = process.env.GIT_COMMITTER_DATE;
    try {
      // wt/b0 is the oldest; it and wt/b1 change one line differently
      for (let i = 0; i < 11; i++) {
        process.env.GIT_COMMITTER_DATE = `2026-11-${10 + i}T10:00:00Z`;
        branch(
          dir,
          `wt/b${i}`,
          i < 2
            ? { "src/pay.ts": `pay ${i}\n` }
            : { [`src/b${i}.ts`]: `${i}\n` }
        );
      }
    } finally {
      if (at === undefined) {
        delete process.env.GIT_COMMITTER_DATE;
      } else {
        process.env.GIT_COMMITTER_DATE = at;
      }
    }
    const g = await prGraph(io, dir, gh([]));
    const of = (id: string) => g.prs.find((p) => p.id === id)!.conflicts;
    expect([of("branch:wt/b0"), of("branch:wt/b1")]).toEqual([
      undefined,
      undefined,
    ]);
  });

  test("the repo's merge method, as GitHub's own button picks it: yours when the repo allows it, else the first it allows; and a PR's auto-merge", async () => {
    const dir = repo({ "src/job.ts": "job\n" });
    const method = async (view: object | Error) =>
      (
        await prGraph(io, dir, async (args) => {
          if (args[0] !== "repo") {
            return JSON.stringify([
              pr(1, "a", "main", {
                autoMergeRequest: { mergeMethod: "REBASE" },
              }),
              pr(2, "b", "main", { autoMergeRequest: null }),
            ]);
          }
          if (view instanceof Error) {
            throw view;
          }
          expect(args).toEqual([
            "repo",
            "view",
            "--json",
            "viewerDefaultMergeMethod,mergeCommitAllowed,squashMergeAllowed,rebaseMergeAllowed",
          ]);
          return JSON.stringify(view);
        })
      ).method;
    const all = {
      mergeCommitAllowed: true,
      squashMergeAllowed: true,
      rebaseMergeAllowed: true,
    };
    expect(await method({ ...all, viewerDefaultMergeMethod: "SQUASH" })).toBe(
      "squash"
    );
    expect(
      await method({
        ...all,
        mergeCommitAllowed: false,
        viewerDefaultMergeMethod: "MERGE",
      })
    ).toBe("squash");
    expect(
      await method({
        ...all,
        mergeCommitAllowed: false,
        squashMergeAllowed: false,
        viewerDefaultMergeMethod: "MERGE",
      })
    ).toBe("rebase");
    expect(await method(new Error("gh: HTTP 403"))).toBeUndefined();
    const g = await prGraph(
      io,
      dir,
      gh([
        pr(1, "a", "main", { autoMergeRequest: { mergeMethod: "SQUASH" } }),
        pr(2, "b", "main", { autoMergeRequest: null }),
      ])
    );
    expect(g.prs.map((p) => p.auto)).toEqual(["squash", undefined]);
    // No gh, no method
    expect(
      (
        await prGraph(io, dir, async () => {
          throw new Error("no gh");
        })
      ).method
    ).toBeUndefined();
  });

  test("each branch here names its tip and its newest commit's date, so the app can tell what's new", async () => {
    const dir = repo({ "src/job.ts": "job\n" });
    branch(dir, "retry", { "src/job.ts": "retry\n" });
    branch(dir, "solo", { "src/solo.ts": "solo\n" });
    const g = await prGraph(
      io,
      dir,
      gh([pr(2, "retry", "main", { updatedAt: "2026-11-27T08:00:00Z" })])
    );
    const tip = (b: string) => git(dir, "rev-parse", b).trim();
    const date = (b: string) =>
      isoDate(git(dir, "log", "-1", "--format=%cI", b).trim());
    expect(g.prs.map((p) => [p.id, p.tip, p.updated])).toEqual([
      ["pr:2", tip("retry"), "2026-11-27T08:00:00Z"],
      ["branch:solo", tip("solo"), date("solo")],
    ]);
  });

  test("a fork's PR is no branch here of the same name, its main or patch-1 not yours, nor what a PR into that name is stacked on; one checked out here at its head is", async () => {
    const dir = repo({ "src/job.ts": "job\n" });
    branch(dir, "patch-1", { "src/job.ts": "mine\n" });
    branch(dir, "fix", { "src/job.ts": "fix\n" });
    // As gh pr checkout names a fork's main
    branch(dir, "alice/main", { "src/job.ts": "alice\n" });
    const tip = (b: string) => git(dir, "rev-parse", b).trim();
    const fork = { isCrossRepository: true };
    const g = await prGraph(
      io,
      dir,
      gh([
        pr(1, "main", "main", fork),
        pr(2, "patch-1", "main", fork),
        pr(3, "fix", "main", { ...fork, headRefOid: tip("fix") }),
        // A fork's dev, beside this repo's dev, which a PR here merges into
        pr(4, "dev", "main", fork),
        pr(5, "feature", "dev"),
        pr(6, "main", "main", { ...fork, headRefOid: tip("alice/main") }),
      ])
    );
    expect(g.prs.map((p) => [p.id, p.entry, p.tip, p.parent])).toEqual([
      ["pr:1", undefined, undefined, undefined],
      ["pr:2", undefined, undefined, undefined],
      ["pr:3", "branch:fix", tip("fix"), undefined],
      ["pr:4", undefined, undefined, undefined],
      ["pr:5", undefined, undefined, undefined],
      ["pr:6", "branch:alice/main", tip("alice/main"), undefined],
      ["branch:patch-1", "branch:patch-1", tip("patch-1"), undefined],
    ]);
  });

  test("with main here behind origin's, a branch is held against origin's: its own files and commits, and its conflicts there", async () => {
    const dir = repo({ "src/job.ts": "job\n", "src/mail.ts": "mail\n" });
    const behind = git(dir, "rev-parse", "HEAD").trim();
    commit(dir, { "src/job.ts": "job, theirs\n" }, "main goes on");
    commit(dir, { "src/two.ts": "two\n" }, "and on");
    git(dir, "update-ref", "refs/remotes/origin/main", "HEAD");
    branch(dir, "wt/new", { "src/new.ts": "new\n" });
    git(dir, "checkout", "-qb", "wt/old", behind);
    commit(dir, { "src/job.ts": "job, mine\n" }, "old");
    git(dir, "checkout", "-q", "main");
    git(dir, "reset", "-q", "--hard", behind);
    const g = await prGraph(io, dir, gh([]));
    const by = Object.fromEntries(g.prs.map((p) => [p.head, p]));
    expect(by["wt/new"]!.files).toEqual(["src/new.ts"]);
    expect(by["wt/old"]!.conflicts).toContainEqual({
      with: "main",
      files: ["src/job.ts"],
    });
    const all = (await lanes(io, dir)).lanes;
    expect(
      Object.fromEntries(all.map((l) => [l.name, [l.ahead, l.behind]]))
    ).toEqual({ "wt/new": [1, 0], "wt/old": [1, 2] });
    // One with a commit of its own is the base as it is
    commit(dir, { "src/own.ts": "own\n" }, "own");
    expect((await lanes(io, dir)).commits[0]!.subject).toBe("own");
  });

  test("every open PR, however many newer ones closed since: the open ones listed apart from the hundred newest, each PR once", async () => {
    const dir = repo({ "src/job.ts": "job\n" });
    const asked: string[][] = [];
    const g = await prGraph(io, dir, async (args) => {
      if (args[0] !== "pr") {
        return "{}";
      }
      asked.push(args.slice(0, 6));
      return JSON.stringify(
        args.includes("open")
          ? [pr(1, "old", "main"), pr(150, "new", "main")]
          : [
              pr(150, "new", "main"),
              pr(151, "done", "main", { state: "MERGED" }),
            ]
      );
    });
    expect(g.prs.map((p) => p.id)).toEqual(["pr:1", "pr:150", "pr:151"]);
    expect(asked).toContainEqual([
      "pr",
      "list",
      "--state",
      "open",
      "--limit",
      "1000",
    ]);
  });
});

describe("basesOf: the branch each repo's open PR from a branch merges into", () => {
  test("the top's and each submodule's, by its path; none from a fork, nor in a repo the branch isn't in; gh asked once a minute a repo", async () => {
    const dir = repo({ "README.md": "ws\n" });
    git(dir, "submodule", "add", "-q", repo({ "l.ts": "l\n" }), "lib");
    git(dir, "submodule", "add", "-q", repo({ "o.ts": "o\n" }), "other");
    commit(dir, {}, "add lib and other");
    git(dir, "branch", "wt/x");
    git(`${dir}/lib`, "branch", "wt/x");
    const asked: { args: string[]; cwd: string }[] = [];
    const run: Gh = async (args, cwd) => {
      asked.push({ args, cwd });
      return JSON.stringify(
        cwd === dir
          ? [
              pr(1, "wt/x", "main", { isCrossRepository: true }),
              pr(2, "wt/x", "dev"),
            ]
          : [pr(3, "wt/y", "main"), pr(4, "wt/x", "release")]
      );
    };
    expect(await basesOf(io, dir, "wt/x", run)).toEqual({
      "": "dev",
      lib: "release",
    });
    expect(asked.map((a) => a.cwd).sort()).toEqual([dir, `${dir}/lib`]);
    // The repos that have it known: git is asked nothing more
    const deaf: Io = { ...io, git: () => Promise.reject(new Error("asked")) };
    expect(await basesOf(deaf, dir, "wt/x", run, 3000, ["lib"])).toEqual({
      lib: "release",
    });
    expect(asked[0]!.args.slice(0, 4)).toEqual([
      "pr",
      "list",
      "--state",
      "open",
    ]);
    expect(await basesOf(io, dir, "wt/x", run)).toEqual({
      "": "dev",
      lib: "release",
    });
    expect(asked).toHaveLength(2);
  });

  test("a fork's PR checked out here at its head merges into its own base; the same name at another commit is none of it", async () => {
    const dir = repo({ "README.md": "fork\n" });
    git(dir, "branch", "alice/main");
    const run = (headRefOid: string): Gh => {
      const theirs = { headRefOid, isCrossRepository: true };
      return async () => JSON.stringify([pr(4, "main", "release", theirs)]);
    };
    const at = git(dir, "rev-parse", "HEAD").trim();
    expect(await basesOf(io, dir, "alice/main", run(at))).toEqual({
      "": "release",
    });
    const other = repo({ "README.md": "another\n" });
    git(other, "branch", "alice/main");
    expect(await basesOf(io, other, "alice/main", run(at))).toEqual({});
  });

  test("what a server before this one read holds while GitHub doesn't answer, and gives way once it does", async () => {
    const dir = repo({ "README.md": "kept\n" });
    git(dir, "branch", "wt/top");
    const was = await prGraph(io, dir, gh([pr(2, "wt/top", "wt/base")]));
    const next = repo({ "README.md": "kept\n" });
    git(next, "branch", "wt/top");
    await basesKept(next, async () => was);
    const never: Gh = () => new Promise(() => {});
    expect(await basesOf(io, next, "wt/top", never, 20)).toEqual({
      "": "wt/base",
    });
    // One read since is never replaced by it
    await basesKept(next, async () => ({ ...was, prs: [] }));
    expect(await basesOf(io, next, "wt/top", never, 20)).toEqual({
      "": "wt/base",
    });
  });

  test("the PRs just read say it, with no ask of its own: one moved to another base since is told at once", async () => {
    const dir = repo({ "README.md": "moved\n" });
    git(dir, "branch", "wt/m");
    let [into, asks] = ["wt/parent", 0];
    const run: Gh = async (args) => {
      asks += args[0] === "pr" ? 1 : 0;
      return JSON.stringify([pr(7, "wt/m", into), pr(3, "wt/m", "old")]);
    };
    expect(await basesOf(io, dir, "wt/m", run)).toEqual({ "": "wt/parent" });
    into = "main";
    asks = 0;
    await prGraph(io, dir, run);
    expect(await basesOf(io, dir, "wt/m", run)).toEqual({ "": "main" });
    // The graph's own two lists
    expect(asks).toBe(2);
  });

  test("a branch only origin has asks its repo too, as its review reads origin's copy (ADR-121)", async () => {
    const dir = repo({ "README.md": "ws\n" });
    git(dir, "update-ref", "refs/remotes/origin/wt/o", "HEAD");
    const run: Gh = async () => JSON.stringify([pr(6, "wt/o", "dev")]);
    expect(await basesOf(io, dir, "wt/o", run)).toEqual({ "": "dev" });
  });

  test("a gh that doesn't answer holds a review no longer than a short wait: none then, its answer kept for the next ask", async () => {
    const dir = repo({ "README.md": "slow\n" });
    git(dir, "branch", "wt/s");
    let answer: (out: string) => void = () => undefined;
    const run: Gh = () => new Promise((ok) => (answer = ok));
    // It says so before gh does, which here is never until it's told to
    expect(await basesOf(io, dir, "wt/s", run, 50)).toEqual({});
    answer(JSON.stringify([pr(5, "wt/s", "dev")]));
    await new Promise((ok) => setTimeout(ok, 10));
    expect(await basesOf(io, dir, "wt/s", run, 50)).toEqual({ "": "dev" });
  });

  test("a gh that fails or doesn't answer after it had keeps the bases read then, so a stacked branch's review never takes in its parent's changes", async () => {
    const dir = repo({ "README.md": "stack\n" });
    git(dir, "branch", "wt/top");
    const list = JSON.stringify([pr(2, "wt/top", "wt/base")]);
    const now = Date.now();
    const clock = vi.spyOn(Date, "now");
    try {
      const answers: [Gh, object][] = [
        [async () => list, { "": "wt/base" }],
        [() => Promise.reject(new Error("HTTP 502")), { "": "wt/base" }],
        [() => new Promise(() => {}), { "": "wt/base" }],
        [async () => "[]", {}],
      ];
      for (const [i, [run, bases]] of answers.entries()) {
        clock.mockReturnValue(now + i * 61_000);
        expect(await basesOf(io, dir, "wt/top", run, 50)).toEqual(bases);
      }
    } finally {
      clock.mockRestore();
    }
  });
});
describe("links: the connections you draw between PRs", () => {
  test("kept in the store, one per pair, removed by its pair", () => {
    const store = `${scratch()}/treefy`;
    expect(links(store)).toEqual([]);
    saveLink(store, { from: "pr:2", to: "pr:4", note: "same refund rules" });
    saveLink(store, { from: "pr:2", to: "pr:4", note: "kept once" });
    saveLink(store, { from: "pr:3", to: "branch:x" });
    expect(links(store)).toEqual([
      { from: "pr:2", to: "pr:4", note: "kept once" },
      { from: "pr:3", to: "branch:x" },
    ]);
    expect(deleteLink(store, "pr:2", "pr:4")).toBe(true);
    expect(deleteLink(store, "pr:2", "pr:4")).toBe(false);
    expect(links(store)).toEqual([{ from: "pr:3", to: "branch:x" }]);
  });
});
