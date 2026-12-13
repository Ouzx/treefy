import { existsSync, readFileSync, statSync, utimesSync } from "node:fs";
import { basename } from "node:path";

import {
  branch,
  commit,
  git,
  repo,
  scratch,
  write,
} from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import { io } from "../../shared/io";
import { deleteLink, links, saveLink } from "../../shared/notes";
import {
  act,
  basesOf,
  cleanup,
  cleanupPlan,
  prGraph,
  restack,
  restackPlan,
} from "./prs";
import type { Gh } from "./prs";

// A restack makes commits: as a test author, unsigned and with no hooks, whatever this machine's own git config says
Object.assign(process.env, {
  GIT_CONFIG_COUNT: "4",
  GIT_CONFIG_KEY_0: "user.name",
  GIT_CONFIG_VALUE_0: "t",
  GIT_CONFIG_KEY_1: "user.email",
  GIT_CONFIG_VALUE_1: "t@t",
  GIT_CONFIG_KEY_2: "commit.gpgsign",
  GIT_CONFIG_VALUE_2: "false",
  GIT_CONFIG_KEY_3: "core.hooksPath",
  GIT_CONFIG_VALUE_3: "/dev/null",
});

/** What `gh pr list --json …` prints, for the PRs given. */
const gh =
  (prs: object[]): Gh =>
  async () =>
    JSON.stringify(prs);
const pr = (number: number, head: string, base: string, more: object = {}) => ({
  number,
  title: `PR ${number}`,
  state: "OPEN",
  isDraft: false,
  baseRefName: base,
  headRefName: head,
  author: { login: "sam" },
  createdAt: `2026-11-2${number}T10:00:00Z`,
  mergedAt: null,
  closedAt: null,
  url: `https://example.com/pull/${number}`,
  additions: 3,
  deletions: 1,
  files: [{ path: "src/job.ts" }],
  body: "",
  ...more,
});

describe("prGraph: the PRs and the branches with none, as the PR atlas draws them", () => {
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
          body: "Builds on #1; see also #9, which is not here.",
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
    const date = (b: string) => git(dir, "log", "-1", "--format=%cI", b).trim();
    expect(g.prs.map((p) => [p.id, p.tip, p.updated])).toEqual([
      ["pr:2", tip("retry"), "2026-11-27T08:00:00Z"],
      ["branch:solo", tip("solo"), date("solo")],
    ]);
  });

  test("a fork's PR is no branch here of the same name, its main or patch-1 not yours, nor what a PR into that name is stacked on; one checked out here at its head is", async () => {
    const dir = repo({ "src/job.ts": "job\n" });
    branch(dir, "patch-1", { "src/job.ts": "mine\n" });
    branch(dir, "fix", { "src/job.ts": "fix\n" });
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
      ])
    );
    expect(g.prs.map((p) => [p.id, p.entry, p.tip, p.parent])).toEqual([
      ["pr:1", undefined, undefined, undefined],
      ["pr:2", undefined, undefined, undefined],
      ["pr:3", "branch:fix", tip("fix"), undefined],
      ["pr:4", undefined, undefined, undefined],
      ["pr:5", undefined, undefined, undefined],
      ["branch:patch-1", "branch:patch-1", tip("patch-1"), undefined],
    ]);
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

  test("a gh that doesn't answer holds a review no longer than a short wait: none then, its answer kept for the next ask", async () => {
    const dir = repo({ "README.md": "slow\n" });
    git(dir, "branch", "wt/s");
    let answer: (out: string) => void = () => undefined;
    const run: Gh = () => new Promise((ok) => (answer = ok));
    const t = Date.now();
    expect(await basesOf(io, dir, "wt/s", run, 50)).toEqual({});
    expect(Date.now() - t).toBeLessThan(2000);
    answer(JSON.stringify([pr(5, "wt/s", "dev")]));
    await new Promise((ok) => setTimeout(ok, 10));
    expect(await basesOf(io, dir, "wt/s", run, 50)).toEqual({ "": "dev" });
  });
});

