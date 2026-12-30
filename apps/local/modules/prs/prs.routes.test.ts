import { existsSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import { branch, commit, git, repo, scratch } from "@treefy/core/test/fixture";
import type { Files } from "@treefy/core/test/fixture";
import { describe, expect, test, vi } from "vitest";

import type {
  Lane,
  Lanes,
  Pr,
  PrGraph,
  Project,
  Synced,
} from "../../app/types";
import { start, PR, fixture } from "../../shared/fixture";
import { io } from "../../shared/io";
import { fetchRemote } from "../repos/sync";
import { lanes, lanesHere } from "./lanes";
import type { Gh } from "./prs";

/** What gh says of PR 7 as an action on it is sent, but for its head. */
const HEAD = {
  id: "PR_kwDOnode7",
  baseRefName: "main",
  url: "https://github.example/o/shop/pull/7",
};

describe("the PRs of a repo", () => {
  test("/api/prs: the PRs gh lists and the branches with none", async () => {
    const { json } = await start(fixture(), {
      gh: async () => JSON.stringify([PR]),
    });
    const g = await json("/api/prs");
    expect([
      g.base,
      g.source,
      g.prs.map((p: { id: string; entry?: string }) => [p.id, p.entry]),
    ]).toEqual(["main", "github", [["pr:7", "branch:wt/send"]]]);
  });

  test("/api/prs: read ahead when the server starts; then the graph kept answers, read again behind it once a minute old, or at once with again=1", async () => {
    let reads = 0;
    const { get } = await start(fixture(), {
      // A graph read lists the newest PRs of any state once, beside the open ones
      gh: async (args) => (
        args[1] === "list" && args.includes("all") && reads++,
        JSON.stringify([PR])
      ),
      warm: true,
    });
    for (let i = 0; i < 100 && !reads; i++) {
      await sleep(20);
    }
    expect(reads).toBe(1);
    // Under a minute old: the graph kept, with nothing read behind it
    const young = await get("/api/prs");
    expect([young.status, young.headers.get("x-treefy-kept"), reads]).toEqual([
      200,
      null,
      1,
    ]);
    const now = Date.now;
    Date.now = () => now() + 61_000;
    try {
      const old = await get("/api/prs");
      expect(
        (
          await get(
            `/api/prs?after=${encodeURIComponent(old.headers.get("x-treefy-kept")!)}`
          )
        ).status
      ).toBe(204);
      expect(reads).toBe(2);
    } finally {
      Date.now = now;
    }
    expect((await get("/api/prs?again=1")).status).toBe(200);
    expect(reads).toBe(3);
  });
});

describe("a PR's description (ADR-118)", () => {
  test("GET /api/pr: as its author wrote it, read by gh pr view and kept a minute, as the PR graph is; a number that's no PR's refused", async () => {
    const asked: string[][] = [];
    let fail = false;
    const { get, json } = await start(fixture(), {
      gh: async (args) => {
        if (args[1] === "view") {
          asked.push(args);
          if (fail) {
            throw new Error("gh: no such PR");
          }
          return JSON.stringify({
            body: `Why it sends **full** batches (${asked.length})`,
          });
        }
        return "[]";
      },
    });
    expect(await json("/api/pr?number=7")).toEqual({
      body: "Why it sends **full** batches (1)",
    });
    expect(asked).toEqual([["pr", "view", "7", "--json", "body"]]);
    // Under a minute old: the one kept, nothing read behind it
    const young = await get("/api/pr?number=7");
    expect([young.headers.get("x-treefy-kept"), asked.length]).toEqual([
      null,
      1,
    ]);
    const now = Date.now;
    Date.now = () => now() + 61_000;
    try {
      const old = await get("/api/pr?number=7");
      const tag = old.headers.get("x-treefy-kept")!;
      const fresh = await get(
        `/api/pr?number=7&after=${encodeURIComponent(tag)}`
      );
      // Read again behind the one kept, which the page gets after its tag
      expect((await fresh.json()).body).not.toBe(
        "Why it sends **full** batches (1)"
      );
    } finally {
      Date.now = now;
    }
    for (const bad of ["", "x", "0", "-1", "7.5", "7;rm"]) {
      expect([bad, (await get(`/api/pr?number=${bad}`)).status]).toEqual([
        bad,
        400,
      ]);
    }
    fail = true;
    expect((await get("/api/pr?number=8")).status).toBe(500);
  });
});

describe("syncing with the remote (ADR-117)", () => {
  /** A stand-in fetch that counts its runs and waits until let go, failing with `fail` when given, as a remote that isn't there. */
  const fetcher = (remote = true) => {
    const f = {
      runs: 0,
      fail: "",
      go: () => {},
      fetch: async () => {
        f.runs++;
        await new Promise<void>((r) => (f.go = r));
        if (f.fail) {
          throw new Error(f.fail);
        }
        return remote;
      },
    };
    return f;
  };
  const sync = (send: Awaited<ReturnType<typeof start>>["send"]) =>
    send("POST", "/api/sync", "{}", { "content-type": "application/json" });

  test("POST /api/sync fetches the remote, one at a time, then reads the PRs again, kept a minute or not: a branch's new PR shows as a PR", async () => {
    let listed: object[] = [];
    const f = fetcher();
    const { send, json } = await start(fixture(), {
      gh: async () => JSON.stringify(listed),
      fetch: f.fetch,
    });
    const before = await json("/api/prs");
    expect(before.prs.map((p: { id: string }) => p.id)).toEqual([
      "branch:wt/send",
    ]);
    // The PR opened since, on GitHub; two asks while the fetch runs share it
    listed = [PR];
    const [a, b] = [sync(send), sync(send)];
    for (let i = 0; i < 100 && !f.runs; i++) {
      await sleep(5);
    }
    f.go();
    const said = await Promise.all([a, b].map(async (r) => (await r).json()));
    expect(f.runs).toBe(1);
    expect(said[0]).toEqual(said[1]);
    expect(said[0]).toEqual({
      at: expect.any(String),
      remote: true,
      moved: false,
    });
    expect(Date.parse(said[0].at)).toBeGreaterThan(Date.now() - 5000);
    // Under a minute after the last read, the PRs as read again
    const after = await json("/api/prs");
    expect(after.prs.map((p: { id: string }) => p.id)).toEqual(["pr:7"]);
  });

  test("a PR moved to another base since says something moved, though no branch did, so its review is read again against that base", async () => {
    let into = "main";
    const { send, json } = await start(fixture(), {
      gh: async (args) =>
        JSON.stringify(args[0] === "pr" ? [{ ...PR, baseRefName: into }] : {}),
      fetch: async () => true,
    });
    await json("/api/prs");
    const again = async () =>
      (
        await (
          await send("POST", "/api/sync?again=1", "{}", {
            "content-type": "application/json",
          })
        ).json()
      ).moved;
    expect(await again()).toBe(false);
    into = "dev";
    expect(await again()).toBe(true);
    expect(await again()).toBe(false);
  });

  test("the first sync that learns of a PR into another branch says something moved, as its review stood on main till then", async () => {
    let known = false;
    const { send } = await start(fixture(), {
      gh: async (args) => {
        if (!known) {
          throw new Error("offline");
        }
        return JSON.stringify(
          args[0] === "pr" ? [{ ...PR, baseRefName: "dev" }] : {}
        );
      },
      fetch: async () => true,
    });
    const again = async () =>
      (
        await (
          await send("POST", "/api/sync?again=1", "{}", {
            "content-type": "application/json",
          })
        ).json()
      ).moved;
    expect(await again()).toBe(false);
    known = true;
    expect(await again()).toBe(true);
    expect(await again()).toBe(false);
  });

  test("a fetch that fails says so, the PRs read again all the same; a repo with no remote says it has none", async () => {
    const f = fetcher();
    f.fail = "could not read from remote repository";
    let reads = 0;
    const { send } = await start(fixture(), {
      gh: async (args) => (
        args.includes("all") && reads++,
        JSON.stringify([PR])
      ),
      fetch: f.fetch,
    });
    const r = sync(send);
    for (let i = 0; i < 100 && !f.runs; i++) {
      await sleep(5);
    }
    f.go();
    expect(await (await r).json()).toEqual({
      at: expect.any(String),
      remote: true,
      moved: false,
      error: "could not read from remote repository",
    });
    expect(reads).toBe(1);
    const none = fetcher(false);
    const other = await start(fixture(), { fetch: none.fetch });
    const n = sync(other.send);
    for (let i = 0; i < 100 && !none.runs; i++) {
      await sleep(5);
    }
    none.go();
    expect(await (await n).json()).toEqual({
      at: expect.any(String),
      remote: false,
      moved: false,
    });
  });

  test("a sync under five minutes old is answered again, nothing fetched and nothing moved, as another tab's clock asks; Read again's fetches anew; one that moves origin's branches here says so", async () => {
    let [runs, move] = [0, false];
    const { send } = await start(fixture(), {
      fetch: async (top) => {
        runs++;
        if (move) {
          // A branch here is known here: only what no branch had is new
          git(top, "update-ref", "refs/remotes/origin/wt/known", "HEAD");
          let at = "HEAD";
          for (const says of ["one", "two"]) {
            at = git(
              top,
              "commit-tree",
              "-p",
              at,
              "-m",
              says,
              "HEAD^{tree}"
            ).trim();
          }
          git(top, "update-ref", "refs/remotes/origin/wt/new", at);
        }
        return true;
      },
    });
    const first = await (await sync(send)).json();
    expect([runs, first.moved]).toEqual([1, false]);
    expect(await (await sync(send)).json()).toEqual(first);
    expect(runs).toBe(1);
    move = true;
    const fresh = await (
      await send("POST", "/api/sync?again=1", "{}", {
        "content-type": "application/json",
      })
    ).json();
    expect([runs, fresh.moved, fresh.commits]).toEqual([2, true, 2]);
    expect(Date.parse(fresh.at)).toBeGreaterThanOrEqual(Date.parse(first.at));
    // Answered again, it moved nothing for the tab that asks
    expect(await (await sync(send)).json()).toEqual({
      at: fresh.at,
      remote: true,
      moved: false,
    });
    expect(runs).toBe(2);
  });
});

describe("syncing a workspace: each repo inside it with its own remote (ADR-142)", () => {
  /** A workspace of app and web, each cloned from a bare origin of its own. */
  const workspace = () => {
    const ws = repo({ "README.md": "ws\n" });
    const origins = Object.fromEntries(
      ["app", "web"].map((name) => {
        const origin = `${scratch()}/${name}.git`;
        const from = repo({ "a.ts": "a\n" });
        git(from, "clone", "-q", "--bare", from, origin);
        git(ws, "submodule", "add", "-q", origin, name);
        return [name, origin];
      })
    );
    git(ws, "commit", "-qm", "the repos");
    return { ws, origins };
  };
  /** A branch pushed to an origin by someone else: here only once it's fetched. */
  const push = (origin: string, name: string) => {
    const other = `${scratch()}/other`;
    git(origin, "clone", "-q", origin, other);
    git(other, "checkout", "-qb", name);
    const tip = commit(other, { "a.ts": `${name}\n` }, name);
    git(other, "push", "-q", "origin", name);
    return tip;
  };
  const again = async (send: Awaited<ReturnType<typeof start>>["send"]) =>
    (
      await send("POST", "/api/sync?again=1", "{}", {
        "content-type": "application/json",
      })
    ).json() as Promise<Synced>;

  test("a PR of a repo inside whose branch isn't here is reviewed once it's synced, as origin has it, nothing checked out", async () => {
    const { ws, origins } = workspace();
    const tip = push(origins.web!, "wt/theirs");
    const { send, json } = await start(ws, {
      gh: async (args, cwd) =>
        args[1] === "list" && cwd === `${ws}/web`
          ? JSON.stringify([
              {
                ...PR,
                headRefName: "wt/theirs",
                headRefOid: tip,
                labels: [{ name: "tea" }],
              },
            ])
          : "[]",
      fetch: fetchRemote,
    });
    const web = async () =>
      ((await json("/api/prs?inside=1")) as PrGraph[]).find(
        (g) => g.repo === "web"
      )!.prs[0]!;
    expect(await web()).not.toHaveProperty("origin");
    expect(await again(send)).toEqual({
      at: expect.any(String),
      remote: true,
      moved: true,
      commits: 1,
    });
    await json("/api/prs?inside=1&again=1");
    expect(await web()).toMatchObject({ origin: true, labels: ["tea"] });
    expect(await web()).not.toHaveProperty("entry");
    const p = (await json("/api/project")) as Project;
    expect(p.remote).toMatchObject([
      { id: "branch:wt/theirs", place: "origin", repos: ["web"] },
    ]);
    const r = await json("/api/review?entry=branch%3Awt%2Ftheirs");
    expect(r.repos).toMatchObject([{ path: "web", head: tip }]);
    expect(r.files.map((f: { path: string }) => f.path)).toEqual(["web/a.ts"]);
    expect(git(`${ws}/web`, "branch", "--format=%(refname:short)").trim()).toBe(
      "main"
    );
  });

  test("a repo whose fetch fails stops no other, and is named with git's words", async () => {
    const { ws, origins } = workspace();
    push(origins.web!, "wt/theirs");
    const { send } = await start(ws, {
      gh: async () => "[]",
      fetch: async (top) => {
        if (top === `${ws}/app`) {
          throw new Error("could not read from remote repository");
        }
        return top === ws ? false : fetchRemote(top);
      },
    });
    expect(await again(send)).toEqual({
      at: expect.any(String),
      remote: true,
      moved: true,
      commits: 1,
      error: "app: could not read from remote repository",
      failed: ["app"],
    });
  });

  test("GitHub answering one of the two lists of a repo's PRs alone is no answer: every PR read before stays, and the sync says so", async () => {
    const dir = fixture();
    let failing: string | undefined;
    const { send, json } = await start(dir, {
      gh: async (args) => {
        const state = args[args.indexOf("--state") + 1];
        if (args[1] !== "list") {
          return "{}";
        }
        if (state === failing) {
          throw new Error("HTTP 502");
        }
        return JSON.stringify(
          state === "open"
            ? [{ ...PR, number: 1, headRefName: "wt/old" }]
            : [{ ...PR, number: 150, state: "MERGED", headRefName: "wt/new" }]
        );
      },
      fetch: async () => true,
    });
    const prs = async () =>
      ((await json("/api/prs")) as PrGraph).prs.flatMap((x) => x.number ?? []);
    await again(send);
    expect(await prs()).toEqual([1, 150]);
    for (failing of ["open", "all"]) {
      expect(await again(send)).toMatchObject({
        error: "GitHub didn't answer for its PRs: the ones read before stay",
      });
      expect(await prs()).toEqual([1, 150]);
    }
  });

  test("a repo GitHub stops answering for keeps the PRs read before, and is named; answered again, they're read anew", async () => {
    const { ws } = workspace();
    let answers = true;
    let lists = 0;
    const { send, json } = await start(ws, {
      gh: async (args, cwd) => {
        lists += Number(args[1] === "list" && cwd === `${ws}/app`);
        if (cwd === `${ws}/app` && !answers) {
          throw new Error("HTTP 502");
        }
        return args[1] === "view"
          ? JSON.stringify({ ...HEAD, headRefOid: "a".repeat(40) })
          : args[1] === "list" && cwd === `${ws}/app`
            ? JSON.stringify([PR])
            : "[]";
      },
      fetch: async () => true,
    });
    const app = async () =>
      ((await json("/api/prs?inside=1&again=1")) as PrGraph[])
        .find((g) => g.repo === "app")!
        .prs.map((x) => x.number);
    await again(send);
    expect(await app()).toEqual([7]);
    answers = false;
    expect(await again(send)).toMatchObject({
      error: "app: GitHub didn't answer for its PRs: the ones read before stay",
      failed: ["app"],
    });
    expect(await app()).toEqual([7]);
    answers = true;
    expect(await again(send)).not.toHaveProperty("error");
    // A file marked Viewed changes nothing they show: they aren't read again for it
    const before = lists;
    const viewed = await send(
      "POST",
      "/api/prs/viewed?repo=app",
      JSON.stringify({
        number: 7,
        path: "src/job.ts",
        sha: "a".repeat(40),
        viewed: true,
      }),
      { "content-type": "application/json" }
    );
    expect(viewed.status).toBe(200);
    await json("/api/prs?inside=1&again=1");
    expect(lists).toBe(before);
  });

  test("a branch in several repos' origins is one, naming both; one here in any of them is that one's change", async () => {
    const { ws, origins } = workspace();
    for (const [name, origin] of Object.entries(origins)) {
      // The last repo's is the newest: they are still named in the workspace's order, as a branch here names them
      const when = `2030-01-0${name === "web" ? 2 : 1}T12:00:00Z`;
      vi.stubEnv("GIT_AUTHOR_DATE", when);
      vi.stubEnv("GIT_COMMITTER_DATE", when);
      push(origin, "wt/both");
      push(origin, "wt/mine");
    }
    vi.unstubAllEnvs();
    branch(`${ws}/app`, "wt/mine", { "a.ts": "mine\n" });
    const { send, json } = await start(ws, {
      gh: async () => "[]",
      fetch: async (top) => (top === ws ? false : fetchRemote(top)),
    });
    await again(send);
    const p = (await json("/api/project")) as Project;
    expect(p.remote?.map((e) => [e.id, e.repos])).toEqual([
      ["branch:wt/both", ["app", "web"]],
    ]);
  });
});

describe("acting on PRs", () => {
  const SHA = "a".repeat(40);
  /** The commit SHA was compared with as it was reviewed. */
  const BASE = "b".repeat(40);
  /** A stand-in gh: it lists the PRs given and the repo's merge method, and answers anything else with `act`, keeping what it was asked. */
  const stand = (
    prs: object[],
    act: (args: string[]) => string | Error = () => ""
  ) => {
    const asked: { args: string[]; cwd: string }[] = [];
    const gh: Gh = async (args, cwd) => {
      if (args[0] === "pr" && args[1] === "list") {
        return JSON.stringify(prs);
      }
      if (args[0] === "repo") {
        return JSON.stringify({
          viewerDefaultMergeMethod: "SQUASH",
          squashMergeAllowed: true,
        });
      }
      asked.push({ args, cwd });
      const out = act(args);
      if (out instanceof Error) {
        throw out;
      }
      return out;
    };
    return { gh, asked };
  };
  const action = (
    send: Awaited<ReturnType<typeof start>>["send"],
    path: string,
    body: unknown,
    headers: Record<string, string> = { "content-type": "application/json" }
  ) =>
    send(
      "POST",
      path,
      typeof body === "string" ? body : JSON.stringify(body),
      headers
    );

  test("POST /api/prs/merge turns on auto-merge with the method you confirmed, for the head you saw: gh pr merge --auto, and nothing more", async () => {
    const dir = fixture();
    const { gh, asked } = stand(
      [{ ...PR, headRefOid: SHA }],
      () =>
        "✓ Pull request #7 will be automatically merged via squash when all requirements are met\n"
    );
    const { send, json } = await start(dir, { gh });
    expect((await json("/api/prs")).method).toBe("squash");
    const r = await action(send, "/api/prs/merge", {
      number: 7,
      method: "squash",
      sha: SHA,
    });
    expect([r.status, await r.json()]).toEqual([
      200,
      {
        said: "✓ Pull request #7 will be automatically merged via squash when all requirements are met",
      },
    ]);
    expect(asked).toEqual([
      {
        args: [
          "pr",
          "merge",
          "7",
          "--auto",
          "--squash",
          "--match-head-commit",
          SHA,
        ],
        cwd: dir,
      },
    ]);
  });

  test("POST /api/prs/merge refuses anything but a PR to merge as JSON, a draft or one that's done, a head that moved, or another site; gh's own refusal comes back in its words", async () => {
    const dir = fixture();
    const prs = [
      { ...PR, headRefOid: SHA },
      { ...PR, number: 8, isDraft: true, headRefOid: SHA },
      { ...PR, number: 9, state: "MERGED", headRefOid: SHA },
    ];
    const { gh, asked } = stand(
      prs,
      () =>
        new Error(
          "GraphQL: Pull request Auto merge is not allowed for this repository (enablePullRequestAutoMerge)"
        )
    );
    const { send } = await start(dir, { gh });
    const status = async (body: unknown, headers?: Record<string, string>) =>
      (await action(send, "/api/prs/merge", body, headers)).status;
    const ok = { number: 7, method: "squash", sha: SHA };
    expect(await status(ok, { "content-type": "text/plain" })).toBe(415);
    expect(await status(ok, {})).toBe(415);
    for (const bad of [
      "{",
      "[]",
      "7",
      { ...ok, number: "7" },
      { ...ok, number: 7.5 },
      { ...ok, number: 0 },
      { ...ok, number: -7 },
      { ...ok, method: "fast" },
      { ...ok, method: undefined },
      { ...ok, sha: "abc" },
      { ...ok, sha: "A".repeat(40) },
      { ...ok, more: 1 },
      { number: 7, method: "squash" },
    ]) {
      expect([bad, await status(bad)]).toEqual([bad, 400]);
    }
    expect(await status({ ...ok, number: 70 })).toBe(404);
    expect(await status({ ...ok, number: 8 })).toBe(409);
    expect(await status({ ...ok, number: 9 })).toBe(409);
    expect(await status({ ...ok, sha: "b".repeat(40) })).toBe(409);
    expect(
      await status(ok, {
        "content-type": "application/json",
        "Sec-Fetch-Site": "cross-site",
      })
    ).toBe(403);
    expect(
      await status(
        { ...ok, number: 7 },
        { "content-type": "application/json", Host: "evil.example" }
      )
    ).toBe(403);
    expect(asked).toEqual([]);
    const r = await action(send, "/api/prs/merge", ok);
    expect([r.status, (await r.json()).error]).toEqual([
      502,
      "GraphQL: Pull request Auto merge is not allowed for this repository (enablePullRequestAutoMerge)",
    ]);
    expect(asked).toHaveLength(1);
  });

  test("POST /api/prs/review sends your verdict on a PR, Approve or Request changes with your words, on the commit you reviewed, whatever is pushed meanwhile; GitHub's refusal in gh's words", async () => {
    const dir = fixture();
    let fails = false;
    const { gh, asked } = stand([{ ...PR, headRefOid: SHA }], (args) =>
      args[1] === "view"
        ? JSON.stringify({ ...HEAD, headRefOid: SHA })
        : args.includes("--jq")
          ? `${BASE}\n`
          : fails
            ? new Error("GraphQL: Can not approve your own pull request")
            : ""
    );
    const { send } = await start(dir, { gh });
    const ok = await action(send, "/api/prs/review", {
      number: 7,
      verdict: "approve",
      sha: SHA,
      base: BASE,
    });
    expect(ok.status).toBe(200);
    const changes = await action(send, "/api/prs/review", {
      number: 7,
      verdict: "changes",
      body: "Retry three times, not twice.",
      sha: SHA,
      base: BASE,
    });
    expect(changes.status).toBe(200);
    // GitHub's head read fresh before each, then the review
    const view = ["pr", "view", "7", "--json", "id,headRefOid,baseRefName,url"];
    const compared = [
      "api",
      "--hostname",
      "github.example",
      `repos/o/shop/compare/main...${SHA}?per_page=1`,
      "--jq",
      ".merge_base_commit.sha",
    ];
    const said = (...fields: string[]) => [
      "api",
      "graphql",
      "--hostname",
      "github.example",
      ...[
        expect.stringMatching(
          /^query=mutation.*addPullRequestReview\(input: \{pullRequestId: \$id, commitOID: \$sha,/
        ),
        "id=PR_kwDOnode7",
        `sha=${SHA}`,
        ...fields,
      ].flatMap((f) => ["-f", f]),
    ];
    expect(asked.map((a) => [a.args, a.cwd])).toEqual([
      [view, dir],
      [compared, dir],
      [said("event=APPROVE"), dir],
      [view, dir],
      [compared, dir],
      [
        said("event=REQUEST_CHANGES", "body=Retry three times, not twice."),
        dir,
      ],
    ]);
    for (const [bad, status] of [
      [{ number: 7, verdict: "changes", sha: SHA, base: BASE }, 400],
      [{ number: 7, verdict: "approve", sha: SHA }, 400],
      [{ number: 7, verdict: "changes", body: " ", sha: SHA, base: BASE }, 400],
      [{ number: 7, verdict: "comment", sha: SHA, base: BASE }, 400],
      [{ number: 7, verdict: "approve", sha: SHA, base: BASE, more: 1 }, 400],
      [{ number: 7, verdict: "approve" }, 400],
      [{ number: 7, verdict: "approve", sha: "abc", base: BASE }, 400],
      [{ number: 8, verdict: "approve", sha: SHA, base: BASE }, 404],
    ] as const) {
      expect([
        bad,
        (await action(send, "/api/prs/review", bad)).status,
      ]).toEqual([bad, status]);
    }
    fails = true;
    const refused = await action(send, "/api/prs/review", {
      number: 7,
      verdict: "approve",
      sha: SHA,
      base: BASE,
    });
    expect([refused.status, (await refused.json()).error]).toEqual([
      502,
      "GraphQL: Can not approve your own pull request",
    ]);
  });

  test("POST /api/prs/review and /viewed refuse a head that isn't GitHub's now, read fresh as it's sent: nothing posted", async () => {
    const dir = fixture();
    // The PRs were read at SHA; GitHub's head moved since, as a push from another machine moves it
    const moved = "c".repeat(40);
    const { gh, asked } = stand([{ ...PR, headRefOid: SHA }], (args) =>
      args[1] === "view" ? JSON.stringify({ ...HEAD, headRefOid: moved }) : ""
    );
    const { send } = await start(dir, { gh });
    for (const [path, body] of [
      [
        "/api/prs/review",
        { number: 7, verdict: "approve", sha: SHA, base: BASE },
      ],
      [
        "/api/prs/review",
        { number: 7, verdict: "changes", body: "Retry.", sha: SHA, base: BASE },
      ],
      [
        "/api/prs/viewed",
        { number: 7, path: "src/job.ts", viewed: true, sha: SHA },
      ],
    ] as const) {
      const r = await action(send, path, body);
      expect([path, r.status, (await r.json()).error]).toEqual([
        path,
        409,
        "#7 on GitHub isn't at the head you reviewed: ccccccc there, aaaaaaa here. Fetch or push it, and review that first",
      ]);
    }
    expect(asked.map((a) => a.args.slice(0, 2))).toEqual([
      ["pr", "view"],
      ["pr", "view"],
      ["pr", "view"],
    ]);
  });

  describe("POST /api/prs/review and /viewed against the commit GitHub compares the PR with", () => {
    /** main ← a guard added ← what the PR is, on top; `from` is what GitHub compares it with. Gives what each ask is answered. */
    const against = async (pr: Files) => {
      const dir = fixture();
      const at = {
        main: commit(dir, { "src/a.ts": "run()\n" }, "main"),
        parent: commit(dir, { "src/a.ts": "requireAdmin()\nrun()\n" }, "a"),
        pr: "",
      };
      at.pr = commit(dir, pr, "pr");
      let from = "";
      const { gh, asked } = stand([{ ...PR, headRefOid: at.pr }], (args) =>
        args[1] === "view"
          ? JSON.stringify({
              ...HEAD,
              baseRefName: "wt/a#1",
              headRefOid: at.pr,
            })
          : args.includes("--jq")
            ? from
            : ""
      );
      const { send } = await start(dir, { gh });
      const ask = async (base: string, onGitHub: string) => {
        from = onGitHub;
        asked.length = 0;
        const all = [];
        for (const [path, body] of [
          ["review", { number: 7, verdict: "approve" }],
          ["viewed", { number: 7, paths: ["src/b.ts"], viewed: true }],
        ] as const) {
          const r = await action(send, `/api/prs/${path}`, {
            ...body,
            sha: at.pr,
            base,
          });
          all.push(r.status === 200 ? 200 : (await r.json()).error);
        }
        const sent = asked.filter((x) => x.args.includes("graphql")).length;
        expect([all.length, sent]).toEqual([2, all[0] === 200 ? 2 : 0]);
        expect(all[0]).toBe(all[1]);
        return all[0];
      };
      return { at, ask, asked };
    };
    const no = (why: string) =>
      `#7 on GitHub isn't the change you reviewed: it merges into wt/a#1 there and ${why}, and review that first`;

    test("refused where it shows more there, with the same head: moved to another base; the PR undoing what came between, though the commit here is older", async () => {
      const { at, ask, asked } = await against({
        "src/a.ts": "run()\n",
        "src/b.ts": "b\n",
      });
      expect(await ask(at.main, at.parent)).toBe(
        no("shows more than was here, as in src/a.ts. Refresh")
      );
      expect(await ask(at.parent, at.main)).toBe(200);
      expect(await ask(at.pr, at.parent)).toBe(
        no("shows more than was here, as in src/a.ts. Refresh")
      );
      expect(asked[1]!.args[3]).toBe(
        `repos/o/shop/compare/wt/a%231...${at.pr}?per_page=1`
      );
    });

    test("sent where all it shows was here: the same commit, or an older one with nothing undone", async () => {
      const { at, ask } = await against({ "src/b.ts": "b\n" });
      expect(await ask(at.parent, at.parent)).toBe(200);
      expect(await ask(at.main, at.parent)).toBe(200);
      // The other way, it shows the parent's too
      expect(await ask(at.parent, at.main)).toBe(
        no("shows more than was here, as in src/a.ts. Refresh")
      );
    });

    test("refused, saying why, where git can't tell: a commit that isn't here, or none named", async () => {
      const { at, ask } = await against({ "src/b.ts": "b\n" });
      expect(await ask(at.main, "c".repeat(40))).toBe(
        no("is compared with ccccccc, which can't be read here. Fetch")
      );
      expect(await ask(at.main, "")).toBe(
        no("is compared with no commit, which can't be read here. Fetch")
      );
    });
  });

  test("POST /api/prs/viewed marks a file Viewed on GitHub, or not, as your own: gh api graphql's markFileAsViewed and unmarkFileAsViewed", async () => {
    const dir = fixture();
    const { gh, asked } = stand([{ ...PR, headRefOid: SHA }], (args) =>
      args[1] === "view"
        ? JSON.stringify({ ...HEAD, headRefOid: SHA })
        : '{"data":{}}'
    );
    const { send } = await start(dir, { gh });
    for (const viewed of [true, false]) {
      const r = await action(send, "/api/prs/viewed", {
        number: 7,
        path: "src/job.ts",
        viewed,
        sha: SHA,
      });
      expect(r.status).toBe(200);
    }
    // GitHub's head and the PR's id read fresh at each, from the repo gh names now
    expect(asked.map((a) => a.args.slice(0, 2))).toEqual([
      ["pr", "view"],
      ["api", "graphql"],
      ["pr", "view"],
      ["api", "graphql"],
    ]);
    expect(asked[0]!.args).toEqual([
      "pr",
      "view",
      "7",
      "--json",
      "id,headRefOid,baseRefName,url",
    ]);
    const mutations = asked.filter((a) => a.args[1] === "graphql");
    expect(mutations[0]!.args).toEqual([
      "api",
      "graphql",
      "--hostname",
      "github.example",
      "-f",
      expect.stringMatching(/^query=mutation.*markFileAsViewed\(input/),
      "-f",
      "id=PR_kwDOnode7",
      "-f",
      "p0=src/job.ts",
    ]);
    // A step checked whole is one ask, however many files
    asked.length = 0;
    const paths = ["src/a.ts", 'src/"b".ts'];
    const all = await action(send, "/api/prs/viewed", {
      number: 7,
      paths,
      viewed: true,
      sha: SHA,
    });
    expect(await all.json()).toEqual({ number: 7, paths, viewed: true });
    expect(asked).toHaveLength(2);
    expect(asked[1]!.args.slice(5)).toEqual([
      expect.stringMatching(
        /^query=mutation\(\$id: ID!, \$p0: String!, \$p1: String!\) \{ f0: markFileAsViewed\(.*path: \$p0.* f1: markFileAsViewed\(.*path: \$p1/
      ),
      "-f",
      "id=PR_kwDOnode7",
      "-f",
      "p0=src/a.ts",
      "-f",
      'p1=src/"b".ts',
    ]);
    expect(mutations[1]!.args[5]).toMatch(/unmarkFileAsViewed\(input/);
    for (const bad of [
      { number: 7, path: "../x", viewed: true, sha: SHA },
      { number: 7, paths: ["src/a.ts", "../x"], viewed: true, sha: SHA },
      { number: 7, paths: [], viewed: true, sha: SHA },
      { number: 7, paths: Array(51).fill("a.ts"), viewed: true, sha: SHA },
      { number: 7, path: "src/job.ts", sha: SHA },
      { number: 7, path: "src/job.ts", viewed: "yes", sha: SHA },
      { number: 7, path: "src/job.ts", viewed: true },
      { number: 7, path: "src/job.ts", viewed: true, sha: "abc" },
    ]) {
      expect([
        bad,
        (await action(send, "/api/prs/viewed", bad)).status,
      ]).toEqual([bad, 400]);
    }
  });

  test("POST /api/prs/restack: what it would change first, with a tag; that tag runs it, only while it would change exactly that", async () => {
    const dir = repo({ "src/a.ts": "a\n", "src/b.ts": "b\n" });
    git(dir, "checkout", "-qb", "a");
    commit(dir, { "src/a.ts": "a1\n" }, "a1");
    git(dir, "checkout", "-qb", "b");
    commit(dir, { "src/b.ts": "b1\n" }, "b1");
    git(dir, "checkout", "-q", "a");
    commit(dir, { "src/a.ts": "a2\n" }, "a2");
    git(dir, "checkout", "-q", "main");
    const { send } = await start(dir, { gh: stand([]).gh });
    const dry = async () =>
      (
        await action(send, "/api/prs/restack", { branch: "b", dry: true })
      ).json();
    const first = await dry();
    expect(first.plan).toEqual({
      onto: "a",
      steps: [
        {
          branch: "b",
          on: "a",
          from: git(dir, "rev-parse", "b~1").trim(),
          moves: [],
        },
      ],
      dirty: [],
    });
    // A branch now points into what would move: the tag no longer fits, and nothing runs
    git(dir, "branch", "b-copy", "b");
    const stale = await action(send, "/api/prs/restack", {
      branch: "b",
      tag: first.tag,
    });
    expect([
      stale.status,
      git(dir, "rev-list", "--count", "b..a").trim(),
    ]).toEqual([409, "1"]);
    const next = await dry();
    expect(next.plan.steps).toEqual([
      {
        branch: "b",
        on: "a",
        from: git(dir, "rev-parse", "b~1").trim(),
        moves: ["b-copy"],
      },
    ]);
    const r = await action(send, "/api/prs/restack", {
      branch: "b",
      tag: next.tag,
    });
    expect([
      r.status,
      await r.json(),
      git(dir, "rev-list", "--count", "b..a").trim(),
    ]).toEqual([200, { done: ["b", "b-copy"] }, "0"]);
  });

  test("POST /api/prs/restack and /api/prs/cleanup refuse anything but their input as JSON, a branch name git would expand or refuse, and another site", async () => {
    const dir = fixture();
    const { send } = await start(dir, { gh: stand([]).gh });
    const status = async (
      path: string,
      body: unknown,
      headers?: Record<string, string>
    ) => (await action(send, path, body, headers)).status;
    expect(
      await status(
        "/api/prs/restack",
        { branch: "wt/send", dry: true },
        { "content-type": "text/plain" }
      )
    ).toBe(415);
    for (const bad of [
      "{",
      "[]",
      { dry: true },
      { branch: "wt/send" },
      { branch: "wt/send", dry: false, tag: "x" },
      { branch: "wt/send", dry: true, more: 1 },
      ...["@{-1}", "-x", "a..b", "a b", "", 7, "x".repeat(251)].map(
        (branch) => ({ branch, dry: true })
      ),
    ]) {
      expect([bad, await status("/api/prs/restack", bad)]).toEqual([bad, 400]);
    }
    expect(
      await status("/api/prs/restack", { branch: "nope", dry: true })
    ).toBe(404);
    expect(
      await status("/api/prs/restack", { branch: "wt/send", dry: true })
    ).toBe(404);
    for (const bad of [
      { only: "wt/send", dry: true },
      { only: ["@{-1}"], dry: true },
      { only: Array(101).fill("wt/send"), dry: true },
      { dry: true, branch: "wt/send" },
      {},
    ]) {
      expect([bad, await status("/api/prs/cleanup", bad)]).toEqual([bad, 400]);
    }
    expect(
      await status(
        "/api/prs/cleanup",
        { dry: true },
        { "content-type": "application/json", "Sec-Fetch-Site": "cross-site" }
      )
    ).toBe(403);
    expect(
      await status(
        "/api/prs/checkout",
        { number: 7, dry: true },
        { "content-type": "text/plain" }
      )
    ).toBe(415);
    for (const bad of [
      { number: "x", dry: true },
      { number: 7 },
      { number: 7, dry: true, path: "/tmp/x" },
    ]) {
      expect([bad, await status("/api/prs/checkout", bad)]).toEqual([bad, 400]);
    }
    expect(await status("/api/prs/checkout", { number: 70, dry: true })).toBe(
      404
    );
    expect(await status("/api/prs/nope", { dry: true })).toBe(404);
  });

  test("POST /api/prs/cleanup deletes the branches here whose PRs merged, and their worktrees, after its dry run", async () => {
    const dir = fixture();
    branch(dir, "done", { "src/done.ts": "done\n" });
    const wt = `${scratch()}/wt-done`;
    git(dir, "worktree", "add", "-q", wt, "done");
    const { send } = await start(dir, {
      gh: stand([
        {
          ...PR,
          number: 3,
          headRefName: "done",
          state: "MERGED",
          headRefOid: git(dir, "rev-parse", "done").trim(),
        },
      ]).gh,
    });
    const dry = await (
      await action(send, "/api/prs/cleanup", { dry: true })
    ).json();
    expect(dry.plan).toEqual({
      remove: [{ branch: "done", pr: 3, worktree: wt }],
      kept: [],
    });
    const r = await action(send, "/api/prs/cleanup", { tag: dry.tag });
    expect([
      r.status,
      await r.json(),
      git(dir, "branch", "--list", "done"),
      existsSync(wt),
    ]).toEqual([
      200,
      { removed: [{ branch: "done", pr: 3, worktree: wt }] },
      "",
      false,
    ]);
  });
});

describe("where work stands", () => {
  /** A lane's facts but its tip. */
  const facts = ({ tip: _, name: __, ...rest }: Lane) => rest;

  test("GET /api/lanes: where each branch left the base, how far ahead and behind, the branch it was built on, and its worktree; kept like the others", async () => {
    const dir = repo({ "src/a.ts": "a\n" });
    const base = git(dir, "rev-parse", "HEAD").trim();
    git(dir, "checkout", "-qb", "a");
    commit(dir, { "src/a.ts": "a1\n" }, "a1");
    commit(dir, { "src/a.ts": "a2\n" }, "a2");
    git(dir, "checkout", "-qb", "b");
    commit(dir, { "src/b.ts": "b1\n" }, "b1");
    git(dir, "checkout", "-q", "main");
    // A branch merged into main: main moves on, the others fall one behind
    branch(dir, "done", { "src/d.ts": "d\n" });
    git(dir, "merge", "-q", "--ff-only", "done");
    const main = git(dir, "rev-parse", "main").trim();
    // A branch with no history in common with main has no place on its graph
    git(dir, "checkout", "-q", "--orphan", "alone");
    commit(dir, { "src/x.ts": "x\n" }, "alone");
    git(dir, "checkout", "-q", "main");
    const wt = `${scratch()}/wt-b`;
    git(dir, "worktree", "add", "-q", wt, "b");
    const { get, json } = await start(dir);
    const l = (await json("/api/lanes")) as Lanes;
    expect([l.base, l.commits.map((c) => c.rev), l.more]).toEqual([
      "main",
      [main, base],
      0,
    ]);
    const by = Object.fromEntries(l.lanes.map((x) => [x.name, x]));
    expect(Object.keys(by).sort()).toEqual(["a", "b", "done"]);
    expect(facts(by.a!)).toEqual({ fork: base, at: 1, ahead: 2, behind: 1 });
    expect(facts(by.b!)).toEqual({
      fork: base,
      at: 1,
      ahead: 3,
      behind: 1,
      on: "a",
      own: 1,
      worktree: wt,
    });
    expect(facts(by.done!)).toEqual({ fork: main, at: 0, ahead: 0, behind: 0 });
    expect([by.b!.tip.subject, by.b!.tip.rev]).toEqual([
      "b1",
      git(dir, "rev-parse", "b").trim(),
    ]);
    // The next ask answers from the copy kept, and the one built behind it says what moved since
    commit(wt, { "src/b.ts": "b2\n" }, "b2");
    const kept = await get("/api/lanes");
    expect(
      ((await kept.json()) as Lanes).lanes.find((x) => x.name === "b")?.ahead
    ).toBe(3);
    const fresh = (await (
      await get(
        `/api/lanes?after=${encodeURIComponent(kept.headers.get("x-treefy-kept")!)}`
      )
    ).json()) as Lanes;
    expect(fresh.lanes.find((x) => x.name === "b")?.ahead).toBe(4);
  });

  test("in a workspace, the lanes of each repo inside it too, by its path (ADR-171)", async () => {
    const ws = repo({ "README.md": "ws\n" });
    const lib = repo({ "a.ts": "a\n" });
    git(lib, "checkout", "-q", "-b", "wt/lid");
    commit(lib, { "a.ts": "b\n" }, "a lid");
    git(lib, "checkout", "-q", "main");
    git(ws, "submodule", "add", "-q", lib, "lib");
    git(join(ws, "lib"), "branch", "wt/lid", "origin/wt/lid");
    const l = await lanesHere(io, ws);
    expect(l.lanes).toEqual([]);
    expect(
      l.inside?.map((x) => [x.repo, x.base, x.lanes.map((y) => y.name)])
    ).toEqual([["lib", "main", ["wt/lid"]]]);
    expect((await lanesHere(io, lib)).inside).toBeUndefined();
  });

  test("the lanes are bounded: the branches with the newest commits, and how many more there are", async () => {
    const dir = repo({ "src/a.ts": "a\n" });
    try {
      for (const [i, name] of ["x", "y", "z"].entries()) {
        process.env.GIT_COMMITTER_DATE = `2026-11-2${i}T10:00:00Z`;
        branch(dir, name, { [`src/${name}.ts`]: `${name}\n` });
      }
    } finally {
      delete process.env.GIT_COMMITTER_DATE;
    }
    const l = await lanes(io, dir, 2);
    expect([l.lanes.map((x) => x.name), l.more]).toEqual([["z", "y"], 1]);
  });

  test("GET /api/prs?inside=1: a graph for each repo inside, its ids naming it, kept until a sync; GET /api/pr reads one's description there", async () => {
    const ws = repo({ "README.md": "ws\n" });
    for (const name of ["app", "web"]) {
      git(ws, "submodule", "add", "-q", repo({ "a.ts": "a\n" }), name);
      branch(`${ws}/${name}`, "wt/send", { "a.ts": "b\n" });
    }
    git(ws, "commit", "-qm", "the repos");
    let lists = 0;
    const { get, json } = await start(ws, {
      gh: async (args, cwd) => {
        if (args[1] === "view") {
          return JSON.stringify({ body: `#${args[2]} in ${cwd}` });
        }
        lists += Number(args[1] === "list");
        return cwd === `${ws}/web`
          ? "not JSON"
          : JSON.stringify(cwd === ws ? [{ ...PR, number: 1 }] : [PR]);
      },
    });
    const inside = await json("/api/prs?inside=1");
    const before = lists;
    // A repo whose PRs can't be read has its branches alone; #7 of one repo is never another's
    expect(
      inside.map((g: PrGraph) => [
        g.repo,
        g.prs.map((p) => [p.repo, p.id, p.number, p.entry]),
      ])
    ).toEqual([
      ["app", [["app", "pr:app:7", 7, "branch:wt/send"]]],
      ["web", [["web", "branch:web:wt/send", undefined, "branch:wt/send"]]],
    ]);
    // Older than a minute, still the copy a sync keeps: the bell's own polling asks GitHub for none of them
    const now = Date.now;
    Date.now = () => now() + 61_000;
    try {
      const old = await get("/api/prs?inside=1");
      const tag = encodeURIComponent(old.headers.get("x-treefy-tag")!);
      expect((await get(`/api/prs?inside=1&after=${tag}`)).status).toBe(204);
      expect(lists).toBe(before);
      // But where an agent committed since, that repo's alone are read again
      git(`${ws}/web`, "branch", "wt/new", "wt/send");
      const next = await get(`/api/prs?inside=1&after=${tag}`);
      const web = ((await next.json()) as PrGraph[])[1]!;
      expect(web.prs.map((p) => p.head)).toEqual(["wt/new", "wt/send"]);
      expect(lists).toBe(before + 2);
    } finally {
      Date.now = now;
    }
    // The repo's own are apart, as they were
    const own = await json("/api/prs");
    expect(own.prs.map((p: Pr) => [p.repo, p.number])).toEqual([
      [undefined, 1],
    ]);
    expect(await json("/api/pr?number=7&repo=app")).toEqual({
      body: `#7 in ${ws}/app`,
    });
    expect(await json("/api/pr?number=7")).toEqual({ body: `#7 in ${ws}` });
    expect((await get("/api/pr?number=7&repo=..%2Fapp")).status).toBe(400);
  });

  test("an action on the PRs of a workspace's repo names it, repo=<its path>: gh runs there, on its own PRs; only one of the submodules here", async () => {
    const web = repo({ "a.ts": "a\n" });
    const ws = repo({ "README.md": "ws\n" });
    git(ws, "submodule", "add", "-q", web, "web");
    git(ws, "commit", "-qm", "web");
    branch(`${ws}/web`, "wt/send", { "a.ts": "b\n" });
    const tip = git(`${ws}/web`, "rev-parse", "wt/send").trim();
    const calls: string[][] = [];
    const { send } = await start(ws, {
      gh: async (args, cwd) => {
        calls.push([cwd, ...args]);
        if (args[1] === "list") {
          return JSON.stringify(
            cwd === `${ws}/web` ? [{ ...PR, headRefOid: tip }] : []
          );
        }
        return args.includes("--jq")
          ? tip
          : JSON.stringify({ ...HEAD, headRefOid: tip });
      },
    });
    const approve = (at: string) =>
      send(
        "POST",
        `/api/prs/review?repo=${encodeURIComponent(at)}`,
        JSON.stringify({ number: 7, verdict: "approve", sha: tip, base: tip }),
        { "content-type": "application/json" }
      );
    expect((await approve("web")).status).toBe(200);
    expect(
      calls.filter((c) => c[2] === "graphql").map((c) => [c[0], c.at(-1)])
    ).toEqual([[`${ws}/web`, "event=APPROVE"]]);
    // The workspace itself has no such PR
    expect((await approve("")).status).toBe(404);
    for (const at of ["../elsewhere", "web/", "/etc"]) {
      expect([at, (await approve(at)).status]).toEqual([at, 400]);
    }
  });
});
