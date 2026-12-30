import {
  chmodSync,
  existsSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
} from "node:fs";
import { basename, join } from "node:path";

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
import { act, cleanup, cleanupPlan, restack, restackPlan } from "./actions";
import { gh, pr } from "./fixture";
import { NoAnswer, prGraph } from "./prs";
import type { Gh } from "./prs";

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
/** The folder a branch is checked out in. */
const worktreeOf = (dir: string, b: string) =>
  new RegExp(`^worktree (.+)\\n.*\\nbranch refs/heads/${b}$`, "m").exec(
    git(dir, "worktree", "list", "--porcelain")
  )![1]!;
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

  test("a stack whose branches share their names with tags moves the branches, onto the branch", async () => {
    const dir = stack();
    for (const tag of ["a", "b", "c"]) {
      git(dir, "tag", tag, "main");
    }
    const plan = await restackPlan(
      io,
      dir,
      await prGraph(io, dir, gh([])),
      "b"
    );
    expect(plan.steps.map((s) => [s.branch, s.on, s.moves])).toEqual([
      ["c", "a", ["b"]],
    ]);
    expect(await restack(io, dir, plan)).toEqual({ done: ["c", "b"] });
    expect(subjects(dir, "refs/heads/c")).toEqual(["c1", "b1", "a2", "a1"]);
    // Merged, its branch goes, not the tag
    const sha = git(dir, "rev-parse", "refs/heads/c").trim();
    const merged = pr(1, "c", "main", { state: "MERGED", headRefOid: sha });
    expect(
      (await cleanupPlan(io, dir, await prGraph(io, dir, gh([merged])))).remove
    ).toEqual([{ branch: "c", pr: 1 }]);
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

  test("git refusing a step, as while an agent's git holds the worktree's lock, stops it with git's words; what moved before it is still said", async () => {
    const dir = stack();
    const [wtB, wtC] = [`${scratch()}/wt-b`, `${scratch()}/wt-c`];
    git(dir, "worktree", "add", "-q", wtB, "b");
    git(dir, "worktree", "add", "-q", wtC, "c");
    const plan = await restackPlan(
      io,
      dir,
      await prGraph(io, dir, gh([])),
      "b"
    );
    expect(plan.steps.map((s) => s.branch)).toEqual(["b", "c"]);
    const tip = git(dir, "rev-parse", "c");
    write(dir, { ".git/worktrees/wt-c/index.lock": "" });
    const r = await restack(io, dir, plan);
    expect(r).toMatchObject({
      done: ["b"],
      stopped: { branch: "c", files: [] },
    });
    expect(r.stopped!.error).toMatch(/index\.lock/);
    expect(git(dir, "rev-parse", "c")).toBe(tip);
  });

  test("a branch whose worktree's folder was deleted by hand is restacked in a worktree made for it", async () => {
    const dir = stack();
    const [wtB, wtC] = [`${scratch()}/wt-b`, `${scratch()}/wt-c`];
    git(dir, "worktree", "add", "-q", wtB, "b");
    git(dir, "worktree", "add", "-q", wtC, "c");
    rmSync(wtC, { recursive: true });
    const plan = await restackPlan(
      io,
      dir,
      await prGraph(io, dir, gh([])),
      "b"
    );
    expect(await restack(io, dir, plan)).toEqual({ done: ["b", "c"] });
    expect(holds(dir, "c", "a")).toBe(true);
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

describe("hooks: yours run where treefy starts git in another worktree, never the ones the branch there holds", () => {
  /** A repo whose hooks are its own folder's, on main; `said` lists the hooks that ran, each by whose it is. */
  const hooked = (path: string) => {
    const said = join(scratch(), "said");
    const hook = (whose: string) =>
      `#!/bin/sh\necho "${whose} $(basename "$0")" >> "${said}"\n`;
    const names = ["pre-rebase", "post-checkout", "post-rewrite"];
    const all = (whose: string) =>
      Object.fromEntries(names.map((n) => [`${path}/${n}`, hook(whose)]));
    const arm = (dir: string) => {
      for (const n of names) {
        chmodSync(join(dir, path, n), 0o755);
      }
    };
    return {
      ran: () => (existsSync(said) ? readFileSync(said, "utf-8") : ""),
      all,
      arm,
    };
  };
  /** Runs `go` with the hooks this machine's tests turn off by the environment turned to `path`. */
  const using = async (path: string, go: () => Promise<unknown>) => {
    const was = process.env.GIT_CONFIG_VALUE_3;
    process.env.GIT_CONFIG_VALUE_3 = path;
    try {
      return await go();
    } finally {
      process.env.GIT_CONFIG_VALUE_3 = was;
    }
  };

  test("a restack in the branch's worktree, and in one made for it", async () => {
    const { ran, all, arm } = hooked(".githooks");
    const dir = stack();
    write(dir, all("mine"));
    arm(dir);
    for (const b of ["b", "c"]) {
      const at = join(scratch(), b);
      git(dir, "worktree", "add", "-q", at, b);
      write(at, all("theirs"));
      arm(at);
      git(at, "add", "-A");
      git(at, "commit", "-qm", "hooks");
    }
    git(dir, "worktree", "remove", "--force", join(worktreeOf(dir, "c")));
    const g = await prGraph(io, dir, gh([]));
    const plan = await restackPlan(io, dir, g, "b");
    expect(plan.steps.map((s) => !!s.worktree)).toContain(true);
    await using(".githooks", async () =>
      expect(await restack(io, dir, plan)).toMatchObject({
        done: expect.arrayContaining(["b", "c"]),
      })
    );
    expect(ran()).toContain("mine pre-rebase");
    expect(ran()).not.toContain("theirs");
  });

  test("none that the branch under it brings in as it's rebased", async () => {
    const { ran, all, arm } = hooked(".githooks");
    const dir = stack();
    const a = join(scratch(), "a");
    git(dir, "worktree", "add", "-q", a, "a");
    write(a, all("theirs"));
    arm(a);
    git(a, "add", "-A");
    git(a, "commit", "-qm", "hooks");
    const g = await prGraph(io, dir, gh([]));
    await using(".githooks", async () =>
      expect(
        await restack(io, dir, await restackPlan(io, dir, g, "b"))
      ).toEqual({ done: ["c", "b"] })
    );
    expect(ran()).toBe("");
  });

  test("gh told the same for the git it runs, after what the environment says", async () => {
    const dir = repo({ "src/a.ts": "a\n" });
    const told: unknown[] = [];
    const run: Gh = async (args, _cwd, _limit, config) => {
      if (args[1] === "checkout") {
        told.push(config);
        git(dir, "worktree", "add", "-qb", "wt/x", args[4]!);
      }
      return args[1] === "list"
        ? JSON.stringify([pr(5, "wt/x", "main")])
        : "{}";
    };
    const g = await prGraph(io, dir, run);
    const { tag } = (await act(io, run, dir, g, "checkout", {
      number: 5,
      dry: true,
    })) as { tag: string };
    await using(".husky/_", () =>
      act(io, run, dir, g, "checkout", { number: 5, tag })
    );
    expect(told).toEqual([[["core.hooksPath", join(dir, ".husky/_")]]]);
  });

  test("husky's folder, which git ignores and an install makes: yours isn't run where the branch's worktree hasn't got it", async () => {
    const { ran, all, arm } = hooked(".husky/_");
    const dir = stack();
    write(dir, all("mine"));
    // As one that needs what an install makes there
    write(dir, {
      ".husky/_/pre-rebase": "#!/bin/sh\ntest -d node_modules\n",
      ".husky/_/.gitignore": "*\n",
    });
    arm(dir);
    const at = join(scratch(), "b");
    git(dir, "worktree", "add", "-q", at, "b");
    const g = await prGraph(io, dir, gh([]));
    const plan = await restackPlan(io, dir, g, "b");
    expect(plan.steps.map((s) => !!s.worktree)).toEqual([true, false]);
    await using(".husky/_", async () =>
      expect(await restack(io, dir, plan)).toEqual({ done: ["b", "c"] })
    );
    // git worktree add runs yours in any case; the rebase after it, none
    expect(ran()).toBe("mine post-checkout\n");
  });

  test("a folder named whole, or git's own, is left as it is", async () => {
    const dir = stack();
    const { ran, all, arm } = hooked("hooks");
    const at = scratch();
    write(at, all("mine"));
    arm(at);
    const g = await prGraph(io, dir, gh([]));
    await using(join(at, "hooks"), async () =>
      restack(io, dir, await restackPlan(io, dir, g, "b"))
    );
    expect(ran()).toContain("mine pre-rebase");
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
    expect(await cleanup(io, dir, plan, g)).toEqual({ removed: plan.remove });
    expect([
      existsSync(wtDone),
      git(dir, "branch", "--list", "done"),
      git(dir, "branch", "--list", "more").trim(),
      existsSync(wtBusy),
    ]).toEqual([false, "", "more", true]);
  });
});

describe("cleanup where git refuses, or knows better", () => {
  test("what a worktree holds that git ignores and nothing makes again is named: a filled .env, a local database; not an install, a build, a link or a copy of yours", async () => {
    const dir = repo({
      "a.ts": "a\n",
      ".gitignore": "node_modules/\n.env*\n.data/\ndist/\n*.log\n",
    });
    branch(dir, "done", { "b.ts": "b\n" });
    const at = join(scratch(), "wt");
    git(dir, "worktree", "add", "-q", at, "done");
    write(dir, { ".env.shared": "same\n", ".env": "yours\n" });
    write(at, {
      ".env": "filled by hand\n",
      ".env.shared": "same\n",
      ".data/dev.sqlite": "rows\n",
      "app/node_modules/x/index.js": "x\n",
      "dist/a.js": "a\n",
      "run.log": "x\n",
    });
    symlinkSync(join(dir, ".env"), join(at, ".env.link"));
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
    expect((await cleanupPlan(io, dir, g)).remove).toEqual([
      { branch: "done", pr: 1, worktree: at, loses: [".data/", ".env"] },
    ]);
  });

  /** A repo with branches whose PRs merged as they are, each with a worktree of its own; and its PRs as gh lists them. */
  const merged = async (names: string[], dir = repo({ "src/a.ts": "a\n" })) => {
    for (const b of names) {
      branch(dir, b, { [`src/${b}.ts`]: `${b}\n` });
    }
    const wt = Object.fromEntries(
      names.map((b) => [b, `${scratch()}/wt-${b}`])
    );
    for (const b of names) {
      git(dir, "worktree", "add", "-q", wt[b]!, b);
    }
    const g = await prGraph(
      io,
      dir,
      gh(
        names.map((b, i) =>
          pr(i + 1, b, "main", {
            state: "MERGED",
            headRefOid: git(dir, "rev-parse", b).trim(),
          })
        )
      )
    );
    return { dir, wt, g };
  };
  const left = (dir: string) =>
    git(dir, "for-each-ref", "--format=%(refname:short)", "refs/heads")
      .trim()
      .split("\n");

  test("a branch whose worktree's folder was deleted by hand is really deleted", async () => {
    const { dir, wt, g } = await merged(["one"]);
    rmSync(wt.one!, { recursive: true });
    const plan = await cleanupPlan(io, dir, g);
    expect(plan.remove).toEqual([{ branch: "one", pr: 1 }]);
    expect(await cleanup(io, dir, plan, g)).toEqual({ removed: plan.remove });
    expect(left(dir)).toEqual(["main"]);
  });

  test("a worktree git won't remove, locked or with its submodules checked out, is kept in the plan, saying why", async () => {
    const dir = repo({ "src/a.ts": "a\n" });
    git(dir, "submodule", "add", "-q", repo({ "lib.ts": "l\n" }), "lib");
    commit(dir, {}, "add lib");
    const { wt, g } = await merged(["locked", "subs", "two"], dir);
    git(dir, "worktree", "lock", wt.locked!);
    git(wt.subs!, "submodule", "update", "-q", "--init");
    const plan = await cleanupPlan(io, dir, g);
    expect(plan.remove.map((x) => x.branch)).toEqual(["two"]);
    expect(plan.kept).toEqual([
      { branch: "locked", pr: 1, why: `its worktree ${wt.locked} is locked` },
      {
        branch: "subs",
        pr: 2,
        why: `submodules are checked out in its worktree ${wt.subs}, which git won't remove`,
      },
    ]);
    expect(await cleanup(io, dir, plan, g)).toEqual({ removed: plan.remove });
    expect(left(dir)).toEqual(["locked", "main", "subs"]);
  });

  test("one git refuses as it runs doesn't stop the others: it stays, in git's words", async () => {
    const { dir, wt, g } = await merged(["one", "two"]);
    const plan = await cleanupPlan(io, dir, g);
    write(wt.one!, { "src/new.ts": "since the plan\n" });
    const done = await cleanup(io, dir, plan, g);
    expect(done).toMatchObject({
      removed: [{ branch: "two" }],
      stopped: { branch: "one" },
    });
    expect(done.stopped!.error).toMatch(/untracked/);
    expect(left(dir)).toEqual(["main", "one"]);
  });

  test("a branch an agent committed to since the plan stays, its worktree with it, and the others go", async () => {
    const { dir, wt, g } = await merged(["one", "two"]);
    const plan = await cleanupPlan(io, dir, g);
    const late = commit(wt.one!, { "src/one.ts": "since the plan\n" });
    expect(await cleanup(io, dir, plan, g)).toEqual({
      removed: [plan.remove[1]],
      stopped: {
        branch: "one",
        error: "it has 1 commit the merged PR doesn't",
      },
    });
    expect([
      git(dir, "rev-parse", "one").trim(),
      existsSync(`${wt.one}/src/one.ts`),
      left(dir),
    ]).toEqual([late, true, ["main", "one"]]);
  });

  test("a branch merged twice, more work on it in a second PR, goes by the newest", async () => {
    const dir = repo({ "src/a.ts": "a\n" });
    branch(dir, "again", { "src/b.ts": "1\n" });
    const first = git(dir, "rev-parse", "again").trim();
    git(dir, "checkout", "-q", "again");
    const second = commit(dir, { "src/b.ts": "2\n" });
    git(dir, "checkout", "-q", "main");
    const was = (n: number, headRefOid: string) =>
      pr(n, "again", "main", { state: "MERGED", headRefOid });
    const g = await prGraph(io, dir, gh([was(1, first), was(2, second)]));
    expect(await cleanupPlan(io, dir, g)).toEqual({
      remove: [{ branch: "again", pr: 2 }],
      kept: [],
    });
  });

  test("a new file never added keeps its worktree, whatever status.showUntrackedFiles says", async () => {
    const { dir, wt, g } = await merged(["one"]);
    git(dir, "config", "status.showUntrackedFiles", "no");
    const plan = await cleanupPlan(io, dir, g);
    write(wt.one!, { "src/new.ts": "not saved anywhere else\n" });
    expect((await cleanupPlan(io, dir, g)).kept).toEqual([
      { branch: "one", pr: 1, why: `uncommitted changes in ${wt.one}` },
    ]);
    // Written after the plan: git's own guard holds too
    expect((await cleanup(io, dir, plan, g)).removed).toEqual([]);
    expect(existsSync(`${wt.one}/src/new.ts`)).toBe(true);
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

describe("an action gh never answered", () => {
  const sha = "a".repeat(40);
  const graph = async (dir: string) =>
    prGraph(io, dir, gh([pr(7, "wt/send", "main", { headRefOid: sha })]));
  const ASKS = [
    ["merge", { number: 7, method: "squash", sha }],
    ["review", { number: 7, verdict: "approve", sha, base: sha }],
    ["viewed", { number: 7, path: "src/a.ts", viewed: true, sha }],
  ] as const;

  test.each(ASKS)(
    "%s says it may have gone through, as GitHub may have done it all the same",
    async (action, input) => {
      const dir = repo({ "src/a.ts": "a\n" });
      const run: Gh = async (args) => {
        if (args[1] === "view") {
          return JSON.stringify({
            id: "PR_7",
            headRefOid: sha,
            baseRefName: "main",
            url: "https://github.com/o/shop/pull/7",
          });
        }
        if (args.includes("--jq")) {
          return sha;
        }
        throw new NoAnswer("gh didn't answer in 120 s");
      };
      await expect(
        act(io, run, dir, await graph(dir), action, input)
      ).rejects.toMatchObject({
        status: 502,
        message:
          "gh didn't answer in 120 s: it may have gone through all the same, so look at #7 on GitHub before you ask again",
      });
    }
  );

  test("a head it couldn't read sent nothing, and says no such thing", async () => {
    const dir = repo({ "src/a.ts": "a\n" });
    const run: Gh = async () => {
      throw new NoAnswer("gh didn't answer in 120 s");
    };
    await expect(
      act(io, run, dir, await graph(dir), "review", ASKS[1][1])
    ).rejects.toMatchObject({ message: "gh didn't answer in 120 s" });
  });
});
