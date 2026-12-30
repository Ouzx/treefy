import { rmSync } from "node:fs";
import { basename } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { commit, git, repo, scratch, write } from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import { start, JOB, SEND, fixture } from "../../shared/fixture";

describe("API", () => {
  test("/api/projects and /api/project: the repo it started with", async () => {
    const dir = fixture();
    const { json } = await start(dir);
    expect(await json("/api/projects")).toEqual([basename(dir)]);
    const p = await json("/api/project");
    expect(p.name).toBe(basename(dir));
    expect(p.entries.map((e: { id: string }) => e.id)).toEqual([
      "branch:wt/send",
      `worktree:${dir}`,
      `commit:${git(dir, "rev-parse", "HEAD").trim()}`,
      `commit:${git(dir, "rev-parse", "HEAD~").trim()}`,
    ]);
  });

  test("/api/review: a branch's or a worktree's answers at once from the one kept, its tag in x-treefy-kept; after=<tag> waits for the one made behind it, 204 when nothing changed", async () => {
    const dir = fixture();
    const { get } = await start(dir);
    const ask = (entry: string, after?: string | null) =>
      get(
        `/api/review?entry=${encodeURIComponent(entry)}${after ? `&after=${encodeURIComponent(after)}` : ""}`
      );
    const files = async (r: Response) =>
      ((await r.json()) as { files: { path: string }[] }).files.map(
        (f) => f.path
      );
    // The first ask makes it, and says nothing more will follow
    const first = await ask("branch:wt/send");
    expect([first.headers.get("x-treefy-kept"), await files(first)]).toEqual([
      null,
      ["src/job.ts"],
    ]);
    // The next gets the one kept, and the one made behind it came out the same
    const same = await ask("branch:wt/send");
    expect(await files(same)).toEqual(["src/job.ts"]);
    expect(
      (await ask("branch:wt/send", same.headers.get("x-treefy-kept"))).status
    ).toBe(204);
    // After a commit on the branch: the one kept first, then the new one
    const other = `${scratch()}/wt-send`;
    git(dir, "worktree", "add", "-q", other, "wt/send");
    commit(other, { "src/more.ts": "more\n" }, "more");
    const stale = await ask("branch:wt/send");
    expect(await files(stale)).toEqual(["src/job.ts"]);
    const fresh = await ask(
      "branch:wt/send",
      stale.headers.get("x-treefy-kept")
    );
    expect([fresh.status, await files(fresh)]).toEqual([
      200,
      ["src/job.ts", "src/more.ts"],
    ]);
    // A worktree's the same way, after a file written
    expect(await files(await ask(`worktree:${dir}`))).toEqual(["src/job.ts"]);
    write(dir, { "src/other.ts": "other\n" });
    const kept = await ask(`worktree:${dir}`);
    expect(await files(kept)).toEqual(["src/job.ts"]);
    expect(
      await files(
        await ask(`worktree:${dir}`, kept.headers.get("x-treefy-kept"))
      )
    ).toEqual(["src/job.ts", "src/other.ts"]);
  });

  test("/api/project: kept the same way; a repo that can no longer be read says so on the ask after, and on the next", async () => {
    const dir = fixture();
    const { get } = await start(dir);
    const rev = async (r: Response) =>
      ((await r.json()) as { head: { rev: string } }).head.rev;
    const first = await rev(await get("/api/project"));
    const next = commit(dir, { "README.md": "more\n" }, "more");
    const kept = await get("/api/project");
    expect(await rev(kept)).toBe(first);
    const fresh = await get(
      `/api/project?after=${encodeURIComponent(kept.headers.get("x-treefy-kept")!)}`
    );
    expect([fresh.status, await rev(fresh)]).toEqual([200, next]);
    rmSync(dir, { recursive: true, force: true });
    const gone = await get("/api/project");
    expect([gone.status, await rev(gone)]).toEqual([200, next]);
    expect(
      (
        await get(
          `/api/project?after=${encodeURIComponent(gone.headers.get("x-treefy-kept")!)}`
        )
      ).status
    ).toBe(500);
    expect((await get("/api/project")).status).toBe(500);
  });

  test("/api/review: a commit's is kept", async () => {
    const dir = repo({ "src/job.ts": JOB });
    const gone = commit(dir, { "src/job.ts": SEND }, "gone");
    const { get, json } = await start(dir);
    const first = await json(`/api/review?entry=commit:${gone}`);
    expect(first.files.map((f: { path: string }) => f.path)).toEqual([
      "src/job.ts",
    ]);
    // The commit is gone from the repo; the review made before is still there
    git(dir, "reset", "-q", "--hard", "HEAD~");
    git(dir, "reflog", "expire", "--expire=now", "--all");
    git(dir, "gc", "-q", "--prune=now");
    expect(() => git(dir, "cat-file", "-e", gone)).toThrow();
    expect(await json(`/api/review?entry=commit:${gone}`)).toEqual(first);
    expect(
      (await get(`/api/review?entry=commit:${"0".repeat(40)}`)).status
    ).toBe(404);
  });

  test("/api/review: the newest 100 reviews asked for are kept, the one asked for longest ago dropped first", async () => {
    const dir = repo({ "a.ts": "0\n" });
    git(dir, "switch", "-qc", "many");
    const revs = Array.from({ length: 101 }, (_, i) =>
      commit(dir, { "a.ts": `${i + 1}\n` }, `c${i}`)
    );
    git(dir, "switch", "-q", "main");
    const { get } = await start(dir);
    const ask = async (rev: string) =>
      (await get(`/api/review?entry=commit:${rev}`)).status;
    expect([await ask(revs[0]!), await ask(revs[1]!)]).toEqual([200, 200]);
    for (let i = 2; i < 100; i += 10) {
      await Promise.all(revs.slice(i, Math.min(i + 10, 100)).map(ask));
    }
    // The first asked again, so the second is the oldest when one more comes
    expect([await ask(revs[0]!), await ask(revs[100]!)]).toEqual([200, 200]);
    await sleep(200);
    // The commits gone from the repo, and the copies on disk: only memory can answer
    git(dir, "branch", "-qD", "many");
    git(dir, "reflog", "expire", "--expire=now", "--all");
    git(dir, "gc", "-q", "--prune=now");
    rmSync(`${dir}/.git/treefy/cache`, { recursive: true, force: true });
    expect([await ask(revs[0]!), await ask(revs[1]!)]).toEqual([200, 404]);
  });
});