/** main ← a ← b ← c, a commit each on a file of its own; then a moves on, so b and c need a restack. */
const stack = () => {
  const dir = repo({ "src/a.ts": "a\n", "src/b.ts": "b\n", "src/c.ts": "c\n" });
  git(dir, "checkout", "-qb", "a");
  commit(dir, { "src/a.ts": "a1\n" }, "a1");
  git(dir, "checkout", "-qb", "b");
  commit(dir, { "src/b.ts": "b1\n" }, "b1");
  git(dir, "checkout", "-qb", "c");
  commit(dir, { "src/c.ts": "c1\n" }, "c1");
  git(dir, "checkout", "-q", "a");
  commit(dir, { "src/a.ts": "a2\n" }, "a2");
  git(dir, "checkout", "-q", "main");
  return dir;
};
/** Whether a branch holds every commit of another; and a branch's commits over main, newest first. */
const holds = (dir: string, b: string, other: string) =>
  git(dir, "rev-list", "--count", `${b}..${other}`).trim() === "0";
const subjects = (dir: string, b: string) =>
  git(dir, "log", "--format=%s", `main..${b}`).trim().split("\n");

describe("restack: a stack whose parent moved on, rebased onto its new tip with git rebase --update-refs; nothing pushed", () => {
  test("a branch stacked on one that moved on is still on it, by its reflog, and is marked for a restack; each worktree named", async () => {
    const dir = stack();
    const wt = `${scratch()}/wt-c`;
    git(dir, "worktree", "add", "-q", wt, "c");
    const g = await prGraph(io, dir, gh([]));
    expect(
      g.prs.map((p) => [p.id, p.base, p.parent, p.restack, p.worktree, p.files])
    ).toEqual([
      ["branch:a", "main", undefined, undefined, undefined, ["src/a.ts"]],
      ["branch:b", "a", "branch:a", true, undefined, ["src/b.ts"]],
      ["branch:c", "b", "branch:b", undefined, wt, ["src/c.ts"]],
    ]);
  });

  test("one worktree on the stack's top, as an agent works: one rebase there moves the branches under it too", async () => {
    const dir = stack();
    const wt = `${scratch()}/wt-c`;
    git(dir, "worktree", "add", "-q", wt, "c");
    const plan = await restackPlan(
      io,
      dir,
      await prGraph(io, dir, gh([])),
      "b"
    );
    expect(plan).toEqual({
      onto: "a",
      steps: [
        {
          branch: "c",
          on: "a",
          from: git(dir, "rev-parse", "b~1").trim(),
          worktree: wt,
          moves: ["b"],
        },
      ],
      dirty: [],
    });
    const a = git(dir, "rev-parse", "a").trim();
    expect(await restack(io, dir, plan)).toEqual({ done: ["c", "b"] });
    // Each keeps only its own commits, now on a's new tip; a stays; the worktree is on c's new tip, clean
    expect([
      holds(dir, "b", "a"),
      holds(dir, "c", "b"),
      git(dir, "rev-parse", "a").trim(),
      subjects(dir, "c"),
    ]).toEqual([true, true, a, ["c1", "b1", "a2", "a1"]]);
    expect([
      git(wt, "rev-parse", "HEAD"),
      git(wt, "status", "--porcelain"),
    ]).toEqual([git(dir, "rev-parse", "c"), ""]);
    expect((await prGraph(io, dir, gh([]))).prs.some((p) => p.restack)).toBe(
      false
    );
  });

  test("each branch in a worktree of its own, as agents stack on each other: a rebase in each, from the bottom up", async () => {
    const dir = stack();
    const [wb, wc] = [`${scratch()}/wt-b`, `${scratch()}/wt-c`];
    git(dir, "worktree", "add", "-q", wb, "b");
    git(dir, "worktree", "add", "-q", wc, "c");
    const plan = await restackPlan(
      io,
      dir,
      await prGraph(io, dir, gh([])),
      "b"
    );
    expect(plan.steps).toEqual([
      {
        branch: "b",
        on: "a",
        from: git(dir, "rev-parse", "b~1").trim(),
        worktree: wb,
        moves: [],
      },
      {
        branch: "c",
        on: "b",
        from: git(dir, "rev-parse", "b").trim(),
        worktree: wc,
        moves: [],
      },
    ]);
    expect(await restack(io, dir, plan)).toEqual({ done: ["b", "c"] });
    expect([
      holds(dir, "b", "a"),
      holds(dir, "c", "b"),
      subjects(dir, "c"),
      git(wb, "status", "--porcelain"),
      git(wc, "status", "--porcelain"),
    ]).toEqual([true, true, ["c1", "b1", "a2", "a1"], "", ""]);
  });

  test("a stack checked out nowhere rebases in a worktree of its own, removed after; a branch pointing into what moves is named, since it moves too", async () => {
    const dir = stack();
    git(dir, "branch", "b-copy", "b");
    const plan = await restackPlan(
      io,
      dir,
      await prGraph(io, dir, gh([])),
      "b"
    );
    expect(plan.steps).toEqual([
      {
        branch: "c",
        on: "a",
        from: git(dir, "rev-parse", "b~1").trim(),
        moves: ["b", "b-copy"],
      },
    ]);
    const worktrees = git(dir, "worktree", "list");
    expect(await restack(io, dir, plan)).toEqual({
      done: ["c", "b", "b-copy"],
    });
    expect([
      holds(dir, "c", "a"),
      holds(dir, "b-copy", "a"),
      git(dir, "worktree", "list"),
    ]).toEqual([true, true, worktrees]);
  });

  test("a parent rewritten, not only moved on: just the branch's own commits are replayed, from where it left the parent", async () => {
    const dir = repo({ "src/a.ts": "a\n", "src/b.ts": "b\n" });
    git(dir, "checkout", "-qb", "a");
    commit(dir, { "src/a.ts": "a1\n" }, "a1");
    git(dir, "checkout", "-qb", "b");
    commit(dir, { "src/b.ts": "b1\n" }, "b1");
    git(dir, "checkout", "-q", "a");
    write(dir, { "src/a.ts": "a1, amended\n" });
    git(dir, "commit", "-qam", "a1, amended", "--amend");
    git(dir, "checkout", "-q", "main");
    const g = await prGraph(io, dir, gh([]));
    expect(g.prs.find((p) => p.id === "branch:b")).toMatchObject({
      parent: "branch:a",
      restack: true,
      files: ["src/b.ts"],
    });
    expect(await restack(io, dir, await restackPlan(io, dir, g, "b"))).toEqual({
      done: ["b"],
    });
    expect(subjects(dir, "b")).toEqual(["b1", "a1, amended"]);
  });

  test("a branch split the usual way, made at the top and reset below it, is the bottom whatever the names; the top restacks onto it with all its commits", async () => {
    for (const bottom of ["base-fix", "part1"]) {
      const dir = repo({ "src/a.ts": "a\n" });
      git(dir, "checkout", "-qb", "feat");
      for (const n of [1, 2, 3, 4]) {
        commit(dir, { [`src/c${n}.ts`]: `c${n}\n` }, `c${n}`);
      }
      git(dir, "checkout", "-qb", bottom);
      git(dir, "reset", "-q", "--hard", "HEAD~2");
      commit(dir, { "src/fix.ts": "fix\n" }, "fix");
      git(dir, "checkout", "-q", "main");
      const g = await prGraph(io, dir, gh([]));
      expect(
        Object.fromEntries(g.prs.map((p) => [p.head, [p.parent, p.restack]]))
      ).toEqual({
        [bottom]: [undefined, undefined],
        feat: [`branch:${bottom}`, true],
      });
      expect(
        await restack(io, dir, await restackPlan(io, dir, g, "feat"))
      ).toEqual({ done: ["feat"] });
      expect(subjects(dir, "feat")).toEqual(["c4", "c3", "fix", "c2", "c1"]);
    }
  });

  test("a commit undone by a reset back to where its branch was made, then made again, leaves the branch on its parent", async () => {
    const dir = repo({ "src/a.ts": "a\n", "src/b.ts": "b\n" });
    git(dir, "checkout", "-qb", "feat");
    commit(dir, { "src/a.ts": "a1\n" }, "a1");
    git(dir, "checkout", "-qb", "feat-ui");
    commit(dir, { "src/b.ts": "b1\n" }, "b1");
    git(dir, "reset", "-q", "--soft", "HEAD~1");
    git(dir, "commit", "-qm", "b1, again");
    git(dir, "checkout", "-q", "feat");
    commit(dir, { "src/a.ts": "a2\n" }, "a2");
    git(dir, "checkout", "-q", "main");
    const g = await prGraph(io, dir, gh([]));
    expect(
      Object.fromEntries(g.prs.map((p) => [p.head, [p.parent, p.restack]]))
    ).toEqual({
      feat: [undefined, undefined],
      "feat-ui": ["branch:feat", true],
    });
  });

  // Each way git moves a branch back: a reset on it, or from another branch git branch -f, switch -C, or update-ref
  const BACK: [string, (dir: string) => void][] = [
    [
      "a reset",
      (dir) => (
        git(dir, "checkout", "-q", "a"),
        git(dir, "reset", "-q", "--hard", "HEAD~1")
      ),
    ],
    [
      "git branch -f",
      (dir) => (
        git(dir, "branch", "-f", "a", "a~1"),
        git(dir, "checkout", "-q", "a")
      ),
    ],
    ["git switch -C", (dir) => git(dir, "switch", "-q", "-C", "a", "a~1")],
    [
      "git update-ref",
      (dir) => (
        git(dir, "update-ref", "refs/heads/a", "a~1"),
        git(dir, "checkout", "-q", "a")
      ),
    ],
  ];

  test.each(BACK)(
    "a commit moved off its branch to a new one, by git branch then %s, stays on the new one through a restack",
    async (_, back) => {
      const dir = repo({ "src/a.ts": "a\n", "src/b.ts": "b\n" });
      git(dir, "checkout", "-qb", "a");
      commit(dir, { "src/a.ts": "a1\n" }, "a1");
      commit(dir, { "src/b.ts": "b1\n" }, "b1, made on a by mistake");
      git(dir, "checkout", "-qb", "b");
      back(dir);
      commit(dir, { "src/a.ts": "a2\n" }, "a2");
      git(dir, "checkout", "-q", "b");
      commit(dir, { "src/c.ts": "c\n" }, "b2");
      git(dir, "checkout", "-q", "main");
      const g = await prGraph(io, dir, gh([]));
      expect(g.prs.find((p) => p.head === "b")).toMatchObject({
        parent: "branch:a",
        restack: true,
      });
      expect(
        await restack(io, dir, await restackPlan(io, dir, g, "b"))
      ).toEqual({ done: ["b"] });
      expect(subjects(dir, "b")).toEqual([
        "b2",
        "b1, made on a by mistake",
        "a2",
        "a1",
      ]);
    }
  );

  test("a worktree with uncommitted changes refuses it, and nothing moves", async () => {
    const dir = stack();
    const wt = `${scratch()}/wt-c`;
    git(dir, "worktree", "add", "-q", wt, "c");
    write(wt, { "src/c.ts": "half done\n" });
    const plan = await restackPlan(
      io,
      dir,
      await prGraph(io, dir, gh([])),
      "b"
    );
    expect(plan.dirty).toEqual([wt]);
    const refs = git(dir, "for-each-ref");
    await expect(restack(io, dir, plan)).rejects.toThrow(
      `uncommitted changes in ${wt}`
    );
    expect(git(dir, "for-each-ref")).toBe(refs);
  });

  test("planning a restack or a clean up reads each worktree without writing its index, so an agent's commit there never meets git's lock", async () => {
    const dir = stack();
    branch(dir, "done", { "src/done.ts": "done\n" });
    const [wtC, wtDone] = [`${scratch()}/wt-c`, `${scratch()}/wt-done`];
    git(dir, "worktree", "add", "-q", wtC, "c");
    git(dir, "worktree", "add", "-q", wtDone, "done");
    // Touched, not changed: a plain git status would write the new times into the index, under index.lock
    for (const f of [`${wtC}/src/c.ts`, `${wtDone}/src/done.ts`]) {
      utimesSync(f, new Date(), new Date(Date.now() + 5000));
    }
    const index = (d: string) =>
      statSync(
        git(
          d,
          "rev-parse",
          "--path-format=absolute",
          "--git-path",
          "index"
        ).trim()
      ).mtimeMs;
    const before = [index(wtC), index(wtDone)];
    const g = await prGraph(
      io,
      dir,
      gh([
        pr(1, "done", "main", {
          state: "MERGED",
          headRefOid: git(dir, "rev-parse", "done").trim(),
        }),
      ])
    );
    expect(
      (await restackPlan(io, dir, g, "b")).steps.map((s) => s.worktree)
    ).toEqual([wtC]);
    expect((await cleanupPlan(io, dir, g)).remove).toEqual([
      { branch: "done", pr: 1, worktree: wtDone },
    ]);
    expect([index(wtC), index(wtDone)]).toEqual(before);
  });

  test("a conflict stops it cleanly: the rebase aborted, the branch as it was, the files named", async () => {
    const dir = repo({ "src/a.ts": "a\n" });
    git(dir, "checkout", "-qb", "a");
    commit(dir, { "src/a.ts": "a1\n" }, "a1");
    git(dir, "checkout", "-qb", "b");
    commit(dir, { "src/a.ts": "b1\n" }, "b1");
    git(dir, "checkout", "-q", "a");
    commit(dir, { "src/a.ts": "a2\n" }, "a2");
    git(dir, "checkout", "-q", "main");
    const wt = `${scratch()}/wt-b`;
    git(dir, "worktree", "add", "-q", wt, "b");
    const tip = git(dir, "rev-parse", "b");
    const plan = await restackPlan(
      io,
      dir,
      await prGraph(io, dir, gh([])),
      "b"
    );
    expect(await restack(io, dir, plan)).toEqual({
      done: [],
      stopped: { branch: "b", on: "a", files: ["src/a.ts"] },
    });
    expect([
      git(dir, "rev-parse", "b"),
      git(wt, "status", "--porcelain"),
      existsSync(git(wt, "rev-parse", "--git-path", "rebase-merge").trim()),
    ]).toEqual([tip, "", false]);
  });

  test("two asks at once run one after the other, so one can't undo the other's rebase: the second finds nothing left to do", async () => {
    const dir = stack();
    const wt = `${scratch()}/wt-c`;
    git(dir, "worktree", "add", "-q", wt, "c");
    const g = await prGraph(io, dir, gh([]));
    const { tag } = (await act(io, gh([]), dir, g, "restack", {
      branch: "b",
      dry: true,
    })) as { tag: string };
    const both = await Promise.allSettled([
      act(io, gh([]), dir, g, "restack", { branch: "b", tag }),
      act(io, gh([]), dir, g, "restack", { branch: "b", tag }),
    ]);
    expect(
      both.map((x) =>
        x.status === "fulfilled"
          ? x.value
          : (x.reason as { status: number }).status
      )
    ).toEqual([{ done: ["c", "b"] }, 409]);
    expect([holds(dir, "c", "a"), git(wt, "status", "--porcelain")]).toEqual([
      true,
      "",
    ]);
  });

  test("only a branch here stacked on another branch here that moved on", async () => {
    const dir = stack();
    const g = await prGraph(io, dir, gh([]));
    for (const [b, status] of [
      ["a", 404],
      ["nope", 404],
      ["c", 409],
    ] as const) {
      await expect(restackPlan(io, dir, g, b)).rejects.toMatchObject({
        status,
      });
    }
  });
});

