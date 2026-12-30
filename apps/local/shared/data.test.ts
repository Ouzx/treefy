import { execFileSync } from "node:child_process";
import {
  existsSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { basename, relative } from "node:path";

import { review, targetOf } from "@treefy/core";
import type { Io } from "@treefy/core";
import {
  branch,
  commit,
  git,
  repo,
  scratch,
  signed,
  t,
  write,
} from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import { binaryMark, binaryOf, IMAGE_CAP, imageType } from "../app/types";
import {
  commits,
  file,
  image,
  isoDate,
  log,
  project,
  safe,
  worktrees,
} from "./data";
import { io } from "./io";

const JOB = t(
  "export function send(batch: string[]) {",
  "  return batch.length",
  "}",
  ""
);
const SEND = JOB.replace("batch.length", "batch.length > 0");
const DOC = t(
  "# Uploads",
  "",
  "```text",
  "Upload job (src/job.ts)",
  "└── send it → src/job.ts#send",
  "```",
  ""
);
const rev = (dir: string, ref = "HEAD") => git(dir, "rev-parse", ref).trim();

describe("project", () => {
  test("a repo with no commit yet, and an orphan branch, open, their files as added", async () => {
    const dir = scratch();
    git(dir, "init", "-qb", "main");
    writeFileSync(`${dir}/a.ts`, "export const a = 1\n");
    const p = await project(io, dir);
    expect(p.head).toMatchObject({ branch: "main", rev: "" });
    const target = await targetOf(io, dir);
    expect(target).toEqual({ kind: "worktree", path: dir });
    const r = await review(io, dir, target);
    expect(r.files.map((f) => [f.path, f.status])).toEqual([["a.ts", "added"]]);
    const base = repo({ "b.ts": "export const b = 1\n" });
    git(base, "checkout", "-q", "--orphan", "fresh");
    git(base, "rm", "-rqf", ".");
    writeFileSync(`${base}/c.ts`, "export const c = 1\n");
    expect((await project(io, base)).head.rev).toBe("");
    expect(
      (await review(io, base, await targetOf(io, base))).files.map(
        (f) => f.path
      )
    ).toEqual(["c.ts"]);
  });

  test("reading it writes nothing to the index, so an agent's git add or commit there never meets git's lock", async () => {
    const dir = repo({ "src/job.ts": JOB, "docs/job.md": DOC });
    git(
      dir,
      "submodule",
      "add",
      "-q",
      repo({ "lib.ts": "export const a = 1\n" }),
      "lib"
    );
    git(dir, "commit", "-qm", "lib");
    // Touched, not changed: a plain git status would write the new times into the index, under index.lock
    for (const f of ["src/job.ts", "lib/lib.ts"]) {
      utimesSync(`${dir}/${f}`, new Date(), new Date(Date.now() + 5000));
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
    const before = [index(dir), index(`${dir}/lib`)];
    await project(io, dir);
    expect([index(dir), index(`${dir}/lib`)]).toEqual(before);
  });

  test("lists the variants (branches, then worktrees with changes), then the newest commits on HEAD", async () => {
    const dir = repo({ "src/job.ts": JOB, "docs/job.md": DOC });
    const first = rev(dir);
    branch(dir, "wt/send", { "src/job.ts": SEND });
    const second = commit(dir, { "README.md": "treefy\n" }, "readme");
    write(dir, { "src/job.ts": SEND });
    const p = await project(io, dir);
    expect(p.name).toBe(basename(dir));
    expect(p.head).toEqual({ branch: "main", rev: second, dirty: true });
    git(dir, "tag", "main", "main~1");
    expect((await project(io, dir)).head.branch).toBe("main");
    git(dir, "tag", "-d", "main");
    expect(p.catalog.flows.map((f) => f.path)).toEqual(["docs/job.md"]);
    expect(
      p.entries.map(({ id, label, subject, author }) => ({
        id,
        label,
        subject,
        author,
      }))
    ).toEqual([
      {
        id: "branch:wt/send",
        label: "wt/send",
        subject: "wt/send",
        author: "t",
      },
      {
        id: `worktree:${dir}`,
        label: "main · uncommitted",
        subject: undefined,
        author: undefined,
      },
      {
        id: `commit:${second}`,
        label: `commit ${second.slice(0, 7)}`,
        subject: "readme",
        author: "t",
      },
      {
        id: `commit:${first}`,
        label: `commit ${first.slice(0, 7)}`,
        subject: "base",
        author: "t",
      },
    ]);
    expect(p.entries[0]!.target).toEqual({ kind: "branch", name: "wt/send" });
    expect(p.entries[2]!.date).toMatch(/^\d{4}-\d\d-\d\dT/);
    // Only the newest commits
    expect((await project(io, dir, 1)).entries.map((e) => e.id)).toEqual([
      "branch:wt/send",
      `worktree:${dir}`,
      `commit:${second}`,
    ]);
  });

  test("a branch only a submodule has: its tip is read in that submodule, as a workspace's tasks run there", async () => {
    const lib = repo({ "src/job.ts": JOB });
    const dir = repo({ "README.md": "workspace\n" });
    git(dir, "submodule", "add", "-q", lib, "lib");
    commit(dir, {}, "add lib");
    git(`${dir}/lib`, "switch", "-q", "-c", "wt/send");
    commit(`${dir}/lib`, { "src/job.ts": SEND }, "send only a full batch");
    git(`${dir}/lib`, "switch", "-q", "--detach", "HEAD~");
    const p = await project(io, dir);
    expect(p.entries.find((e) => e.id === "branch:wt/send")).toMatchObject({
      label: "wt/send",
      subject: "send only a full batch",
      author: "t",
    });
  });

  test("a workspace names the repos inside it, each with its page on GitHub, or none where its origin is elsewhere; its origin asked for once", async () => {
    const [lib, kit] = [repo({ "a.ts": "a\n" }), repo({ "b.ts": "b\n" })];
    const dir = repo({ "README.md": "workspace\n" });
    git(dir, "submodule", "add", "-q", lib, "lib");
    git(dir, "submodule", "add", "-q", kit, "tools/kit");
    git(dir, "commit", "-qm", "add them");
    git(
      `${dir}/lib`,
      "remote",
      "set-url",
      "origin",
      "git@github.com:someone/lib.git"
    );
    let asked = 0;
    const counted: Io = {
      ...io,
      git: (args) => (
        (asked +=
          args.includes("get-url") && args.includes(`${dir}/lib`) ? 1 : 0),
        io.git(args)
      ),
    };
    const inner = {
      lib: "https://github.com/someone/lib",
      "tools/kit": null,
    };
    expect((await project(counted, dir)).inner).toEqual(inner);
    expect((await project(counted, dir)).inner).toEqual(inner);
    expect(asked).toBe(1);
    expect((await project(io, repo({ "a.ts": "a\n" }))).inner).toBeUndefined();
  });

  test("a submodule's branch names the worktree of that submodule it's checked out in, the submodule's own folder for its own checkout; a worktree names its branch", async () => {
    const lib = repo({ "src/job.ts": JOB });
    const dir = repo({ ".gitignore": "worktrees/\n" });
    git(dir, "submodule", "add", "-q", lib, "lib");
    commit(dir, {}, "add lib");
    const wt = `${dir}/worktrees/wt-lib-send`;
    git(`${dir}/lib`, "worktree", "add", "-q", "-b", "wt/send", wt);
    commit(wt, { "src/job.ts": SEND }, "send only a full batch");
    write(wt, { "src/more.ts": "more\n" });
    git(`${dir}/lib`, "switch", "-q", "-c", "wt/own");
    commit(`${dir}/lib`, { "src/own.ts": "own\n" }, "own");
    const p = await project(io, dir);
    const at = (id: string) => p.entries.find((e) => e.id === id);
    expect([
      at("branch:wt/send")?.worktree,
      at("branch:wt/own")?.worktree,
      at(`worktree:${wt}`)?.branch,
    ]).toEqual([wt, `${dir}/lib`, "wt/send"]);
  });

  test("a worktree whose folder was deleted by hand is no worktree: git lists it as prunable, and no branch names it, so Clean up never runs git in it", async () => {
    const dir = repo({ "src/job.ts": JOB });
    const [kept, gone] = [`${scratch()}/wt-kept`, `${scratch()}/wt-gone`];
    git(dir, "worktree", "add", "-q", "-b", "wt/kept", kept);
    git(dir, "worktree", "add", "-q", "-b", "wt/gone", gone);
    rmSync(gone, { recursive: true });
    expect(git(dir, "worktree", "list", "--porcelain")).toContain("prunable");
    expect([...(await worktrees(io, dir))]).toEqual([
      ["main", dir],
      ["wt/kept", kept],
    ]);
  });

  test("reading it runs no program a repo's own config names: core.fsmonitor is off for every git it runs", async () => {
    const dir = repo({ "src/job.ts": JOB });
    const ran = `${scratch()}/ran`;
    writeFileSync(`${dir}/.git/monitor.sh`, `#!/bin/sh\ntouch ${ran}\n`, {
      mode: 0o755,
    });
    git(dir, "config", "core.fsmonitor", `${dir}/.git/monitor.sh`);
    // git itself runs it on status
    git(dir, "status", "--porcelain");
    expect(existsSync(ran)).toBe(true);
    rmSync(ran);
    write(dir, { "src/job.ts": SEND });
    await project(io, dir);
    await review(io, dir, await targetOf(io, dir, `worktree:${dir}`));
    expect(existsSync(ran)).toBe(false);
  });

  test("signed commits read as any other, whether or not your git config has git log say who signed each", async () => {
    const dir = repo({ "a.ts": "a\n" });
    commit(dir, { "a.ts": "b\n" }, "two");
    const at = signed(dir);
    const { entries } = await project(io, dir);
    expect(entries.map((e) => e.subject)).toEqual(["two", "base"]);
    expect(entries[0]!.id).toBe(`commit:${at}`);
    expect((await log(io, dir, "a.ts")).map((c) => c.subject)).toEqual([
      "two",
      "base",
    ]);
  });

  test("a submodule whose git folder is gone, where git status itself stops: the project opens, and what isn't committed is reviewed", async () => {
    const dir = repo({ "src/job.ts": JOB });
    git(dir, "submodule", "add", "-q", repo({ "lib.ts": "lib\n" }), "lib");
    git(dir, "commit", "-qm", "lib");
    rmSync(`${dir}/.git/modules/lib`, { recursive: true });
    write(dir, { "src/job.ts": SEND });
    const p = await project(io, dir);
    const entry = p.entries.find((e) => e.target.kind === "worktree")!;
    expect([p.head.dirty, entry.id]).toEqual([true, `worktree:${dir}`]);
    const r = await review(io, dir, entry.target);
    expect(r.files.map((f) => f.path)).toEqual(["src/job.ts"]);
  });

  test("a branch no longer anyone's turn says why: all of it in main already, gone on origin, or no commit in the two weeks before the repo's newest", async () => {
    const dir = repo({ "src/job.ts": JOB, "docs/job.md": DOC });
    const origin = scratch();
    git(origin, "init", "-q", "--bare");
    git(dir, "remote", "add", "origin", origin);
    git(dir, "push", "-q", "origin", "main");
    // Squashed into main: merging it again changes nothing
    branch(dir, "wt/squashed", { "src/job.ts": SEND });
    git(dir, "merge", "-q", "--squash", "wt/squashed");
    git(dir, "commit", "-qm", "send only full batches (#1)");
    // Pushed, then deleted on origin once its PR merged, and pruned here
    branch(dir, "wt/gone", { "src/gone.ts": "gone\n" });
    git(dir, "push", "-q", "-u", "origin", "wt/gone");
    git(origin, "branch", "-qD", "wt/gone");
    git(dir, "fetch", "-q", "--prune", "origin");
    // Its last commit weeks before the others, committed now
    git(dir, "checkout", "-qb", "wt/old", "main");
    write(dir, { "src/old.ts": "old\n" });
    git(dir, "add", "-A");
    execFileSync(
      "git",
      [
        "-C",
        dir,
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@t",
        "-c",
        "commit.gpgsign=false",
        "commit",
        "-qm",
        "old",
      ],
      {
        env: { ...process.env, GIT_COMMITTER_DATE: "2026-11-01T10:00:00Z" },
      }
    );
    git(dir, "checkout", "-q", "main");
    branch(dir, "wt/live", { "src/live.ts": "live\n" });
    const p = await project(io, dir);
    expect(
      Object.fromEntries(
        p.entries
          .filter((e) => e.target.kind === "branch")
          .map((e) => [e.id, e.stale])
      )
    ).toEqual({
      "branch:wt/gone": "gone",
      "branch:wt/live": undefined,
      "branch:wt/old": "idle",
      "branch:wt/squashed": "merged",
    });
  });

  test("each branch says where it is, here, on origin or both, how far ahead and behind; the ones only origin has listed apart, newest first, none merged or with nothing of its own (ADR-121)", async () => {
    const from = repo({ "src/job.ts": JOB, "docs/job.md": DOC });
    const origin = `${scratch()}/origin.git`;
    git(from, "clone", "-q", "--bare", from, origin);
    const dir = `${scratch()}/here`;
    git(from, "clone", "-q", origin, dir);
    const other = `${scratch()}/other`;
    git(from, "clone", "-q", origin, other);
    // Here alone; pushed and the same on both; pushed, then a commit more on each side
    branch(dir, "wt/mine", { "src/mine.ts": "mine\n" });
    branch(dir, "wt/synced", { "src/synced.ts": "synced\n" });
    git(dir, "push", "-q", "-u", "origin", "wt/synced");
    branch(dir, "wt/both", { "src/both.ts": "both\n" });
    git(dir, "push", "-q", "-u", "origin", "wt/both");
    git(dir, "checkout", "-q", "wt/both");
    commit(dir, { "src/both.ts": "both, again\n" });
    git(dir, "checkout", "-q", "main");
    git(other, "fetch", "-q", "origin");
    git(other, "checkout", "-qb", "wt/both", "origin/wt/both");
    commit(other, { "src/theirs.ts": "theirs\n" });
    git(other, "push", "-q", "origin", "wt/both");
    // On origin alone: one of their own, one squashed into main since, one with nothing of its own
    git(other, "checkout", "-qb", "wt/theirs", "origin/main");
    commit(other, { "src/job.ts": SEND }, "send only full batches");
    git(other, "push", "-q", "origin", "wt/theirs");
    git(other, "checkout", "-qb", "wt/done", "origin/main");
    commit(other, { "src/done.ts": "done\n" }, "done");
    git(
      other,
      "push",
      "-q",
      "origin",
      "wt/done",
      "origin/main:refs/heads/wt/empty"
    );
    git(other, "checkout", "-q", "main");
    git(other, "merge", "-q", "--squash", "wt/done");
    git(other, "commit", "-qm", "done (#2)");
    git(other, "push", "-q", "origin", "main");
    const before = await project(io, dir);
    expect(before.remote).toBeUndefined();
    git(dir, "fetch", "-q", "origin");
    const p = await project(io, dir);
    expect(
      p.entries
        .filter((e) => e.target.kind === "branch")
        .map(({ id, place, ahead, behind }) => ({ id, place, ahead, behind }))
    ).toEqual([
      { id: "branch:wt/both", place: "both", ahead: 1, behind: 1 },
      {
        id: "branch:wt/mine",
        place: "local",
        ahead: undefined,
        behind: undefined,
      },
      {
        id: "branch:wt/synced",
        place: "both",
        ahead: undefined,
        behind: undefined,
      },
    ]);
    expect(p.remote).toEqual([
      {
        id: "branch:wt/theirs",
        target: { kind: "branch", name: "wt/theirs" },
        label: "wt/theirs",
        subject: "send only full batches",
        author: "t",
        date: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
        place: "origin",
      },
    ]);
    // Its review reads origin's copy, and nothing is checked out for it
    const r = await review(
      io,
      dir,
      await targetOf(io, dir, "branch:wt/theirs")
    );
    expect(r.files.map((f) => f.path)).toEqual(["src/job.ts"]);
    expect(r.repos[0]!.head).toBe(
      git(dir, "rev-parse", "origin/wt/theirs").trim()
    );
  });

  test("a branch pushed without tracking origin's counts against origin's branch of its name: two commits ahead is no \"the same\" (ADR-121)", async () => {
    const from = repo({ "src/job.ts": JOB });
    const origin = `${scratch()}/origin.git`;
    git(from, "clone", "-q", "--bare", from, origin);
    const dir = `${scratch()}/here`;
    git(from, "clone", "-q", origin, dir);
    branch(dir, "wt/loose", { "src/loose.ts": "loose\n" });
    git(dir, "push", "-q", "origin", "wt/loose");
    const where = async () => {
      const e = (await project(io, dir)).entries.find(
        (x) => x.id === "branch:wt/loose"
      );
      return { place: e?.place, ahead: e?.ahead, behind: e?.behind };
    };
    expect(await where()).toEqual({
      place: "both",
      ahead: undefined,
      behind: undefined,
    });
    git(dir, "checkout", "-q", "wt/loose");
    commit(dir, { "src/loose.ts": "loose, again\n" });
    commit(dir, { "src/loose.ts": "loose, a third time\n" });
    git(dir, "checkout", "-q", "main");
    expect(await where()).toEqual({
      place: "both",
      ahead: 2,
      behind: undefined,
    });
  });

  test("a branch says how many pushed commits its review lacks, in all its repos: none the base has, nor one rebased here (ADR-171)", async () => {
    const pushed = (files: Record<string, string>) => {
      const from = repo(files);
      const origin = `${scratch()}/origin.git`;
      git(from, "clone", "-q", "--bare", from, origin);
      return origin;
    };
    const lib = pushed({ "lib.ts": "lib\n" });
    const top = pushed({ "src/job.ts": JOB });
    const dir = `${scratch()}/here`;
    git(dir.slice(0, -5), "clone", "-q", top, dir);
    git(dir, "submodule", "add", "-q", lib, "lib");
    git(dir, "commit", "-qm", "lib");
    git(dir, "push", "-q", "origin", "main");
    const missing = async () =>
      (await project(io, dir)).entries.find((x) => x.id === "branch:wt/x")
        ?.missing;
    for (const at of [dir, `${dir}/lib`]) {
      branch(at, "wt/x", { "x.ts": "one\n" });
      git(at, "push", "-q", "-u", "origin", "wt/x");
    }
    expect(await missing()).toBeUndefined();
    // Someone else pushes main's next commit, merged in, and one of their own to each
    for (const [origin, main] of [
      [top, true],
      [lib, false],
    ] as const) {
      const other = `${scratch()}/other`;
      git(dir, "clone", "-q", origin, other);
      if (main) {
        commit(other, { "main.ts": "main\n" }, "main goes on");
        git(other, "push", "-q", "origin", "main");
      }
      git(other, "checkout", "-q", "wt/x");
      commit(other, { "theirs.ts": "theirs\n" }, "theirs");
      if (main) {
        git(other, "rebase", "-q", "main");
      }
      git(other, "push", "-qf", "origin", "wt/x");
    }
    git(dir, "fetch", "-q", "origin");
    git(`${dir}/lib`, "fetch", "-q", "origin");
    expect(await missing()).toBe(2);
  });

  test("a commit this branch had itself isn't missing: pushed, then amended or squashed here; one someone pushed on top of it is (ADR-171)", async () => {
    const from = repo({ "a.ts": "a\n" });
    const origin = `${scratch()}/origin.git`;
    git(from, "clone", "-q", "--bare", from, origin);
    const dir = `${scratch()}/here`;
    git(from, "clone", "-q", origin, dir);
    git(dir, "checkout", "-qb", "wt/x");
    for (const x of ["one", "two", "three"]) {
      commit(dir, { [`${x}.ts`]: `${x}\n` }, x);
    }
    git(dir, "push", "-q", "-u", "origin", "wt/x");
    const missing = async () =>
      (await project(io, dir)).entries.find((x) => x.id === "branch:wt/x")
        ?.missing;
    write(dir, { "three.ts": "three, better\n" });
    git(dir, "commit", "-qa", "--amend", "-m", "three");
    expect(await missing()).toBeUndefined();
    git(dir, "reset", "-q", "--soft", "main");
    git(dir, "commit", "-qm", "all three");
    expect(await missing()).toBeUndefined();
    const other = `${scratch()}/other`;
    git(from, "clone", "-q", "-b", "wt/x", origin, other);
    commit(other, { "theirs.ts": "theirs\n" }, "theirs");
    git(other, "push", "-q", "origin", "wt/x");
    git(dir, "fetch", "-q", "origin");
    expect(await missing()).toBe(1);
  });

  test("the 30 branches only origin has are the newest still to merge, merged ones dropped first; each checked again only when origin moves it (ADR-121)", async () => {
    const from = repo({ "src/job.ts": JOB });
    const origin = `${scratch()}/origin.git`;
    git(from, "clone", "-q", "--bare", from, origin);
    const dir = `${scratch()}/here`;
    git(from, "clone", "-q", origin, dir);
    const other = `${scratch()}/other`;
    git(from, "clone", "-q", origin, other);
    // A branch of its own from a day ago; then 31 merged into main since, none deleted, as GitHub leaves them by default
    git(other, "checkout", "-qb", "wt/old", "origin/main");
    write(other, { "src/old.ts": "old\n" });
    git(other, "add", "-A");
    const day = new Date(Date.now() - 86_400_000).toISOString();
    execFileSync(
      "git",
      [
        "-C",
        other,
        "-c",
        "user.name=t",
        "-c",
        "user.email=t@t",
        "-c",
        "commit.gpgsign=false",
        "commit",
        "-qm",
        "old",
      ],
      { env: { ...process.env, GIT_AUTHOR_DATE: day, GIT_COMMITTER_DATE: day } }
    );
    git(other, "checkout", "-q", "main");
    const merged = Array.from({ length: 31 }, (_, i) => `wt/merged-${i}`);
    for (const [i, name] of merged.entries()) {
      commit(other, { [`src/m${i}.ts`]: `${i}\n` }, name);
      git(other, "branch", name);
    }
    git(other, "push", "-q", "origin", "main", "wt/old", ...merged);
    git(dir, "fetch", "-q", "origin");
    const calls: string[][] = [];
    const spy: Io = {
      ...io,
      git: (args) => (calls.push(args), io.git(args)),
    };
    // What a build asks git of origin's own branches
    const checks = async () => {
      calls.length = 0;
      const p = await project(spy, dir);
      return {
        remote: p.remote?.map((e) => e.id),
        asked: calls.filter((a) =>
          a.some((x) => x.startsWith("refs/remotes/origin/wt/"))
        ).length,
      };
    };
    const first = await checks();
    expect(first.remote).toEqual(["branch:wt/old"]);
    expect(first.asked).toBeGreaterThan(0);
    // Built again, as each change an agent writes asks: nothing on origin moved, nothing asked again, a commit here or not
    expect(await checks()).toEqual({ remote: ["branch:wt/old"], asked: 0 });
    branch(dir, "wt/mine", { "src/mine.ts": "mine\n" });
    expect(await checks()).toEqual({ remote: ["branch:wt/old"], asked: 0 });
    // A branch pushed since: it alone is checked
    git(other, "checkout", "-qb", "wt/new", "origin/main");
    commit(other, { "src/new.ts": "new\n" }, "new");
    git(other, "push", "-q", "origin", "wt/new");
    git(dir, "fetch", "-q", "origin");
    const after = await checks();
    expect(after.remote).toEqual(["branch:wt/new", "branch:wt/old"]);
    expect(
      calls
        .filter((a) => a.some((x) => x.startsWith("refs/remotes/origin/wt/")))
        .every((a) => a.includes("refs/remotes/origin/wt/new"))
    ).toBe(true);
  });

  test("a branch whose merge into main conflicts is not merged, even when git's conflicted tree keeps main's side", async () => {
    // A binary changed on both sides: merge-tree exits 1 and its first line is main's own tree
    const dir = repo({ "logo.png": "PNG\0first\n" });
    branch(dir, "wt/logo", { "logo.png": "PNG\0branch\n" });
    commit(dir, { "logo.png": "PNG\0main\n" }, "a new logo on main");
    const p = await project(io, dir);
    expect(
      p.entries.find((e) => e.id === "branch:wt/logo")?.stale
    ).toBeUndefined();
  });

  test("whether each branch is stale is read in one pass a repo: as many for-each-ref calls for one branch as for six", async () => {
    const dir = repo({ "src/job.ts": JOB });
    branch(dir, "wt/a", { "src/a.ts": "a\n" });
    const calls: string[][] = [];
    const spy: Io = {
      ...io,
      git: (args) => (calls.push(args), io.git(args)),
    };
    const scans = async () => {
      calls.length = 0;
      await project(spy, dir);
      return calls.filter((a) => a.includes("for-each-ref")).length;
    };
    const one = await scans();
    for (const b of ["b", "c", "d", "e", "f"]) {
      branch(dir, `wt/${b}`, { [`src/${b}.ts`]: `${b}\n` });
    }
    expect(await scans()).toBe(one);
  });

  test("idle counts back from the newest commit here or on origin, never another remote's: an upstream fetched but not merged makes nothing idle", async () => {
    const at = (dir: string, date: string, ...args: string[]) =>
      execFileSync(
        "git",
        [
          "-C",
          dir,
          "-c",
          "user.name=t",
          "-c",
          "user.email=t@t",
          "-c",
          "commit.gpgsign=false",
          ...args,
        ],
        {
          env: {
            ...process.env,
            GIT_AUTHOR_DATE: date,
            GIT_COMMITTER_DATE: date,
          },
        }
      );
    const dir = scratch();
    git(dir, "init", "-qb", "main");
    write(dir, { "src/job.ts": JOB });
    git(dir, "add", "-A");
    at(dir, "2026-11-01T10:00:00Z", "commit", "-qm", "base");
    git(dir, "checkout", "-qb", "wt/x");
    write(dir, { "src/x.ts": "x\n" });
    git(dir, "add", "-A");
    at(dir, "2026-11-01T11:00:00Z", "commit", "-qm", "x");
    git(dir, "checkout", "-q", "main");
    // The template it was derived from moved on a month later
    const up = scratch();
    git(up, "init", "-qb", "main");
    write(up, { "README.md": "template\n" });
    git(up, "add", "-A");
    at(up, "2026-12-01T10:00:00Z", "commit", "-qm", "template");
    git(dir, "remote", "add", "upstream", up);
    git(dir, "fetch", "-q", "upstream");
    const stale = async () =>
      (await project(io, dir)).entries.find((e) => e.id === "branch:wt/x")
        ?.stale;
    expect(await stale()).toBeUndefined();
    // Origin's own newer work does count
    const origin = scratch();
    git(origin, "init", "-q", "--bare");
    git(dir, "remote", "add", "origin", origin);
    git(dir, "checkout", "-qb", "wt/later");
    write(dir, { "src/later.ts": "later\n" });
    git(dir, "add", "-A");
    at(dir, "2026-11-30T10:00:00Z", "commit", "-qm", "later");
    git(dir, "push", "-q", "origin", "wt/later");
    git(dir, "checkout", "-q", "main");
    git(dir, "branch", "-qD", "wt/later");
    expect(await stale()).toBe("idle");
  });

  test("a workspace's branches are listed once a repo, and a project read again asks git of a branch only once it moved", async () => {
    const lib = repo({ "l.ts": "l\n" });
    const dir = repo({ "a.ts": "a\n", "docs/job.md": DOC });
    git(dir, "submodule", "add", "-q", lib, "lib");
    commit(dir, {}, "add lib");
    for (const b of ["wt/a", "wt/b"]) {
      branch(dir, b, { "docs/job.md": DOC.replace("send it", b) });
    }
    branch(`${dir}/lib`, "wt/a", { "l.ts": "a\n" });
    let calls: string[][] = [];
    const spy: Io = {
      ...io,
      git: (args) => (calls.push(args), io.git(args)),
      texts: (at, names) => (
        calls.push(["texts", ...names]),
        io.texts!(at, names)
      ),
    };
    const read = async () => {
      calls = [];
      const p = await project(spy, dir);
      const of = (word: string) =>
        calls.filter((a) => a.some((x) => x.includes(word))).length;
      return {
        p,
        lists: of("%(upstream:track)"),
        logs: of("-n1"),
        branches: of("merge-base") + of("diff") + of("texts"),
      };
    };
    const first = await read();
    expect(first).toMatchObject({ lists: 2, logs: 0 });
    expect(first.p.entries.find((e) => e.label === "wt/a")).toMatchObject({
      subject: "wt/a",
      author: "t",
    });
    const again = await read();
    expect([again.p, again.branches]).toEqual([first.p, 0]);
    branch(dir, "wt/c", { "docs/job.md": DOC.replace("send it", "c") });
    const moved = await read();
    // Its merge base, its files, its doc
    expect(moved.branches).toBe(3);
    expect(moved.p.catalog.flows[0]!.variants).toEqual([
      "branch:wt/a",
      "branch:wt/b",
      "branch:wt/c",
    ]);
  });

  test("a commit already in the integration branch says so: main's are, a branch's own aren't", async () => {
    const dir = repo({ "src/job.ts": JOB });
    const first = rev(dir);
    git(dir, "checkout", "-qb", "wt/send");
    const own = commit(dir, { "src/job.ts": SEND }, "send");
    const of = async () =>
      Object.fromEntries(
        (await project(io, dir)).entries
          .filter((e) => e.target.kind === "commit")
          .map((e) => [e.id, e.integrated])
      );
    expect(await of()).toEqual({
      [`commit:${own}`]: undefined,
      [`commit:${first}`]: "main",
    });
    git(dir, "checkout", "-q", "main");
    git(dir, "merge", "-q", "--ff-only", "wt/send");
    expect(await of()).toEqual({
      [`commit:${own}`]: "main",
      [`commit:${first}`]: "main",
    });
  });

  test("a clean repo has no uncommitted entry", async () => {
    const dir = repo({ "a.ts": "a\n" });
    const p = await project(io, dir);
    expect(p.head.dirty).toBe(false);
    expect(p.entries.map((e) => e.id)).toEqual([`commit:${rev(dir)}`]);
  });
});

describe("file", () => {
  test("reads a branch's base and head, and the working tree without a side", async () => {
    const dir = repo({ "src/job.ts": JOB, "docs/job.md": DOC });
    branch(dir, "wt/send", { "src/job.ts": SEND, "src/new.ts": "new\n" });
    write(dir, { "src/job.ts": "on disk\n" });
    const r = await review(io, dir, { kind: "branch", name: "wt/send" });
    expect(await file(io, dir, "src/job.ts", { review: r, side: "base" })).toBe(
      JOB
    );
    expect(await file(io, dir, "src/job.ts", { review: r, side: "head" })).toBe(
      SEND
    );
    expect(await file(io, dir, "src/new.ts", { review: r, side: "head" })).toBe(
      "new\n"
    );
    expect(
      await file(io, dir, "src/new.ts", { review: r, side: "base" })
    ).toBeUndefined();
    expect(await file(io, dir, "src/job.ts")).toBe("on disk\n");
    expect(await file(io, dir, "src/none.ts")).toBeUndefined();
  });

  test("a binary file is never read out: its size alone, behind the binary mark, on disk and on a side of a review", async () => {
    const dir = repo({ "src/job.ts": JOB });
    // A PNG's first bytes hold a NUL, as git tells binary; a PDF's body bytes that aren't text
    const png = Buffer.from([
      0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0x0d, 1, 2, 3,
    ]);
    const pdf = Buffer.concat([
      Buffer.from("%PDF-1.7\n"),
      Buffer.from(Array.from({ length: 600 }, (_, i) => 0x80 + (i % 120))),
    ]);
    git(dir, "switch", "-qc", "wt/pics");
    writeFileSync(`${dir}/logo.png`, png);
    writeFileSync(`${dir}/doc.pdf`, pdf);
    git(dir, "add", "-A");
    git(dir, "commit", "-qm", "pics");
    git(dir, "switch", "-q", "main");
    writeFileSync(`${dir}/logo.png`, png);
    const r = await review(io, dir, { kind: "branch", name: "wt/pics" });
    expect(await file(io, dir, "logo.png")).toBe(binaryMark(png.length));
    expect(await file(io, dir, "logo.png", { review: r, side: "head" })).toBe(
      binaryMark(png.length)
    );
    expect(await file(io, dir, "doc.pdf", { review: r, side: "head" })).toBe(
      binaryMark(pdf.length)
    );
    expect(binaryOf(binaryMark(42))).toEqual({ size: 42 });
    expect(binaryOf(JOB)).toBeUndefined();
    // One a snapshot took before the mark: its NUL says so, its size unknown
    expect(binaryOf("PNG\0\u0001")).toEqual({});
    expect(await file(io, dir, "src/job.ts")).toBe(JOB);
  });

  test("file: an image is never read for its size, on disk or in git; an SVG under the cap reads as its source", async () => {
    const dir = repo({ "src/job.ts": JOB });
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0x0d, 1, 2, 3]);
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="2"/>';
    git(dir, "switch", "-qc", "wt/pics");
    writeFileSync(`${dir}/logo.png`, png);
    writeFileSync(`${dir}/mark.svg`, svg);
    git(dir, "add", "-A");
    git(dir, "commit", "-qm", "pics");
    const huge = `<svg xmlns="http://www.w3.org/2000/svg">${" ".repeat(IMAGE_CAP)}</svg>`;
    writeFileSync(`${dir}/huge.svg`, huge);
    const r = await review(io, dir, { kind: "branch", name: "wt/pics" });
    const reads: string[] = [];
    const spy: Io = {
      git: (args) => (reads.push(args.join(" ")), io.git(args)),
      read: (root, path) => (reads.push(`read ${path}`), io.read(root, path)),
    };
    expect(await file(spy, dir, "logo.png")).toBe(binaryMark(png.length));
    expect(await file(spy, dir, "logo.png", { review: r, side: "head" })).toBe(
      binaryMark(png.length)
    );
    // Its head and length only, whatever comes: a 10 MB string's diff takes minutes
    const big = await file(spy, dir, "huge.svg");
    expect([big?.slice(0, 64), big?.length]).toEqual([
      binaryMark(Buffer.byteLength(huge)),
      binaryMark(Buffer.byteLength(huge)).length,
    ]);
    expect(
      reads.filter((x) => /^read |\bshow\b|cat-file blob/.test(x))
    ).toEqual([]);
    expect(await file(spy, dir, "mark.svg", { review: r, side: "head" })).toBe(
      svg
    );
    expect(await file(spy, dir, "gone.png")).toBeUndefined();
  });

  test("image: an image's bytes and type, on disk or on a side of a review; never past the cap, a link out, or another kind of file", async () => {
    const dir = repo({ "src/job.ts": JOB });
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0x0d, 1, 2, 3]);
    const svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="4" height="2"/>';
    git(dir, "switch", "-qc", "wt/pics");
    writeFileSync(`${dir}/logo.png`, png);
    writeFileSync(`${dir}/mark.svg`, svg);
    git(dir, "add", "-A");
    git(dir, "commit", "-qm", "pics");
    const big = Buffer.alloc(IMAGE_CAP + 1, 1);
    writeFileSync(`${dir}/big.png`, big);
    const outside = write(scratch(), { "key.png": "secret\n" });
    symlinkSync(`${outside}/key.png`, `${dir}/key.png`);
    const r = await review(io, dir, { kind: "branch", name: "wt/pics" });
    const head = { review: r, side: "head" as const };
    expect(await image(io, dir, "logo.png")).toEqual({
      type: "image/png",
      bytes: png,
    });
    expect(await image(io, dir, "logo.png", head)).toEqual({
      type: "image/png",
      bytes: png,
    });
    expect(await image(io, dir, "mark.svg", head)).toEqual({
      type: "image/svg+xml",
      bytes: Buffer.from(svg),
    });
    // Not on the base side; too large, said with its size; a link out of the repo; not an image; a path out of it
    expect(
      await image(io, dir, "logo.png", { review: r, side: "base" })
    ).toBeUndefined();
    expect(await image(io, dir, "big.png")).toEqual({ size: big.length });
    expect(await image(io, dir, "key.png")).toBeUndefined();
    expect(await image(io, dir, "src/job.ts")).toBeUndefined();
    expect(await image(io, dir, "../x.png")).toBeUndefined();
    expect(imageType("a/B.JPG")).toBe("image/jpeg");
    expect(imageType("a.ico")).toBe("image/x-icon");
    expect(imageType("a.pdf")).toBeUndefined();
    // An object's own names are no extensions
    for (const name of [
      "a.constructor",
      "a.__proto__",
      "a.toString",
      "a.hasOwnProperty",
    ]) {
      expect(imageType(name)).toBeUndefined();
    }
  });

  test("reads a worktree's head from its own folder, uncommitted changes included", async () => {
    const dir = repo({ "src/job.ts": JOB });
    const other = `${scratch()}/wt-send`;
    git(dir, "worktree", "add", "-q", "-b", "wt/send", other, "main");
    write(other, { "src/job.ts": SEND });
    write(dir, { "src/job.ts": "main on disk\n" });
    const mine = await review(
      io,
      dir,
      await targetOf(io, dir, `worktree:${dir}`)
    );
    expect(
      await file(io, dir, "src/job.ts", { review: mine, side: "head" })
    ).toBe("main on disk\n");
    expect(
      await file(io, dir, "src/job.ts", { review: mine, side: "base" })
    ).toBe(JOB);
    const theirs = await review(
      io,
      dir,
      await targetOf(io, dir, `worktree:${other}`)
    );
    expect(
      await file(io, dir, "src/job.ts", { review: theirs, side: "head" })
    ).toBe(SEND);
    expect(
      await file(io, dir, "src/job.ts", { review: theirs, side: "base" })
    ).toBe(JOB);
  });

  test("reads a renamed file's base at its old path and its head at its new one", async () => {
    const lines = t("one", "two", "three", "four", "five", "");
    const dir = repo({ "src/old.ts": lines });
    branch(dir, "wt/move", {
      "src/old.ts": null,
      "src/new.ts": lines.replace("five", "five!"),
    });
    const r = await review(io, dir, { kind: "branch", name: "wt/move" });
    expect(
      r.files.map(({ path, from, status }) => ({ path, from, status }))
    ).toEqual([{ path: "src/new.ts", from: "src/old.ts", status: "renamed" }]);
    expect(await file(io, dir, "src/old.ts", { review: r, side: "base" })).toBe(
      lines
    );
    expect(await file(io, dir, "src/new.ts", { review: r, side: "head" })).toBe(
      lines.replace("five", "five!")
    );
    expect(
      await file(io, dir, "src/new.ts", { review: r, side: "base" })
    ).toBeUndefined();
  });

  test("reads nothing outside the repo", async () => {
    const dir = repo({ "a.ts": "a\n" });
    const secret = relative(
      dir,
      `${write(scratch(), { "secret.txt": "secret\n" })}/secret.txt`
    ); // ../treefy-…/secret.txt
    const r = await review(io, dir, { kind: "commit", rev: rev(dir) });
    for (const path of [
      secret,
      `x/../${secret}`,
      `${dir}/a.ts`,
      "",
      "a.ts\0",
    ]) {
      expect(safe(path)).toBe(false);
      expect(await file(io, dir, path)).toBeUndefined();
      expect(
        await file(io, dir, path, { review: r, side: "head" })
      ).toBeUndefined();
    }
    expect(safe(secret.replaceAll("/", "\\"))).toBe(false);
    expect(safe("./a.ts")).toBe(true);
    expect(await file(io, dir, "a.ts")).toBe("a\n");
  });
});

