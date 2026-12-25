import { basename } from "node:path";

import { branch, commit, git, repo, scratch } from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import { DOC, JOB, start } from "../../shared/fixture";

describe("/api/about: what Overview tells of a repo beyond its tree docs", () => {
  test("its base's commits, branches and worktrees counted, its linked repos with their branches, who wrote it; no PRs without gh", async () => {
    const dir = repo({ "src/job.ts": JOB, "docs/upload.md": DOC });
    commit(dir, { "src/job.ts": `${JOB}// two\n` }, "two");
    branch(dir, "wt/send", { "src/job.ts": `${JOB}// send\n` });
    git(dir, "worktree", "add", "-q", `${scratch()}/wt`, "wt/send");
    const pot = repo({ "a.txt": "a\n" });
    git(pot, "checkout", "-qb", "wt/lid");
    const { send, json, connect } = await start(dir);
    await send(
      "POST",
      "/api/linked",
      JSON.stringify({ name: "pot", path: pot }),
      { "content-type": "application/json" }
    );
    const about = await json("/api/about");
    expect(about).toEqual({
      base: "main",
      commits: 2,
      branches: 2,
      worktrees: 1,
      related: [{ name: "pot", path: pot, branch: "wt/lid" }],
      contributors: [{ name: "t", commits: 2 }],
      pulse: {
        to: expect.any(String),
        days: [...Array.from({ length: 89 }, () => 0), 2],
      },
    });
    // Once the linked repo is served too, it names it, to open it there; the copy kept answers first, the one built behind it after
    await connect({ path: pot });
    const kept = await send("GET", "/api/about");
    const tag = kept.headers.get("x-treefy-kept");
    expect(tag).toBeTruthy();
    const fresh = await json(`/api/about?after=${tag}`);
    expect(fresh.related).toEqual([
      { name: "pot", path: pot, branch: "wt/lid", project: basename(pot) },
    ]);
  });
});