describe("cleanup: the branches here and their worktrees whose PRs merged, deleted; nothing pushed", () => {
  test("each merged PR's branch and its worktree, unless it holds more than merged, has uncommitted changes, is your checkout's, or an open PR still comes from it", async () => {
    const dir = repo({ "src/a.ts": "a\n", ".gitignore": "node_modules/\n" });
    const tip = (b: string) => git(dir, "rev-parse", b).trim();
    for (const b of [
      "done",
      "more",
      "busy",
      "mine",
      "again",
      "gone",
      "release",
    ]) {
      branch(dir, b, { [`src/${b}.ts`]: `${b}\n` });
    }
    const [wtDone, wtBusy] = [`${scratch()}/wt-done`, `${scratch()}/wt-busy`];
    git(dir, "worktree", "add", "-q", wtDone, "done");
    git(dir, "worktree", "add", "-q", wtBusy, "busy");
    // Ignored files go with their worktree; a change not committed keeps it
    write(wtDone, { "node_modules/x/index.js": "x\n" });
    write(wtBusy, { "src/busy.ts": "not committed\n" });
    const merged = (n: number, head: string, sha = tip(head)) =>
      pr(n, head, "main", { state: "MERGED", headRefOid: sha });
    const prs = [
      merged(1, "done"),
      merged(2, "more"),
      merged(3, "busy"),
      merged(4, "mine"),
      merged(5, "again"),
      pr(6, "again", "main"),
      merged(7, "gone", "f".repeat(40)),
      merged(8, "elsewhere", "e".repeat(40)),
      merged(9, "release"),
      pr(10, "feature", "release", { state: "MERGED" }),
    ];
    git(dir, "checkout", "-q", "more");
    commit(dir, { "src/more.ts": "more, since\n" }, "more since");
    git(dir, "checkout", "-q", "mine");
    const g = await prGraph(io, dir, gh(prs));
    const plan = await cleanupPlan(io, dir, g);
    expect(plan).toEqual({
      remove: [{ branch: "done", pr: 1, worktree: wtDone }],
      kept: [
        { branch: "more", pr: 2, why: "it has 1 commit the merged PR doesn't" },
        { branch: "busy", pr: 3, why: `uncommitted changes in ${wtBusy}` },
        { branch: "mine", pr: 4, why: "your own checkout is on it" },
        { branch: "again", pr: 5, why: "an open PR still comes from it" },
        {
          branch: "gone",
          pr: 7,
          why: "its merged head ffffff isn't here: fetch, then clean up",
        },
        { branch: "release", pr: 9, why: "other PRs merge into it" },
      ],
    });
    expect(await cleanupPlan(io, dir, g, ["busy", "done"])).toEqual({
      remove: plan.remove,
      kept: [plan.kept[1]!],
    });
    expect(await cleanup(io, dir, plan)).toEqual({ removed: plan.remove });
    expect([
      existsSync(wtDone),
      git(dir, "branch", "--list", "done"),
      git(dir, "branch", "--list", "more").trim(),
      existsSync(wtBusy),
    ]).toEqual([false, "", "more", true]);
  });
});