describe("links", () => {
  test("a link out of its repo or worktree reads as nothing, the file it names or a review's untracked file; one that stays inside reads as its file", async () => {
    const secret = `${write(scratch(), { id_ed25519: "PRIVATE KEY\n" })}/id_ed25519`;
    const dir = repo({ "CLAUDE.md": "rules\n", "a.ts": "a\n" });
    symlinkSync("CLAUDE.md", `${dir}/AGENTS.md`);
    symlinkSync(secret, `${dir}/key.ts`);
    git(dir, "add", ".");
    git(dir, "commit", "-qm", "links");
    expect(await file(io, dir, "AGENTS.md")).toBe("rules\n");
    expect(await file(io, dir, "key.ts")).toBeUndefined();
    // A worktree's own: a link out of it, even into the repo it belongs to, and an untracked one, which its review reads
    const other = `${scratch()}/wt-x`;
    git(dir, "worktree", "add", "-q", "-b", "wt/x", other, "main");
    symlinkSync(`${dir}/a.ts`, `${other}/main.ts`);
    symlinkSync(secret, `${other}/loose.ts`);
    write(other, { "a.ts": "changed\n" });
    const r = await review(
      io,
      dir,
      await targetOf(io, dir, `worktree:${other}`)
    );
    expect(JSON.stringify(r)).not.toContain("PRIVATE KEY");
    for (const path of ["main.ts", "loose.ts", "key.ts"]) {
      expect(
        await file(io, dir, path, { review: r, side: "head" })
      ).toBeUndefined();
    }
    expect(await file(io, dir, "a.ts", { review: r, side: "head" })).toBe(
      "changed\n"
    );
    expect(await file(io, dir, "AGENTS.md", { review: r, side: "head" })).toBe(
      "rules\n"
    );
  });

  test("a link to a folder reads only what stays in the repo: through one to another repo, its files and git folder read as nothing", async () => {
    const other = repo({ ".env": "SECRET=1\n" });
    const dir = repo({ "src/a.ts": "a\n" });
    symlinkSync(other, `${dir}/link`);
    symlinkSync("src", `${dir}/lib`);
    expect(await file(io, dir, "link/.env")).toBeUndefined();
    expect(await file(io, dir, "link/.git/config")).toBeUndefined();
    expect(await file(io, dir, "lib/a.ts")).toBe("a\n");
  });
});

