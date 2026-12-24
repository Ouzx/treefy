import { setTimeout as sleep } from "node:timers/promises";

import { branch, commit, git, repo, scratch } from "@treefy/core/test/fixture";
import { describe, expect, onTestFinished, test, vi } from "vitest";

import { start, JOB, SEND, DOC, fixture } from "../../shared/fixture";
import { io } from "../../shared/io";
import type { Gh } from "../prs/prs";
import { repoAt } from "./repo";

describe("live", () => {
  test("the copies are kept on disk too, so a server started later answers at once: a commit's review and a branch's, each with a build behind it", async () => {
    const dir = fixture();
    const rev = git(dir, "rev-parse", "HEAD~").trim();
    const first = await start(dir);
    const commitReview = await first.json(`/api/review?entry=commit:${rev}`);
    await first.json("/api/review?entry=branch%3Awt%2Fsend");
    // Written to disk behind the answer
    await sleep(200);
    first.server.stop(true);
    const next = await start(dir);
    const again = await next.get(`/api/review?entry=commit:${rev}`);
    expect(await again.json()).toEqual(commitReview);
    for (const [entry, kept] of [
      [`commit:${rev}`, again],
      [
        "branch:wt/send",
        await next.get("/api/review?entry=branch%3Awt%2Fsend"),
      ],
    ] as const) {
      const tag = kept.headers.get("x-treefy-kept");
      expect([entry, tag]).toEqual([entry, expect.any(String)]);
      expect(
        (
          await next.get(
            `/api/review?entry=${encodeURIComponent(entry)}&after=${encodeURIComponent(tag!)}`
          )
        ).status
      ).toBe(204);
    }
  });

  test("read ahead: each review that is someone's turn, none of a branch that's done; and none again by a server started later", async () => {
    const dir = fixture();
    git(dir, "branch", "wt/done", "main~");
    const cache = scratch();
    const spy = vi.spyOn(io, "git");
    onTestFinished(() => spy.mockRestore());
    /** The diffs a server started here makes as it reads ahead: one a repo a review spans. */
    const ahead = async () => {
      spy.mockClear();
      const r = repoAt(dir, "x", {
        gh: async () => "[]",
        fetch: async () => false,
        cacheOf: async () => cache,
        tell: () => {},
        prsAt: () => undefined,
      });
      await r.ahead();
      const { entries } = await r.project.value();
      r.close();
      return {
        done: entries.filter((e) => e.stale || e.integrated).length,
        turns: entries.filter((e) => !e.stale && !e.integrated).length,
        diffs: spy.mock.calls.filter(([args]) => args.includes("--full-index"))
          .length,
      };
    };
    const first = await ahead();
    expect(first).toEqual({ done: 2, turns: 2, diffs: 2 });
    // Written to disk behind it
    await sleep(200);
    expect(await ahead()).toEqual({ ...first, diffs: 0 });
  });

  test("a branch's review starts where its open PR's base is, as GitHub compares it; a copy kept for another base is never read for it", async () => {
    const dir = repo({ "src/job.ts": JOB, "docs/job.md": DOC });
    branch(dir, "dev", { "src/dev.ts": "dev\n" });
    git(dir, "checkout", "-qb", "wt/send", "dev");
    commit(dir, { "src/job.ts": SEND }, "send");
    git(dir, "checkout", "-q", "main");
    let into = "dev";
    const gh: Gh = async (args) =>
      JSON.stringify(
        args.includes("open") &&
          args.includes("headRefName,baseRefName,isCrossRepository")
          ? [{ headRefName: "wt/send", baseRefName: into }]
          : []
      );
    const files = (r: { files: { path: string }[] }) =>
      r.files.map((f) => f.path);
    const first = await start(dir, { gh });
    expect(
      files(await first.json("/api/review?entry=branch%3Awt%2Fsend"))
    ).toEqual(["src/job.ts"]);
    // Written to disk behind the answer
    await sleep(200);
    first.server.stop(true);
    // The PR now merges into main, once gh is read again
    into = "main";
    const now = Date.now;
    Date.now = () => now() + 61_000;
    try {
      const next = await start(dir, { gh });
      const r = await next.get("/api/review?entry=branch%3Awt%2Fsend");
      expect([r.headers.get("x-treefy-kept"), files(await r.json())]).toEqual([
        null,
        ["src/dev.ts", "src/job.ts"],
      ]);
    } finally {
      Date.now = now;
    }
  });

  test("every kept answer carries its tag; an ask after a tag builds anew when nothing is building, so a change since shows", async () => {
    const dir = fixture();
    const { get } = await start(dir);
    const first = await get("/api/project");
    const tag = first.headers.get("x-treefy-tag");
    expect(tag).toBeTruthy();
    const rev = commit(dir, { "README.md": "later\n" }, "later");
    const again = await get(`/api/project?after=${encodeURIComponent(tag!)}`);
    expect([
      again.status,
      ((await again.json()) as { head: { rev: string } }).head.rev,
      again.headers.get("x-treefy-tag") !== tag,
    ]).toEqual([200, rev, true]);
  });
});