describe("revisions of a branch", () => {
  test("GET /api/picks: a branch outside the repo's top, as one in a submodule, has nothing to pick, and says so plainly", async () => {
    const top = repo({ "README.md": "top\n" });
    git(
      top,
      "-c",
      "protocol.file.allow=always",
      "submodule",
      "add",
      "-q",
      repo({ "lib.ts": "export const load = () => 1\n" }),
      "lib"
    );
    git(top, "commit", "-qm", "add lib");
    git(`${top}/lib`, "checkout", "-qb", "wt/load");
    commit(`${top}/lib`, { "lib.ts": "export const load = () => 2\n" }, "load");
    commit(
      `${top}/lib`,
      { "lib.ts": "export const load = () => 3\n" },
      "load more"
    );
    const { get } = await start(top);
    const r = await get("/api/picks?entry=branch:wt%2Fload");
    expect([
      r.status,
      ((await r.json()) as { commits: unknown[] }).commits,
    ]).toEqual([200, []]);
  });

  test("GET /api/picks: a branch's own commits since its base, oldest first, and its base; for a branch alone", async () => {
    const dir = repo({ "src/job.ts": JOB });
    git(dir, "checkout", "-qb", "wt/x");
    const revs = [
      commit(dir, { "a.ts": "a\n" }, "one"),
      commit(dir, { "b.ts": "b\n" }, "two"),
      commit(dir, { "c.ts": "c\n" }, "three"),
    ];
    git(dir, "checkout", "-q", "main");
    const { get, json } = await start(dir);
    const got = await json("/api/picks?entry=branch:wt%2Fx");
    expect([
      got.base,
      got.commits.map((c: { rev: string; subject: string }) => [
        c.rev,
        c.subject,
      ]),
    ]).toEqual([
      git(dir, "rev-parse", "main").trim(),
      revs.map((r, i) => [r, ["one", "two", "three"][i]]),
    ]);
    expect(
      (await get(`/api/picks?entry=${encodeURIComponent(`commit:${revs[1]}`)}`))
        .status
    ).toBe(400);
  });

  test("GET /api/interdiff: what changed in a branch's files between two of its heads, and the lines that came only with its base", async () => {
    const TEN = `${Array.from({ length: 10 }, (_, i) => `line ${i + 1}`).join("\n")}\n`;
    const dir = repo({ "src/a.ts": TEN, "src/b.ts": "b\n" });
    git(dir, "checkout", "-qb", "wt/x");
    const first = commit(
      dir,
      { "src/a.ts": TEN.replace("line 2\n", "line two\n") },
      "two"
    );
    git(dir, "checkout", "-q", "main");
    commit(
      dir,
      { "src/a.ts": TEN.replace("line 9\n", "line nine\n") },
      "nine on main"
    );
    git(dir, "checkout", "-q", "wt/x");
    git(dir, "-c", "core.editor=true", "rebase", "-q", "main");
    const now = commit(
      dir,
      {
        "src/a.ts": TEN.replace("line 2\n", "line two\n")
          .replace("line 5\n", "line five\n")
          .replace("line 9\n", "line nine\n"),
      },
      "five"
    );
    git(dir, "checkout", "-q", "main");
    const { get, json } = await start(dir);
    const d = await json(
      `/api/interdiff?entry=branch:wt%2Fx&from=${first}&to=${now}`
    );
    expect(d.files.map((f: { path: string }) => f.path)).toEqual(["src/a.ts"]);
    const changed = d.files[0].hunks.flatMap((h: { lines: string[] }) =>
      h.lines.filter((l: string) => /^[-+]/.test(l))
    );
    expect(changed).toEqual(["-line 5", "+line five", "-line 9", "+line nine"]);
    const drawn = d.files[0].hunks.flatMap((h: { lines: string[] }) => h.lines);
    expect(d.base["src/a.ts"].map((i: number) => drawn[i])).toEqual([
      "-line 9",
      "+line nine",
    ]);
    // Only commits, only a branch's, and only a branch in the repo's top
    expect(
      (await get(`/api/interdiff?entry=branch:wt%2Fx&from=nope&to=${now}`))
        .status
    ).toBe(400);
    expect(
      (
        await get(
          `/api/interdiff?entry=branch:wt%2Fx&from=${"0".repeat(40)}&to=${now}`
        )
      ).status
    ).toBe(400);
    expect(
      (
        await get(
          `/api/interdiff?entry=${encodeURIComponent(`worktree:${dir}`)}&from=${first}&to=${now}`
        )
      ).status
    ).toBe(400);
  });

  test("GET /api/interdiff: a file the branch put back as its base has it is in what changed too", async () => {
    const dir = repo({ "src/a.ts": "a\n", "src/b.ts": "b\n" });
    git(dir, "checkout", "-qb", "wt/x");
    const first = commit(dir, { "src/a.ts": "A\n", "src/b.ts": "B\n" }, "one");
    commit(dir, { "src/a.ts": "AA\n" }, "two");
    const now = commit(dir, { "src/b.ts": "b\n" }, "b as it was");
    git(dir, "checkout", "-q", "main");
    const { json } = await start(dir);
    const { files } = await json(
      `/api/interdiff?entry=branch:wt%2Fx&from=${first}&to=${now}`
    );
    expect(files.map((f: { path: string }) => f.path)).toEqual([
      "src/a.ts",
      "src/b.ts",
    ]);
  });

  test("GET /api/interdiff: a file's name is no pattern, so one main changed that it would match is left out", async () => {
    const dir = repo({ "src/[id].ts": "a\n", "src/d.ts": "a\n" });
    git(dir, "checkout", "-qb", "wt/x");
    const first = commit(dir, { "src/[id].ts": "b\n" }, "one");
    git(dir, "checkout", "-q", "main");
    commit(dir, { "src/d.ts": "main\n" }, "d on main");
    git(dir, "checkout", "-q", "wt/x");
    git(dir, "rebase", "-q", "main");
    const now = commit(dir, { "src/[id].ts": "c\n" }, "two");
    git(dir, "checkout", "-q", "main");
    const { json } = await start(dir);
    const { files } = await json(
      `/api/interdiff?entry=branch:wt%2Fx&from=${first}&to=${now}`
    );
    expect(files.map((f: { path: string }) => f.path)).toEqual(["src/[id].ts"]);
  });
});
