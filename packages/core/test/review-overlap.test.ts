import { rmSync, statSync, utimesSync } from "node:fs";

import { describe, expect, test } from "vitest";

import { catalog, review, targetOf } from "../src";
import { branch, commit, git, io, repo, scratch, write } from "./fixture";
import { doc, NODES, base, SEND, flags } from "./review-helpers";

/** The repo the test is on; wt reviews one of its branches. */
let dir = "";
const wt = (name: string) => review(io, dir, { kind: "branch", name });

describe("flags: what a machine can tell before anyone reads", () => {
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

  test("a worktree stacked on another worktree's branch holds its commits: its uncommitted change to their doc is no overlap", async () => {
    dir = base();
    const [a, b] = [`${scratch()}/wt-a`, `${scratch()}/wt-b`];
    git(dir, "worktree", "add", "-q", "-b", "wt/a", a, "main");
    commit(a, {
      "src/job.ts": SEND,
      "docs/job.md": doc(...NODES).replace("Upload job", "Upload jobs"),
    });
    git(dir, "worktree", "add", "-q", "-b", "wt/b", b, "wt/a");
    write(b, {
      "docs/job.md": doc(...NODES).replace("Upload job", "Upload work"),
    });
    expect(
      flags(await review(io, dir, { kind: "worktree", path: b }), "overlap")
    ).toEqual([]);
    // What the branch below hasn't committed is still its own
    write(a, {
      "docs/job.md": doc(...NODES)
        .replace("Upload job", "Upload jobs")
        .replace("send it", "send them"),
    });
    expect(
      flags(await review(io, dir, { kind: "worktree", path: b }), "overlap")
    ).toEqual([]);
    write(a, {
      "docs/job.md": doc(...NODES).replace("Upload job", "Upload the job"),
    });
    expect(
      flags(await review(io, dir, { kind: "worktree", path: b }), "overlap")
    ).toEqual([
      `docs/job.md: also changed in the worktree ${a} (wt/a): Upload work`,
    ]);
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

  test("a submodule whose git folder is absorbed is listed by its checkout: its uncommitted changes read its files", async () => {
    const lib = base();
    dir = repo({ "README.md": "top\n" });
    git(dir, "submodule", "add", "-q", lib, "lib");
    git(dir, "commit", "-qm", "add lib");
    write(`${dir}/lib`, { "src/new.ts": "export const a = 1\n" });
    const ids = (await catalog(io, dir)).variants.map((v) => v.id);
    expect(ids).toContain(`worktree:${dir}/lib`);
    expect(ids.filter((id) => id.includes("/.git/"))).toEqual([]);
    const r = await review(io, dir, { kind: "worktree", path: `${dir}/lib` });
    expect(r.files.map((f) => [f.path, f.hunks.length])).toEqual([
      ["lib/src/new.ts", 1],
    ]);
  });

  test("two worktrees changing one tree doc: said where both change one node, by its name; nodes apart are no one's to answer", async () => {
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
    const said = async () =>
      (await wt("wt/a")).flags.filter((f) => f.kind === "overlap");
    expect(await said()).toEqual([]);
    write(b, {
      "docs/job.md": doc(...NODES).replace("send it", "send all"),
    });
    const [flag, ...more] = await said();
    expect(more).toEqual([]);
    expect(flag).toMatchObject({
      branch: "wt/b",
      doc: "docs/job.md",
      kind: "overlap",
      worktree: b,
    });
    expect(flag!.text).toMatch(/\(wt\/b\): .*send/);
  });

  test("a branch left alone a week before the change is no one's to answer, but for what lies uncommitted in it", async () => {
    dir = base();
    const [a, b] = [`${scratch()}/wt-a`, `${scratch()}/wt-b`];
    const other = {
      "docs/job.md": doc(...NODES).replace("send it", "send all"),
    };
    git(dir, "worktree", "add", "-q", "-b", "wt/b", b, "main");
    write(b, other);
    git(b, "add", "-A");
    const old = `${Math.floor(Date.now() / 1000) - 9 * 24 * 60 * 60} +0000`;
    process.env.GIT_COMMITTER_DATE = old;
    git(b, "commit", "-qm", "old");
    delete process.env.GIT_COMMITTER_DATE;
    git(dir, "worktree", "add", "-q", "-b", "wt/a", a, "main");
    commit(a, {
      "src/job.ts": SEND,
      "docs/job.md": doc(...NODES).replace("send it", "send them"),
    });
    expect(flags(await wt("wt/a"), "overlap")).toEqual([]);
    write(b, { "docs/job.md": doc(...NODES).replace("send it", "send none") });
    expect(flags(await wt("wt/a"), "overlap")).toHaveLength(1);
  });
});