describe("log", () => {
  test("lists the commits that changed a path, newest first, across a rename", async () => {
    const lines = t("one", "two", "three", "four", "five", "");
    const dir = repo({ "src/old.ts": lines, "other.ts": "x\n" });
    const edit = commit(
      dir,
      { "src/old.ts": lines.replace("one", "one!") },
      "edit"
    );
    commit(dir, { "other.ts": "y\n" }, "unrelated");
    const move = commit(
      dir,
      { "src/old.ts": null, "src/new.ts": lines.replace("one", "one!") },
      "move"
    );
    const out = await log(io, dir, "src/new.ts");
    expect(out.map((c) => c.subject)).toEqual(["move", "edit", "base"]);
    expect(out[0]).toEqual({
      rev: move,
      short: move.slice(0, 7),
      subject: "move",
      author: "t",
      date: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
    });
    expect(out[1]!.rev).toBe(edit);
    expect(await log(io, dir, "src/none.ts")).toEqual([]);
    expect(await log(io, dir, "../other.ts")).toEqual([]);
  });
});

describe("a date as every git prints it", () => {
  test("UTC as Z, as newer git prints it: git 2.43's +00:00 reads the same, so a snapshot made on one git is the same on another", () => {
    expect(isoDate("2026-11-22T10:00:00+00:00")).toBe("2026-11-22T10:00:00Z");
    expect(isoDate("2026-11-22T10:00:00Z")).toBe("2026-11-22T10:00:00Z");
    expect(isoDate("2026-11-22T12:00:00+02:00")).toBe(
      "2026-11-22T12:00:00+02:00"
    );
    const line = [
      "a".repeat(40),
      "aaaaaaa",
      "feat: x",
      "Robin",
      "2026-11-22T10:00:00+00:00",
    ].join("\u001F");
    expect(commits(line)[0]?.date).toBe("2026-11-22T10:00:00Z");
  });
});