describe("checkout: a PR whose branch isn't here, in a worktree of its own", () => {
  test("gh pr checkout into worktrees/wt-<repo>-pr-<n>, which git ignores there; then its branch is here, reviewed as any other", async () => {
    const dir = repo({ "src/a.ts": "a\n" });
    // The PR's commits as GitHub holds them: here only as a hidden ref, as gh's fetch would bring them
    git(dir, "checkout", "-q", "--detach");
    commit(dir, { "src/cloud.ts": "eu\n" }, "pick the region");
    git(dir, "update-ref", "refs/pr/5", "HEAD");
    git(dir, "checkout", "-q", "main");
    const asked: string[][] = [];
    const run: Gh = async (args, cwd) => {
      if (args[1] === "list") {
        return JSON.stringify([
          pr(5, "wt/cloud", "main"),
          pr(6, "wt/done", "main", { state: "MERGED" }),
          pr(7, "wt/send", "main"),
        ]);
      }
      if (args[0] === "repo") {
        return "{}";
      }
      asked.push(args);
      git(
        cwd,
        "worktree",
        "add",
        "-q",
        "-b",
        "wt/cloud",
        args[4]!,
        "refs/pr/5"
      );
      return "";
    };
    branch(dir, "wt/send", { "src/a.ts": "send\n" });
    const g = await prGraph(io, dir, run);
    const path = `worktrees/wt-${basename(dir)}-pr-5`;
    const dry = (await act(io, run, dir, g, "checkout", {
      number: 5,
      dry: true,
    })) as { plan: object; tag: string };
    expect(dry.plan).toEqual({
      number: 5,
      branch: "wt/cloud",
      path,
      ignore: true,
    });
    expect(asked).toEqual([]);
    expect(
      await act(io, run, dir, g, "checkout", { number: 5, tag: dry.tag })
    ).toEqual({ entry: "branch:wt/cloud", path });
    expect(asked).toEqual([
      ["pr", "checkout", "5", "--worktree", `${dir}/${path}`],
    ]);
    // Ignored there, through the repo's own exclude file: its folder stays clean
    expect([
      git(dir, "status", "--porcelain"),
      readFileSync(`${dir}/.git/info/exclude`, "utf-8")
        .split("\n")
        .includes("/worktrees/"),
    ]).toEqual(["", true]);
    const after = await prGraph(io, dir, run);
    expect(after.prs.find((p) => p.id === "pr:5")).toMatchObject({
      entry: "branch:wt/cloud",
      worktree: path,
    });
    // Refused: one whose branch is here now, one merged, one whose branch was here all along, a number that's no PR
    for (const [number, status] of [
      [5, 409],
      [6, 409],
      [7, 409],
      [8, 404],
    ] as const) {
      await expect(
        act(io, run, dir, after, "checkout", { number, dry: true })
      ).rejects.toMatchObject({ status });
    }
    for (const bad of [
      { number: "5", dry: true },
      { number: 5.5, dry: true },
      { number: 5 },
      { number: 5, dry: true, path: "/tmp" },
    ]) {
      await expect(
        act(io, run, dir, after, "checkout", bad)
      ).rejects.toMatchObject({ status: 400 });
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
