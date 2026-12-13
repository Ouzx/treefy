import { execFileSync } from "node:child_process";
import {
  chmodSync,
  existsSync,
  lstatSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  realpathSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { request } from "node:http";
import { basename, join } from "node:path";
import { Readable } from "node:stream";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";
import { runInNewContext } from "node:vm";

import type { Doubt } from "@treefy/core";
import {
  branch,
  commit,
  git,
  repo,
  scratch,
  slow,
  t,
  write,
} from "@treefy/core/test/fixture";
import { afterAll, describe, expect, test } from "vitest";

import { binaryMark, IMAGE_CAP } from "./app/types";
import type { Lane, Lanes, Note, Tour } from "./app/types";
import { lanes } from "./modules/prs/lanes";
import type { Gh } from "./modules/prs/prs";
import { keep, serve } from "./server";
import { io } from "./shared/io";
import {
  named,
  notes,
  resolveNote,
  saveDoubt,
  saveNote,
  savePrereview,
  saveReviewed,
  saveTour,
  tourFor,
} from "./shared/notes";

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
const MAIL = t("export function mail(to: string) {", "  return to", "}", "");

/** A fake build: an index.html and a script, in a folder that also holds a file outside it. */
const build = () =>
  write(scratch(), {
    "dist/index.html": "<!doctype html><p>treefy</p>",
    "dist/app.js": "console.log(1)\n",
    "secret.txt": "TOP SECRET\n",
  });

const servers: { stop(force?: boolean): unknown }[] = [];

afterAll(() => {
  for (const s of servers) {
    s.stop(true);
  }
});

/** Asks the server as a browser would, through node's http, so every header goes as given: fetch sets Host itself. */
const ask = (
  url: string,
  method: string,
  body?: string,
  headers: Record<string, string> = {}
) =>
  new Promise<Response>((done, failed) => {
    const req = request(url, { headers, method }, (res) => {
      const empty = res.statusCode === 204 || method === "HEAD";
      done(
        new Response(empty ? null : (Readable.toWeb(res) as ReadableStream), {
          headers: res.headers as Record<string, string>,
          status: res.statusCode,
        })
      );
    });
    req.on("error", failed);
    req.end(body);
  });

/**
 * Serves a repo, keeping its list of connected repos in `config`, a scratch folder, never the user's, and reading nothing ahead
 * unless `warm`, so each test sees only what it asks for. `get` asks it for a path as a
 * browser on 127.0.0.1 would, with the run's key, unless headers say otherwise, and `send` with another method; a repo's route names the repo it started
 * with, unless the path names a project itself.
 */
const start = async (
  root: string,
  {
    config = scratch(),
    data = scratch(),
    gh,
    pick,
    show,
    launch,
    warm = false,
    quit,
  }: {
    config?: string;
    data?: string;
    gh?: Gh;
    pick?: () => Promise<string | undefined>;
    show?: (url: string) => void;
    launch?: (path: string) => void;
    warm?: boolean;
    quit?: () => void;
  } = {}
) => {
  process.env.XDG_CONFIG_HOME = config;
  process.env.XDG_DATA_HOME = data;
  const server = await serve({
    root,
    port: 0,
    dist: `${build()}/dist`,
    // Never GitHub's CLI for real in a test, as a branch's review asks it for the PR's base: one with no GitHub, unless a test gives its own
    gh:
      gh ??
      (async () => {
        throw new Error("no gh in a test");
      }),
    pick,
    show,
    // Never the OS's opener for real in a test: one that opens nothing, unless a test gives its own
    launch: launch ?? (() => {}),
    warm,
    // Never this process's own end in a test
    quit: quit ?? (() => {}),
  });
  servers.push(server);
  const named = (path: string) =>
    !path.startsWith("/api/") ||
    path.startsWith("/api/projects") ||
    path.includes("project=")
      ? path
      : `${path}${path.includes("?") ? "&" : "?"}project=${encodeURIComponent(basename(root))}`;
  // Each ask carries the run's key, as the app's do, unless headers send another or none
  const send = (
    method: string,
    path: string,
    body?: string,
    headers?: Record<string, string>
  ) =>
    ask(`http://127.0.0.1:${server.port}${named(path)}`, method, body, {
      authorization: `Bearer ${server.key}`,
      ...headers,
    });
  const get = (path: string, headers?: Record<string, string>) =>
    send("GET", path, undefined, headers);
  /** Posts a note as the app does: JSON, unless headers say otherwise. */
  const post = (
    body: unknown,
    headers: Record<string, string> = { "content-type": "application/json" }
  ) =>
    send(
      "POST",
      "/api/notes",
      typeof body === "string" ? body : JSON.stringify(body),
      headers
    );
  /** Connects a folder as the app does: JSON, unless headers say otherwise. */
  const connect = (
    body: unknown,
    headers: Record<string, string> = { "content-type": "application/json" }
  ) =>
    send(
      "POST",
      "/api/projects",
      typeof body === "string" ? body : JSON.stringify(body),
      headers
    );
  return {
    server,
    get,
    send,
    post,
    connect,
    json: async (path: string) => (await get(path)).json(),
  };
};

/** A PR as gh lists it. */
const PR = {
  number: 7,
  title: "Send",
  state: "OPEN",
  isDraft: false,
  baseRefName: "main",
  headRefName: "wt/send",
  createdAt: "2026-11-25T10:00:00Z",
  url: "https://example.com/7",
  additions: 1,
  deletions: 1,
  files: [{ path: "src/job.ts" }],
  body: "",
};

const NOTE: Note = {
  id: "n-1",
  session: "s1",
  entry: "branch:wt/send",
  at: {
    doc: "docs/job.md",
    node: "send it",
    file: "src/job.ts",
    lines: [1, 3],
    symbol: "send",
  },
  text: "Send only **full** batches.",
  created: "2026-11-25T10:00:00.000Z",
};

/** A repo with a branch, a commit on main and an uncommitted change. */
const fixture = () => {
  const dir = repo({ "src/job.ts": JOB, "docs/job.md": DOC });
  branch(dir, "wt/send", { "src/job.ts": SEND });
  commit(dir, { "README.md": "treefy\n" }, "readme");
  write(dir, { "src/job.ts": "on disk\n" });
  return dir;
};

/** Another repo, with a branch of the same name that changes another file. */
const other = (dir = scratch()) => {
  repo({ "src/mail.ts": MAIL }, dir);
  branch(dir, "wt/send", {
    "src/mail.ts": MAIL.replace("return to", "return to.trim()"),
  });
  return dir;
};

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

  test("/api/file: the working tree, or one side of a review, as text", async () => {
    const dir = fixture();
    const { get } = await start(dir);
    const read = async (query: string) => {
      const r = await get(`/api/file?${query}`);
      return [r.status, r.headers.get("content-type"), await r.text()];
    };
    const TEXT = "text/plain; charset=utf-8";
    expect(await read("path=src/job.ts")).toEqual([200, TEXT, "on disk\n"]);
    expect(
      await read("path=src/job.ts&entry=branch:wt/send&side=base")
    ).toEqual([200, TEXT, JOB]);
    expect(
      await read("path=src/job.ts&entry=branch:wt/send&side=head")
    ).toEqual([200, TEXT, SEND]);
    expect(
      await read(
        `path=src/job.ts&entry=${encodeURIComponent(`worktree:${dir}`)}&side=head`
      )
    ).toEqual([200, TEXT, "on disk\n"]);
    expect(await read("path=README.md&entry=branch:wt/send&side=head")).toEqual(
      [404, "application/json", '{"error":"no file README.md"}']
    );
    expect((await get("/api/file?path=src/none.ts")).status).toBe(404);
  });

  test("/api/file: a binary file's bytes never go out, only its size behind the binary mark", async () => {
    const dir = fixture();
    writeFileSync(
      `${dir}/logo.png`,
      Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 1, 2])
    );
    const { get } = await start(dir);
    expect(await (await get("/api/file?path=logo.png")).text()).toBe(
      binaryMark(8)
    );
  });

  test("/api/image: an image's bytes behind the run's key, its own type, nosniff, no script even in an SVG; capped; images only", async () => {
    const dir = fixture();
    const png = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 1, 2]);
    writeFileSync(`${dir}/logo.png`, png);
    writeFileSync(
      `${dir}/mark.svg`,
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>'
    );
    writeFileSync(`${dir}/big.webp`, Buffer.alloc(IMAGE_CAP + 1));
    const { get } = await start(dir);
    const r = await get("/api/image?path=logo.png");
    expect(r.status).toBe(200);
    expect(r.headers.get("content-type")).toBe("image/png");
    expect(r.headers.get("x-content-type-options")).toBe("nosniff");
    expect(r.headers.get("content-security-policy")).toContain(
      "default-src 'none'"
    );
    expect(r.headers.get("content-security-policy")).toContain("sandbox");
    expect(Buffer.from(await r.arrayBuffer())).toEqual(png);
    const s = await get("/api/image?path=mark.svg");
    expect(s.headers.get("content-type")).toBe("image/svg+xml");
    expect(s.headers.get("content-security-policy")).not.toContain(
      "script-src"
    );
    expect(s.headers.get("x-content-type-options")).toBe("nosniff");
    // Its side of a review, as /api/file reads it
    expect(
      (await get("/api/image?path=logo.png&entry=branch:wt/send&side=head"))
        .status
    ).toBe(404);
    expect((await get("/api/image?path=big.webp")).status).toBe(413);
    expect((await get("/api/image?path=src/job.ts")).status).toBe(415);
    expect((await get("/api/image?path=none.png")).status).toBe(404);
    expect((await get("/api/image?path=../logo.png")).status).toBe(400);
    expect(
      (await get("/api/image?path=logo.png", { authorization: "" })).status
    ).toBe(401);
  });

  test("/api/launch: a file of a repo it serves opens in the OS's default app; only JSON, only a real path inside the repo", async () => {
    const dir = fixture();
    const outside = write(scratch(), { "key.txt": "secret\n" });
    symlinkSync(`${outside}/key.txt`, `${dir}/key-link.txt`);
    symlinkSync(outside, `${dir}/out`);
    mkdirSync(`${dir}/docs/pics`, { recursive: true });
    writeFileSync(`${dir}/docs/pics/plan.pdf`, "%PDF-1.7\n");
    symlinkSync(`${dir}/docs/pics/plan.pdf`, `${dir}/plan-link.pdf`);
    const opened: string[] = [];
    const { send } = await start(dir, { launch: (p) => opened.push(p) });
    const launch = (body: unknown, type = "application/json") =>
      send("POST", "/api/launch", JSON.stringify(body), {
        "content-type": type,
      });
    const real = realpathSync(dir);
    expect((await launch({ path: "docs/pics/plan.pdf" })).status).toBe(200);
    // A link that stays inside opens the file it names
    expect((await launch({ path: "plan-link.pdf" })).status).toBe(200);
    expect(opened).toEqual([
      `${real}/docs/pics/plan.pdf`,
      `${real}/docs/pics/plan.pdf`,
    ]);
    // Out of the repo, by a link to a file or a folder, by .., by an absolute path, a folder or no file: refused, nothing opened
    for (const path of [
      "key-link.txt",
      "out/key.txt",
      "../x",
      `${outside}/key.txt`,
      "docs",
      "none.pdf",
    ]) {
      expect((await launch({ path })).status, path).toBeGreaterThanOrEqual(400);
    }
    // A program or a script in the repo is never handed to the OS, which would run it
    writeFileSync(`${dir}/setup.exe`, "MZ\0\0");
    writeFileSync(`${dir}/run.sh`, "#!/bin/sh\n");
    for (const path of ["setup.exe", "run.sh"]) {
      expect((await launch({ path })).status, path).toBe(403);
    }
    expect(
      (await launch({ path: "docs/pics/plan.pdf" }, "text/plain")).status
    ).toBe(415);
    expect((await launch({ path: "docs/pics/plan.pdf", more: 1 })).status).toBe(
      400
    );
    expect(
      (await send("GET", "/api/launch?path=docs/pics/plan.pdf")).status
    ).toBe(404);
    // No key, no open
    expect(
      (
        await send(
          "POST",
          "/api/launch",
          JSON.stringify({ path: "docs/pics/plan.pdf" }),
          {
            "content-type": "application/json",
            authorization: "",
          }
        )
      ).status
    ).toBe(401);
    expect(opened).toHaveLength(2);
  });

  test("/api/launch: a worktree's review opens the file in that worktree's folder", async () => {
    const dir = fixture();
    const wt = `${dir}/worktrees/wt-x`;
    git(dir, "worktree", "add", "-q", "-b", "wt/x", wt);
    writeFileSync(`${wt}/sheet.xlsx`, Buffer.from([0x50, 0x4b, 3, 4, 0]));
    const opened: string[] = [];
    const { send } = await start(dir, { launch: (p) => opened.push(p) });
    const r = await send(
      "POST",
      "/api/launch",
      JSON.stringify({ path: "sheet.xlsx", entry: `worktree:${wt}` }),
      { "content-type": "application/json" }
    );
    expect(r.status).toBe(200);
    expect(opened).toEqual([`${realpathSync(wt)}/sheet.xlsx`]);
  });

  test("/api/log: the commits that changed a path", async () => {
    const dir = fixture();
    const { json } = await start(dir);
    expect(
      (await json("/api/log?path=src/job.ts")).map(
        (c: { subject: string }) => c.subject
      )
    ).toEqual(["base"]);
    expect(
      (await json("/api/log?path=README.md")).map(
        (c: { subject: string }) => c.subject
      )
    ).toEqual(["readme"]);
  });

  test("bad requests: 400 for a missing or unsafe parameter, 404 for what is not there", async () => {
    const dir = fixture();
    const { get } = await start(dir);
    const status = async (path: string) => {
      const r = await get(path);
      const body = await r.json();
      expect(body.error).toBeTypeOf("string");
      return r.status;
    };
    expect(await status("/api/review")).toBe(400);
    expect(await status("/api/review?entry=nope")).toBe(404);
    expect(await status("/api/review?entry=branch:nope")).toBe(404);
    expect(await status("/api/file")).toBe(400);
    expect(await status(`/api/file?path=${encodeURIComponent("../x")}`)).toBe(
      400
    );
    expect(
      await status(`/api/file?path=${encodeURIComponent("src/../../x")}`)
    ).toBe(400);
    expect(
      await status(`/api/file?path=${encodeURIComponent(`${dir}/src/job.ts`)}`)
    ).toBe(400);
    expect(await status("/api/file?path=src/job.ts&entry=branch:wt/send")).toBe(
      400
    );
    expect(
      await status("/api/file?path=src/job.ts&entry=branch:wt/send&side=middle")
    ).toBe(400);
    expect(
      await status("/api/file?path=src/job.ts&entry=branch:nope&side=head")
    ).toBe(404);
    expect(await status("/api/log")).toBe(400);
    expect(await status(`/api/log?path=${encodeURIComponent("../x")}`)).toBe(
      400
    );
    expect(await status("/api/nope")).toBe(404);
    // A repo's route names one it serves
    expect(await status("/api/project?project=")).toBe(400);
    expect(await status("/api/project?project=nope")).toBe(404);
    expect(await status(`/api/file?project=nope&path=src/job.ts`)).toBe(404);
    expect(await status("/api/notes?project=nope&session=s1")).toBe(404);
  });
});

describe("projects", () => {
  test("/api/projects: the repo it started with, then each one connected; every other route names its repo, which keeps its own store, reviews and PRs", async () => {
    const [a, b] = [fixture(), other()];
    const gh: Gh = async (_, cwd) =>
      JSON.stringify([{ ...PR, number: cwd === a ? 7 : 8 }]);
    const { get, send, json, connect } = await start(a, { gh });
    const [na, nb] = [basename(a), basename(b)];
    expect(await json("/api/projects")).toEqual([na]);
    const r = await connect({ path: b });
    expect([r.status, await r.json()]).toEqual([
      200,
      { name: nb, submodules: [] },
    ]);
    expect(await json("/api/projects")).toEqual([na, nb]);
    const p = await json(`/api/project?project=${nb}`);
    expect([p.name, p.entries.map((e: { id: string }) => e.id)]).toEqual([
      nb,
      ["branch:wt/send", `commit:${git(b, "rev-parse", "HEAD").trim()}`],
    ]);
    // One branch's name in both: each repo's own review, and the files read from it
    const files = async (name: string) =>
      (
        await json(`/api/review?project=${name}&entry=branch:wt/send`)
      ).files.map((f: { path: string }) => f.path);
    expect([await files(na), await files(nb)]).toEqual([
      ["src/job.ts"],
      ["src/mail.ts"],
    ]);
    expect(
      await (
        await get(
          `/api/file?project=${nb}&path=src/mail.ts&entry=branch:wt/send&side=base`
        )
      ).text()
    ).toBe(MAIL);
    expect(
      (await json(`/api/log?project=${nb}&path=src/mail.ts`)).map(
        (c: { subject: string }) => c.subject
      )
    ).toEqual(["base"]);
    // Each one's notes in its own store
    expect(
      (
        await send("POST", `/api/notes?project=${nb}`, JSON.stringify(NOTE), {
          "content-type": "application/json",
        })
      ).status
    ).toBe(200);
    expect([
      notes(`${b}/.git/treefy`, "s1"),
      notes(`${a}/.git/treefy`, "s1"),
    ]).toEqual([[NOTE], []]);
    expect([
      await json(`/api/notes?project=${na}&session=s1`),
      await json(`/api/notes?project=${nb}&session=s1`),
    ]).toEqual([[], [NOTE]]);
    // And its own PRs, though the other's were read a moment ago
    const prs = async (name: string) =>
      (await json(`/api/prs?project=${name}`)).prs.map(
        (x: { id: string }) => x.id
      );
    expect([await prs(na), await prs(nb)]).toEqual([["pr:7"], ["pr:8"]]);
  });

  test("POST /api/projects connects the repo whose top folder holds the folder: one served already keeps its name, a submodule stays itself", async () => {
    const a = fixture();
    const top = repo({ "README.md": "workspace\n" });
    git(
      top,
      "submodule",
      "add",
      "-q",
      repo({ "lib.ts": "export const load = () => 1\n", "src/x.ts": "x\n" }),
      "lib"
    );
    git(top, "commit", "-qm", "add lib");
    git(`${top}/lib`, "checkout", "-qb", "wt/load");
    commit(`${top}/lib`, { "lib.ts": "export const load = () => 2\n" }, "load");
    git(`${top}/lib`, "checkout", "-q", "main");
    const { json, connect } = await start(a);
    const name = async (path: string) =>
      (await (await connect({ path })).json()).name;
    expect(await name(`${top}/lib/src`)).toBe("lib");
    expect(await name(`${top}/lib`)).toBe("lib");
    expect(await name(`${a}/src`)).toBe(basename(a));
    expect(await json("/api/projects")).toEqual([basename(a), "lib"]);
    // Its own branches, reviewed as a repo of its own, not as a part of its workspace
    expect(
      (await json("/api/project?project=lib")).entries.map(
        (e: { id: string }) => e.id
      )
    ).toContain("branch:wt/load");
    const r = await json("/api/review?project=lib&entry=branch:wt/load");
    expect([
      r.repos.map((x: { path: string }) => x.path),
      r.files.map((f: { path: string }) => f.path),
    ]).toEqual([[""], ["lib.ts"]]);
  });

  test("POST /api/projects names the submodules checked out in the repo it connects, to connect as repos of their own; none not checked out, connected, or outside it", async () => {
    const a = fixture();
    const top = repo({ "README.md": "workspace\n" });
    for (const at of ["lib", "vendor/ui", "docs/site"]) {
      git(
        top,
        "-c",
        "protocol.file.allow=always",
        "submodule",
        "add",
        "-q",
        repo({ "x.ts": `export const x = "${at}"\n` }),
        at
      );
    }
    git(top, "commit", "-qm", "add three");
    // One not checked out, as a clone without --recurse-submodules leaves it
    git(top, "submodule", "deinit", "-q", "-f", "docs/site");
    // And a .gitmodules path that leaves the repo is never offered
    write(top, {
      ".gitmodules": `${readFileSync(`${top}/.gitmodules`, "utf-8")}[submodule "out"]\n\tpath = ../out\n\turl = ./out\n`,
    });
    const { connect } = await start(a);
    const answer = async (path: string) => (await connect({ path })).json();
    expect(await answer(top)).toEqual({
      name: basename(top),
      submodules: [
        { path: "lib", folder: `${top}/lib` },
        { path: "vendor/ui", folder: `${top}/vendor/ui` },
      ],
    });
    expect(await answer(`${top}/lib`)).toEqual({
      name: "lib",
      submodules: [],
    });
    // Connected since: no longer offered
    expect((await answer(top)).submodules).toEqual([
      { path: "vendor/ui", folder: `${top}/vendor/ui` },
    ]);
    expect((await answer(a)).submodules).toEqual([]);
  });

  test("POST /api/projects takes a folder's absolute path as JSON: anything else, a folder in no repo, or another site's request is refused, and nothing is connected", async () => {
    const [a, b, none] = [fixture(), other(), scratch()];
    const config = scratch();
    const { json, connect } = await start(a, { config });
    const refused = async (body: unknown, headers?: Record<string, string>) => {
      const r = await connect(body, headers);
      return [r.status, (await r.json()).error];
    };
    expect(
      (await refused({ path: b }, { "content-type": "text/plain" }))[0]
    ).toBe(415);
    expect((await refused({ path: b }, {}))[0]).toBe(415);
    for (const body of [
      '{"path":',
      "[]",
      '"x"',
      "null",
      {},
      { path: 7 },
      { path: b, more: 1 },
    ]) {
      expect([body, (await refused(body))[0]]).toEqual([body, 400]);
    }
    expect(await refused({ path: "src" })).toEqual([
      400,
      "src is not an absolute path or a GitHub link",
    ]);
    expect(await refused({ path: none })).toEqual([
      400,
      `${none} is not a folder in a git repo`,
    ]);
    expect(await refused({ path: `${b}/nope` })).toEqual([
      400,
      `${b}/nope is not a folder in a git repo`,
    ]);
    expect(await refused({ path: `${b}/src/mail.ts` })).toEqual([
      400,
      `${b}/src/mail.ts is not a folder in a git repo`,
    ]);
    expect(
      (
        await refused(
          { path: b },
          { "content-type": "application/json", "Sec-Fetch-Site": "cross-site" }
        )
      )[0]
    ).toBe(403);
    expect(
      (
        await refused(
          { path: b },
          { "content-type": "application/json", Host: "evil.example" }
        )
      )[0]
    ).toBe(403);
    expect(await json("/api/projects")).toEqual([basename(a)]);
    expect(existsSync(`${config}/treefy/repos.json`)).toBe(false);
  });

  test("DELETE /api/projects?name= disconnects a repo connected, never the one it started with", async () => {
    const [a, b] = [fixture(), other()];
    const config = scratch();
    const { get, send, json, connect } = await start(a, { config });
    const nb = (await (await connect({ path: b })).json()).name;
    expect(
      (await send("DELETE", `/api/projects?name=${basename(a)}`)).status
    ).toBe(400);
    expect((await send("DELETE", "/api/projects?name=nope")).status).toBe(404);
    expect(
      (
        await send("DELETE", `/api/projects?name=${nb}`, undefined, {
          "Sec-Fetch-Site": "cross-site",
        })
      ).status
    ).toBe(403);
    expect(await json("/api/projects")).toEqual([basename(a), nb]);
    const r = await send("DELETE", `/api/projects?name=${nb}`);
    expect([r.status, await r.text()]).toEqual([204, ""]);
    expect(await json("/api/projects")).toEqual([basename(a)]);
    expect((await get(`/api/project?project=${nb}`)).status).toBe(404);
    expect(
      JSON.parse(readFileSync(`${config}/treefy/repos.json`, "utf-8"))
    ).toEqual([]);
  });

  test("the list is kept outside any repo, written whole to $XDG_CONFIG_HOME/treefy/repos.json; the next server serves it, a folder gone skipped", async () => {
    const [a, b, c] = [fixture(), other(), other()];
    const config = scratch();
    const first = await start(a, { config });
    for (const path of [b, c, a, b]) {
      expect((await first.connect({ path })).status).toBe(200);
    }
    // The one it started with isn't listed: it's served wherever treefy app starts
    expect(
      JSON.parse(readFileSync(`${config}/treefy/repos.json`, "utf-8"))
    ).toEqual([b, c]);
    expect(readdirSync(`${config}/treefy`)).toEqual(["keys", "repos.json"]);
    rmSync(c, { recursive: true, force: true });
    expect(await (await start(a, { config })).json("/api/projects")).toEqual([
      basename(a),
      basename(b),
    ]);
    expect(await (await start(b, { config })).json("/api/projects")).toEqual([
      basename(b),
    ]);
    expect(
      JSON.parse(readFileSync(`${config}/treefy/repos.json`, "utf-8"))
    ).toEqual([b, c]);
  });

  test("POST /api/projects takes a GitHub link too: its repo cloned once by gh into $XDG_DATA_HOME/treefy/repos, then connected as any folder", async () => {
    const [a, data] = [fixture(), scratch()];
    const asked: string[][] = [];
    const gh: Gh = async (args) => {
      asked.push(args);
      if (args[0] === "repo" && args[1] === "clone") {
        if (args[2] === "shop/gone") {
          throw new Error("GraphQL: Could not resolve to a Repository");
        }
        mkdirSync(args[3]!, { recursive: true });
        repo({ "README.md": "shop\n" }, args[3]);
      }
      return "";
    };
    const { json, connect } = await start(a, { data, gh });
    const name = async (path: string) => {
      const r = await connect({ path });
      const j = await r.json();
      return [r.status, j.name ?? j.error];
    };
    expect(await name("https://github.com/shop/cart")).toEqual([200, "cart"]);
    expect(await name("github.com/shop/cart.git")).toEqual([200, "cart"]);
    expect(await name("https://github.com/shop/cart/pull/7")).toEqual([
      200,
      "cart",
    ]);
    expect(asked).toEqual([
      ["repo", "clone", "shop/cart", `${data}/treefy/repos/shop/cart`],
    ]);
    expect(await json("/api/projects")).toEqual([basename(a), "cart"]);
    const r = await connect({ path: "https://github.com/shop/gone" });
    expect([r.status, (await r.json()).error]).toEqual([
      400,
      "shop/gone couldn't be cloned: GraphQL: Could not resolve to a Repository",
    ]);
    expect(existsSync(`${data}/treefy/repos/shop/gone`)).toBe(false);
    for (const path of [
      "https://github.com/../x",
      "https://github.com/shop/..",
      "https://gitlab.com/shop/cart",
    ]) {
      expect((await connect({ path })).status).toBe(400);
    }
    expect(asked).toHaveLength(2);
  });

  test("two connects of one GitHub link at once clone it once: the second waits for the first, and connects what it cloned", async () => {
    let [clones, cloned] = [0, false];
    const gh: Gh = async (args) => {
      if (args[0] === "repo" && args[1] === "clone") {
        clones++;
        // Its .git made at once, its files still coming
        mkdirSync(args[3]!, { recursive: true });
        repo({ "README.md": "shop\n" }, args[3]);
        await sleep(300);
        cloned = true;
      }
      return "";
    };
    const { connect } = await start(fixture(), { gh });
    const answers = await Promise.all(
      [1, 2].map(async () => {
        const r = await connect({ path: "https://github.com/shop/cart" });
        return [r.status, (await r.json()).name, cloned];
      })
    );
    expect([clones, answers]).toEqual([
      1,
      [
        [200, "cart", true],
        [200, "cart", true],
      ],
    ]);
  });

  test("POST /api/pick opens the OS's folder dialog: the folder picked, null when it was closed, 501 with no dialog; JSON only", async () => {
    const answers: (string | undefined | Error)[] = [
      "/home/you/shop",
      undefined,
      new Error("no folder dialog here"),
    ];
    const pick = async () => {
      const a = answers.shift();
      if (a instanceof Error) {
        throw a;
      }
      return a;
    };
    const { send } = await start(fixture(), { pick });
    const ask = (
      headers: Record<string, string> = { "content-type": "application/json" }
    ) => send("POST", "/api/pick", "{}", headers);
    expect((await ask({})).status).toBe(415);
    expect(await (await ask()).json()).toEqual({ path: "/home/you/shop" });
    expect(await (await ask()).json()).toEqual({ path: null });
    const r = await ask();
    expect([r.status, (await r.json()).error]).toEqual([
      501,
      "no folder dialog here: run treefy app in the repo's folder, which connects it",
    ]);
    expect(
      (
        await ask({
          "content-type": "application/json",
          "Sec-Fetch-Site": "cross-site",
        })
      ).status
    ).toBe(403);
  });

  test("POST /api/open shows the app in a window of its own, at a project and a route, through the opener page: never the key; a project it serves, a route as the app writes one; JSON only", async () => {
    const shown: string[] = [];
    const root = fixture();
    const { send, server } = await start(root, {
      show: (url) => void shown.push(url),
    });
    const open = (
      body: unknown,
      headers: Record<string, string> = { "content-type": "application/json" }
    ) => send("POST", "/api/open", JSON.stringify(body), headers);
    const page = pathToFileURL(server.opener).href;
    const name = basename(root);
    expect((await open({}, {})).status).toBe(415);
    expect((await open({})).status).toBe(204);
    expect(
      (await open({ project: name, route: "review?entry=branch%3Afix" })).status
    ).toBe(204);
    expect(shown).toEqual([
      page,
      `${page}?project=${encodeURIComponent(name)}#review?entry=branch%3Afix`,
    ]);
    const no = await open({ project: "nope" });
    expect([no.status, (await no.json()).error]).toEqual([
      404,
      "no project nope",
    ]);
    for (const route of ["review entry", "#review", "../x", 7]) {
      expect((await open({ route })).status).toBe(400);
    }
    expect(
      (
        await open(
          {},
          { "content-type": "application/json", "Sec-Fetch-Site": "cross-site" }
        )
      ).status
    ).toBe(403);
    expect(shown).toHaveLength(2);
    expect(shown.join(" ")).not.toContain(server.key);
  });

  test("POST /api/draw keeps a tree's text for the run, the newest 50, and gives its id, one id for one text; GET /api/draw gives it back; JSON only, a tree, at most 1 MB", async () => {
    const { send } = await start(fixture());
    const draw = (
      body: unknown,
      headers: Record<string, string> = { "content-type": "application/json" }
    ) => send("POST", "/api/draw", JSON.stringify(body), headers);
    const tree = t("```tree Why uploads retry", "Root", "└── a", "```");
    const { id } = await (await draw({ text: tree })).json();
    expect(id).toMatch(/^[\w-]{16}$/);
    expect(await (await draw({ text: tree })).json()).toEqual({ id });
    expect(await (await send("GET", `/api/draw?id=${id}`)).json()).toEqual({
      text: tree,
    });
    const gone = await send("GET", "/api/draw?id=nope");
    expect([gone.status, (await gone.json()).error]).toEqual([
      404,
      "no tree nope: treefy keeps a tree only while it runs",
    ]);
    expect((await draw({ text: tree }, {})).status).toBe(415);
    for (const body of [{ text: "just words" }, { text: 7 }, {}]) {
      expect((await draw(body)).status).toBe(400);
    }
    expect(
      (await draw({ text: `${tree}\n${"x".repeat(1024 * 1024)}` })).status
    ).toBe(413);
    expect(
      (
        await send("GET", `/api/draw?id=${id}`, undefined, {
          authorization: "",
        })
      ).status
    ).toBe(401);
    // The newest 50: the first one drawn again moved to the end, so the 51st after it pushes out the next oldest
    const ids: string[] = [];
    for (let i = 0; i < 50; i++) {
      ids.push(
        (await (await draw({ text: t(`Root ${i}`, "└── a") })).json()).id
      );
    }
    expect((await send("GET", `/api/draw?id=${id}`)).status).toBe(404);
    expect((await send("GET", `/api/draw?id=${ids[0]}`)).status).toBe(200);
  });

  test("the opener page sends the browser on with the key, and the project and route it was opened with", async () => {
    const { server } = await start(fixture());
    const script = /<script>([^<]*)<\/script>/.exec(
      readFileSync(server.opener, "utf-8")
    )![1]!;
    const went = (search: string, hash: string) => {
      let to = "";
      runInNewContext(script, {
        location: { hash, replace: (url: string) => (to = url), search },
      });
      return to;
    };
    expect(went("", "")).toBe(`${server.url}?key=${server.key}`);
    expect(went("?project=shop", "#review?entry=branch%3Afix")).toBe(
      `${server.url}?key=${server.key}&project=shop#review?entry=branch%3Afix`
    );
  });

  test("started with no repo, as from a menu outside one, it serves the repos connected before, or none until one is connected", async () => {
    const config = scratch();
    process.env.XDG_CONFIG_HOME = config;
    process.env.XDG_DATA_HOME = scratch();
    const server = await serve({
      port: 0,
      dist: `${build()}/dist`,
      warm: false,
    });
    servers.push(server);
    const send = (method: string, path: string, body?: unknown) =>
      ask(
        `http://127.0.0.1:${server.port}${path}`,
        method,
        body === undefined ? undefined : JSON.stringify(body),
        {
          authorization: `Bearer ${server.key}`,
          ...(body !== undefined && { "content-type": "application/json" }),
        }
      );
    expect(await (await send("GET", "/api/projects")).json()).toEqual([]);
    const dir = fixture();
    expect(
      await (await send("POST", "/api/projects", { path: dir })).json()
    ).toEqual({
      name: basename(dir),
      submodules: [],
    });
    expect(await (await send("GET", "/api/projects")).json()).toEqual([
      basename(dir),
    ]);
    // Kept for the next start, and with no repo started with, it can be disconnected too
    expect(
      JSON.parse(readFileSync(`${config}/treefy/repos.json`, "utf-8"))
    ).toEqual([dir]);
    expect(
      (await send("DELETE", `/api/projects?name=${basename(dir)}`)).status
    ).toBe(204);
  });

  test("two repos of one name are told apart", async () => {
    const [a, b] = [`${scratch()}/app`, `${scratch()}/app`];
    mkdirSync(a);
    mkdirSync(b);
    repo({ "src/job.ts": JOB }, a);
    other(b);
    const { json, connect } = await start(a);
    expect(await (await connect({ path: b })).json()).toEqual({
      name: "app-2",
      submodules: [],
    });
    expect(await json("/api/projects")).toEqual(["app", "app-2"]);
    const p = await json("/api/project?project=app-2");
    expect([p.name, p.head.rev]).toEqual([
      "app-2",
      git(b, "rev-parse", "HEAD").trim(),
    ]);
  });
});

describe("its version, and stepping aside", () => {
  const cli = JSON.parse(
    readFileSync(`${import.meta.dirname}/../cli/package.json`, "utf-8")
  ) as { version: string };

  test("/api/version: the version of treefy it is, @treefy/cli's, and the repo it started with, which can't be disconnected", async () => {
    const { json } = await start(fixture());
    const [first] = (await json("/api/projects")) as string[];
    expect(await json("/api/version")).toEqual({
      version: cli.version,
      started: first,
    });
  });

  test("POST /api/quit, JSON only, with the run's key: it answers, then stops listening and ends, its key file gone", async () => {
    let ended = 0;
    const config = scratch();
    const { server, send } = await start(fixture(), {
      config,
      quit: () => ended++,
    });
    expect((await send("POST", "/api/quit", "{}")).status).toBe(415);
    expect(
      (await send("POST", "/api/quit", "{}", { authorization: "" })).status
    ).toBe(401);
    const r = await send("POST", "/api/quit", "{}", {
      "content-type": "application/json",
    });
    expect(r.status).toBe(204);
    await sleep(100);
    expect(ended).toBe(1);
    expect(existsSync(`${config}/treefy/keys/${server.port}`)).toBe(false);
    await expect(
      ask(`http://127.0.0.1:${server.port}/api/version`, "GET")
    ).rejects.toThrow();
  });
});

describe("notes and tours", () => {
  test("/api/notes: GET lists a session's notes oldest first, POST creates or replaces one by id, DELETE removes one", async () => {
    const dir = fixture();
    const { post, send, json } = await start(dir);
    const list = (session: string) => json(`/api/notes?session=${session}`);
    expect(await list("s1")).toEqual([]);
    // Later than NOTE, though its date's text sorts first; a note may name no change, and point at nothing
    const late = {
      ...NOTE,
      id: "late",
      created: "2026-11-25T09:30:00-01:00",
      at: {},
      entry: undefined,
    };
    const other = {
      ...NOTE,
      id: "other",
      session: "s2",
      created: "2026-11-25T10:15:00.000Z",
    };
    for (const n of [NOTE, late, other]) {
      const r = await post(n);
      expect([r.status, await r.json()]).toEqual([
        200,
        JSON.parse(JSON.stringify(n)),
      ]);
    }
    expect((await list("s1")).map((n: Note) => n.id)).toEqual(["n-1", "late"]);
    expect(await list("s2")).toEqual([other]);
    // Resolved: the same id, replaced whole
    const done = {
      ...NOTE,
      resolved: "2026-11-25T12:00:00.000Z",
      reply: "Done: `send` returns early.",
    };
    expect((await post(done)).status).toBe(200);
    expect((await list("s1")).map((n: Note) => n.id)).toEqual(["n-1", "late"]);
    expect((await list("s1"))[0]).toEqual(done);
    // Kept in the store of the outermost repo around the root, where the CLI reads them
    expect(notes(`${dir}/.git/treefy`, "s1").map((n) => n.id)).toEqual([
      "n-1",
      "late",
    ]);
    const gone = await send("DELETE", "/api/notes?id=late");
    expect([gone.status, await gone.text()]).toEqual([204, ""]);
    expect((await send("DELETE", "/api/notes?id=late")).status).toBe(404);
    expect(await list("s1")).toEqual([done]);
    expect((await send("GET", "/api/notes?session=..%2Fx")).status).toBe(400);
  });

  test("POST /api/notes/resolve resolves a note, or opens it again, under its file's lock: the agent's reply written meanwhile stays, the app's own words go with its undo", async () => {
    const dir = fixture();
    const { post, send, json } = await start(dir);
    const resolve = async (body: unknown) => {
      const r = await send(
        "POST",
        "/api/notes/resolve",
        typeof body === "string" ? body : JSON.stringify(body),
        { "content-type": "application/json" }
      );
      return [r.status, await r.json()];
    };
    const store = `${dir}/.git/treefy`;
    await post(NOTE);
    // The agent answers while the page still shows the note open; the page's Mark resolved keeps that answer
    resolveNote(store, NOTE.id, "Done: full batches only.");
    const [, agent] = await resolve({ id: NOTE.id, resolved: true });
    expect(agent).toMatchObject({ reply: "Done: full batches only." });
    expect(await resolve({ id: NOTE.id, resolved: false })).toEqual([
      200,
      { ...NOTE, reply: "Done: full batches only." },
    ]);
    // A suggestion applied, then taken back: the app's words with it
    const words = "Applied in the worktree from the treefy app.";
    await post({ ...NOTE, id: "n-2" });
    expect(
      (await resolve({ id: "n-2", resolved: true, reply: words }))[1]
    ).toMatchObject({ reply: words, resolved: expect.any(String) });
    expect(await resolve({ id: "n-2", resolved: false, reply: words })).toEqual(
      [200, { ...NOTE, id: "n-2" }]
    );
    expect(await json("/api/notes?session=s1")).toEqual([
      { ...NOTE, reply: "Done: full batches only." },
      { ...NOTE, id: "n-2" },
    ]);
    for (const bad of [
      "{",
      { id: NOTE.id },
      { id: NOTE.id, resolved: "yes" },
      { id: NOTE.id, resolved: true, reply: 7 },
      { id: NOTE.id, resolved: true, more: 1 },
    ]) {
      expect([bad, (await resolve(bad))[0]]).toEqual([bad, 400]);
    }
    expect((await resolve({ id: "nope", resolved: true }))[0]).toBe(404);
  });

  test("/api/sessions: every review session with its counts, and the active one; PUT /api/sessions/active points the agent at another", async () => {
    const dir = fixture();
    const { post, send, json } = await start(dir);
    expect(await json("/api/sessions")).toEqual({ active: null, sessions: [] });
    await post(NOTE);
    await post({
      ...NOTE,
      id: "n-2",
      session: "s2",
      created: "2026-11-25T11:00:00.000Z",
      text: "Why 50?",
    });
    expect(await json("/api/sessions")).toEqual({
      active: "s2",
      sessions: [
        {
          id: "s2",
          started: "2026-11-25T11:00:00.000Z",
          title: "Why 50?",
          notes: 1,
          open: 1,
        },
        {
          id: "s1",
          started: "2026-11-25T10:00:00.000Z",
          title: "Send only **full** batches.",
          notes: 1,
          open: 1,
        },
      ],
    });
    const put = (
      body: string,
      headers: Record<string, string> = { "content-type": "application/json" }
    ) => send("PUT", "/api/sessions/active", body, headers);
    const r = await put(JSON.stringify({ id: "s1" }));
    expect([r.status, await r.json()]).toEqual([200, { active: "s1" }]);
    expect((await json("/api/sessions")).active).toBe("s1");
    expect(
      (
        await put(JSON.stringify({ id: "s1" }), {
          "content-type": "text/plain",
        })
      ).status
    ).toBe(415);
    for (const bad of [
      '{"id":"../x"}',
      '{"id":7}',
      "{}",
      '"s1"',
      '{"id":"s1","more":1}',
    ]) {
      expect([bad, (await put(bad)).status]).toEqual([bad, 400]);
    }
    expect(
      (
        await put(JSON.stringify({ id: "s3" }), {
          "content-type": "application/json",
          "Sec-Fetch-Site": "cross-site",
        })
      ).status
    ).toBe(403);
    expect((await json("/api/sessions")).active).toBe("s1");
  });

  test("POST /api/notes takes only a note as JSON: anything else is refused and nothing is saved", async () => {
    const dir = fixture();
    const { post, json } = await start(dir);
    const status = async (body: unknown, headers?: Record<string, string>) => {
      const r = await post(body, headers);
      expect((await r.json()).error).toBeTypeOf("string");
      return r.status;
    };
    expect(await status(NOTE, { "content-type": "text/plain" })).toBe(415);
    expect(await status(NOTE, {})).toBe(415);
    const bad: unknown[] = [
      '{"id":',
      "[]",
      '"note"',
      "null",
      { ...NOTE, extra: 1 },
      { ...NOTE, at: { ...NOTE.at, color: "red" } },
      ...["", "a b", "x".repeat(65), "../x", 7].map((id) => ({ ...NOTE, id })),
      { ...NOTE, id: undefined },
      ...["", "a b", "x".repeat(65), "../x", 7, undefined].map((session) => ({
        ...NOTE,
        session,
      })),
      ...["", "x".repeat(513), 7].map((entry) => ({ ...NOTE, entry })),
      ...["x".repeat(20_001), 7, undefined].map((text) => ({ ...NOTE, text })),
      ...[
        undefined,
        "docs/job.md",
        [],
        { doc: 7 },
        { node: ["send it"] },
        { doc: "../x.md" },
        { file: "/etc/passwd" },
        { file: "src/../../x" },
        { file: "" },
        { pr: "12" },
        { pr: "pr:x" },
        { pr: 7 },
      ].map((at) => ({ ...NOTE, at })),
      ...[[0, 1], [3, 2], [1], [1, 2, 3], [1.5, 2], "1-2", ["1", "2"]].map(
        (lines) => ({ ...NOTE, at: { file: "src/job.ts", lines } })
      ),
      ...[
        "yesterday",
        "2026-13-45T10:00:00Z",
        "2026-11-25",
        1_764_064_800_000,
        undefined,
      ].map((created) => ({ ...NOTE, created })),
      { ...NOTE, resolved: "now" },
      { ...NOTE, reply: 7 },
      { ...NOTE, reply: "x".repeat(20_001) },
      { ...NOTE, at: { file: "src/job.ts", quote: "x".repeat(20_001) } },
      { ...NOTE, refs: {} },
      { ...NOTE, refs: [{ file: "../x" }] },
      { ...NOTE, refs: [{ color: "red" }] },
      {
        ...NOTE,
        refs: Array.from({ length: 21 }, () => ({ file: "src/job.ts" })),
      },
      ...["urgent", "", 7, null].map((kind) => ({ ...NOTE, kind })),
      { ...NOTE, suggest: { from: "a", to: "b" }, at: { file: "src/job.ts" } },
      {
        ...NOTE,
        suggest: { from: "a" },
        at: { file: "src/job.ts", lines: [1, 1] },
      },
      {
        ...NOTE,
        suggest: { from: "a", to: "b", more: 1 },
        at: { file: "src/job.ts", lines: [1, 1] },
      },
      {
        ...NOTE,
        suggest: { from: "a", to: "x".repeat(20_001) },
        at: { file: "src/job.ts", lines: [1, 1] },
      },
      { ...NOTE, suggest: "b", at: { file: "src/job.ts", lines: [1, 1] } },
      // Where in the app it was written: a view it knows, each of its picks of its type and in its bounds, and its words
      ...[
        "review",
        [],
        { view: "review" },
        { view: "draw", label: "Draw" },
        { view: "review", label: "Review", color: "red" },
        { view: "review", label: "x".repeat(201) },
        { view: "review", label: 7 },
        { view: "review", entry: "", label: "Review" },
        { view: "review", entry: "x".repeat(513), label: "Review" },
        { view: "review", mode: "grid", label: "Review" },
        { view: "review", doc: "../x.md", label: "Review" },
        { view: "files", file: "/etc/passwd", label: "Files" },
        { view: "review", node: 7, label: "Review" },
        { view: "review", hunk: -2, label: "Review" },
        { view: "review", hunk: 1.5, label: "Review" },
        { view: "files", side: "left", label: "Files" },
        { view: "files", line: 0, label: "Files" },
        { view: "files", to: "48", label: "Files" },
        { view: "wizard", step: -1, label: "Wizard" },
        { view: "prs", pr: "12", label: "PRs" },
        { view: "tour", tour: "x".repeat(101), step: 0, label: "Tour" },
      ].flatMap((from) => [
        { ...NOTE, from },
        { ...NOTE, at: { file: "src/job.ts", from } },
        { ...NOTE, refs: [{ doc: "docs/job.md", from }] },
      ]),
    ];
    for (const body of bad) {
      expect([body, await status(body)]).toEqual([body, 400]);
    }
    expect(await json("/api/notes?session=s1")).toEqual([]);
    expect(notes(`${dir}/.git/treefy`, "s1")).toEqual([]);
    // The shortest note: no anchor, no words; a note on a PR, or on a branch with none
    expect((await post({ ...NOTE, at: {}, text: "" })).status).toBe(200);
    expect(
      (await post({ ...NOTE, id: "n-pr", at: { pr: "pr:12" } })).status
    ).toBe(200);
    // More places than one, each with the words picked there
    expect(
      (
        await post({
          ...NOTE,
          id: "n-refs",
          at: {
            file: "src/job.ts",
            lines: [1, 2],
            quote: "export function send",
          },
          refs: [
            { doc: "docs/job.md", node: "send it" },
            { pr: "pr:7", quote: "the PR" },
          ],
        })
      ).status
    ).toBe(200);
    expect(
      (await post({ ...NOTE, id: "n-br", at: { pr: "branch:wt/send" } })).status
    ).toBe(200);
    // A disposition: a must-fix, a question or an FYI
    for (const kind of ["must-fix", "question", "fyi", "btw"]) {
      expect((await post({ ...NOTE, id: `n-${kind}`, kind })).status).toBe(200);
    }
    // A suggestion: the lines it names as they read, and as they should
    expect(
      (
        await post({
          ...NOTE,
          id: "n-sug",
          at: { file: "src/job.ts", lines: [2, 2] },
          suggest: {
            from: "  return batch.length",
            to: "  return batch.length > 0",
          },
        })
      ).status
    ).toBe(200);
    // Where in the app it was written, and each of its places: kept as sent, for the app to go back there
    const placed = {
      ...NOTE,
      id: "n-from",
      at: {
        file: "src/job.ts",
        lines: [37, 48] as [number, number],
        from: {
          view: "review" as const,
          entry: "branch:wt/send",
          mode: "split" as const,
          doc: "docs/job.md",
          node: "0.1",
          file: "src/job.ts",
          hunk: 0,
          commits: "a1..b2",
          label: "Review › send it › job.ts 37–48",
        },
      },
      refs: [
        {
          doc: "docs/job.md",
          node: "send it",
          from: {
            view: "wizard" as const,
            entry: "branch:wt/send",
            step: 2,
            label: "Wizard › step 3",
          },
        },
        {
          file: "src/job.ts",
          from: {
            view: "files" as const,
            entry: "branch:wt/send",
            file: "src/job.ts",
            side: "head" as const,
            line: 37,
            to: 48,
            symbol: "send",
            label: "Files › job.ts 37–48",
          },
        },
        {
          pr: "pr:7",
          from: { view: "prs" as const, pr: "pr:7", label: "PRs › #7" },
        },
        {
          doc: "docs/job.md",
          from: {
            view: "tour" as const,
            tour: "The app",
            step: 4,
            label: "Tour › The app › step 5",
          },
        },
      ],
      from: {
        view: "docs" as const,
        doc: "docs/job.md",
        node: "0",
        label: "Docs › job",
      },
    };
    expect((await post(placed)).status).toBe(200);
    expect(
      (await json("/api/notes?session=s1")).find((n: Note) => n.id === "n-from")
    ).toEqual(placed);
    expect(
      (
        await post({
          ...NOTE,
          id: "n-over",
          from: { view: "overview", label: "Overview" },
        })
      ).status
    ).toBe(200);
  });

  test("/api/prs: the PRs gh lists and the branches with none; /api/links: the connections drawn between them, JSON only", async () => {
    const { send, json } = await start(fixture(), {
      gh: async () => JSON.stringify([PR]),
    });
    const g = await json("/api/prs");
    expect([
      g.base,
      g.source,
      g.prs.map((p: { id: string; entry?: string }) => [p.id, p.entry]),
    ]).toEqual(["main", "github", [["pr:7", "branch:wt/send"]]]);
    expect(await json("/api/links")).toEqual([]);
    const post = (body: string, type = "application/json") =>
      send("POST", "/api/links", body, { "content-type": type });
    expect([
      (
        await post(
          JSON.stringify({ from: "pr:7", to: "branch:x", note: "same rules" })
        )
      ).status,
    ]).toEqual([200]);
    expect(
      (await post(JSON.stringify({ from: "pr:7", to: "pr:8" }), "text/plain"))
        .status
    ).toBe(415);
    for (const bad of [
      "{}",
      '{"from":"pr:7"}',
      '{"from":"pr:7","to":"x:1"}',
      '{"from":"pr:7","to":"pr:7"}',
      '{"from":"pr:7","to":"pr:8","more":1}',
      `{"from":"pr:7","to":"pr:8","note":"${"x".repeat(501)}"}`,
    ]) {
      expect([bad, (await post(bad)).status]).toEqual([bad, 400]);
    }
    expect(await json("/api/links")).toEqual([
      { from: "pr:7", to: "branch:x", note: "same rules" },
    ]);
    expect(
      (await send("DELETE", "/api/links?from=pr%3A7&to=branch%3Ax")).status
    ).toBe(204);
    expect(
      (await send("DELETE", "/api/links?from=pr%3A7&to=branch%3Ax")).status
    ).toBe(404);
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

  test("/api/tour: the tour the store holds for an entry, else 404", async () => {
    const dir = fixture();
    const { get, json } = await start(dir);
    const tour: Tour = {
      entry: "branch:wt/send",
      title: "Send only full batches",
      intro: "Why.",
      steps: [
        {
          title: "send it",
          at: { doc: "docs/job.md", node: "send it" },
          text: "Check the guard.",
        },
      ],
      written: "2026-11-25T10:00:00.000Z",
    };
    const none = await get("/api/tour?entry=branch%3Awt%2Fsend");
    expect([none.status, (await none.json()).error]).toEqual([
      404,
      "no tour for branch:wt/send",
    ]);
    saveTour(`${dir}/.git/treefy`, tour);
    expect(await json("/api/tour?entry=branch%3Awt%2Fsend")).toEqual(tour);
    expect((await get("/api/tour?entry=branch%3Aother")).status).toBe(404);
  });

  test("/api/prereview: the pre-review the store holds for an entry, else 404; /api/doubts: every doubt the store holds", async () => {
    const dir = fixture();
    const { get, json } = await start(dir);
    const pre: Tour = {
      entry: "branch:wt/send",
      title: "Fine but for the guard",
      steps: [
        {
          title: "The guard",
          call: "✗",
          at: { doc: "docs/job.md", node: "send it" },
          text: "A batch of one is sent.",
        },
      ],
      written: "2026-11-25T10:00:00.000Z",
    };
    const none = await get("/api/prereview?entry=branch%3Awt%2Fsend");
    expect([none.status, (await none.json()).error]).toEqual([
      404,
      "no pre-review for branch:wt/send",
    ]);
    savePrereview(`${dir}/.git/treefy`, pre);
    expect(await json("/api/prereview?entry=branch%3Awt%2Fsend")).toEqual(pre);
    expect(await json("/api/doubts")).toEqual([]);
    const doubt: Doubt = {
      id: "d1",
      file: "src/job.ts",
      line: 2,
      lines: ["  return batch.length > 0"],
      why: "A guess.",
      created: "2026-11-25T10:00:00.000Z",
    };
    saveDoubt(`${dir}/.git/treefy`, doubt);
    expect(await json("/api/doubts")).toEqual([doubt]);
  });

  test("other methods on the API are refused", async () => {
    const { send } = await start(fixture());
    expect(
      (
        await send("POST", "/api/project", "{}", {
          "content-type": "application/json",
        })
      ).status
    ).toBe(404);
    expect(
      (
        await send("PUT", "/api/notes", JSON.stringify(NOTE), {
          "content-type": "application/json",
        })
      ).status
    ).toBe(404);
    expect((await send("DELETE", "/api/tour?entry=x")).status).toBe(404);
  });
});

describe("linked repos", () => {
  const PAY = t("# Pay", "", "```tree", "Pay", "└── charge it", "```", "");

  test("/api/linked: GET gives the repos linked to the project and the folders at its top; POST links one by its name and path, as JSON; DELETE unlinks one; kept in the store's linked.json", async () => {
    const dir = fixture();
    const billing = repo({ "docs/pay.md": PAY });
    const { send, json } = await start(dir);
    const folders = ["docs", "src"];
    const dismissed: string[] = [];
    expect(await json("/api/linked")).toEqual({
      repos: {},
      folders,
      dismissed,
    });
    const link = (body: string, type = "application/json") =>
      send("POST", "/api/linked", body, { "content-type": type });
    const ok = await link(JSON.stringify({ name: "billing", path: billing }));
    expect([ok.status, await ok.json()]).toEqual([
      200,
      { repos: { billing }, folders, dismissed },
    ]);
    expect(await json("/api/linked")).toEqual({
      repos: { billing },
      folders,
      dismissed,
    });
    expect(
      JSON.parse(readFileSync(`${dir}/.git/treefy/linked.json`, "utf-8"))
    ).toEqual({ repos: { billing } });
    expect(
      (await link(JSON.stringify({ name: "x", path: billing }), "text/plain"))
        .status
    ).toBe(415);
    for (const bad of [
      "{}",
      "[]",
      JSON.stringify({ name: "a/b", path: billing }),
      JSON.stringify({ name: "x", path: "billing" }),
      JSON.stringify({ name: "x", path: scratch() }),
      JSON.stringify({ name: "x", path: billing, more: 1 }),
    ]) {
      expect([bad, (await link(bad)).status]).toEqual([bad, 400]);
    }
    expect((await send("DELETE", "/api/linked?name=billing")).status).toBe(204);
    expect((await send("DELETE", "/api/linked?name=billing")).status).toBe(404);
    expect(await json("/api/linked")).toEqual({
      repos: {},
      folders,
      dismissed,
    });
  });

  test("/api/linked/dismiss: a repo you don't have dismissed by its name, or brought back, as JSON; /api/linked/near: where repos by those names likely are", async () => {
    const around = scratch();
    const made = (path: string) => (mkdirSync(path, { recursive: true }), path);
    const dir = made(join(around, "shop"));
    repo({ "src/job.ts": JOB, "docs/job.md": DOC }, dir);
    const billing = repo({ "docs/pay.md": PAY }, made(join(around, "billing")));
    const { send, json } = await start(dir);
    const dismiss = (body: unknown, type = "application/json") =>
      send("POST", "/api/linked/dismiss", JSON.stringify(body), {
        "content-type": type,
      });
    const on = await dismiss({ name: "ledger", dismissed: true });
    expect([on.status, (await on.json()).dismissed]).toEqual([200, ["ledger"]]);
    expect((await json("/api/linked")).dismissed).toEqual(["ledger"]);
    expect(
      JSON.parse(readFileSync(`${dir}/.git/treefy/linked.json`, "utf-8"))
    ).toEqual({ dismissed: ["ledger"] });
    const off = await dismiss({ name: "ledger", dismissed: false });
    expect((await off.json()).dismissed).toEqual([]);
    for (const bad of [
      {},
      { name: "a/b", dismissed: true },
      { name: "x", dismissed: "yes" },
      { name: "x", dismissed: true, more: 1 },
    ]) {
      expect([bad, (await dismiss(bad)).status]).toEqual([bad, 400]);
    }
    expect(
      (await dismiss({ name: "x", dismissed: true }, "text/plain")).status
    ).toBe(415);
    expect(
      await json("/api/linked/near?name=billing&name=ledger&name=shop")
    ).toEqual({ billing });
    expect(await json("/api/linked/near")).toEqual({});
  });

  test("/api/file: a path whose first folder is another repo's reads it in its worktree on the review's branch, linked first with no press when it sits beside the project on that branch; /api/linked/auto links the docs' repos so", async () => {
    const around = scratch();
    const made = (path: string) => (mkdirSync(path, { recursive: true }), path);
    const dir = made(join(around, "shop"));
    repo({ "src/job.ts": JOB, "docs/job.md": DOC }, dir);
    git(dir, "checkout", "-qb", "wt/pay");
    commit(dir, { "src/job.ts": SEND });
    const billing = repo(
      { "src/lid.ts": "old\n" },
      made(join(around, "billing"))
    );
    const wt = join(around, "wt-billing-pay");
    git(billing, "worktree", "add", "-qb", "wt/pay", wt);
    writeFileSync(join(wt, "src/lid.ts"), "on the branch\n");
    const ledger = repo({ "a.md": "a\n" }, made(join(around, "ledger")));
    git(
      ledger,
      "worktree",
      "add",
      "-qb",
      "wt/pay",
      join(around, "wt-ledger-pay")
    );
    const { get, send, json } = await start(dir);
    const read = async (path: string, entry = "branch:wt/pay") => {
      const r = await get(
        `/api/file?path=${encodeURIComponent(path)}&entry=${encodeURIComponent(entry)}&side=head`
      );
      return [r.status, await r.text()];
    };
    expect(await read("billing/src/lid.ts")).toEqual([200, "on the branch\n"]);
    expect((await json("/api/linked")).repos).toEqual({ billing });
    // With no branch, the linked folder itself; a repo by no name beside, none
    expect(await (await get("/api/file?path=billing/src/lid.ts")).text()).toBe(
      "old\n"
    );
    expect((await read("nowhere/src/x.ts"))[0]).toBe(404);
    const auto = (body: unknown) =>
      send("POST", "/api/linked/auto", JSON.stringify(body), {
        "content-type": "application/json",
      });
    const ok = await auto({
      names: ["ledger", "nowhere"],
      entry: "branch:wt/pay",
    });
    expect([ok.status, await ok.json()]).toEqual([200, ["ledger"]]);
    expect((await json("/api/linked")).repos).toEqual({ billing, ledger });
    for (const bad of [
      {},
      { names: ["a/b"], entry: "branch:x" },
      { names: [] },
    ]) {
      expect([bad, (await auto(bad)).status]).toEqual([bad, 400]);
    }
  });

  test("a review reads a link into a linked repo there: linked from the app, each review is read again, a commit's kept one too", async () => {
    const billing = repo({ "docs/pay.md": PAY });
    const dir = repo({ "src/job.ts": JOB, "docs/job.md": DOC });
    const far = commit(
      dir,
      {
        "docs/job.md": DOC.replace(
          "send it → src/job.ts#send",
          "send it → src/job.ts#send ← see [[billing/docs/pay]]"
        ),
      },
      "far"
    );
    const { send, json } = await start(dir);
    const stale = async () =>
      (
        (await json(`/api/review?entry=commit:${far}`)).flags as {
          kind: string;
          text: string;
        }[]
      )
        .filter((f) => f.kind === "stale")
        .map((f) => f.text);
    expect(await stale()).toEqual([
      "docs/job.md › send it: [[billing/docs/pay]]: no tree doc billing/docs/pay",
    ]);
    await send(
      "POST",
      "/api/linked",
      JSON.stringify({ name: "billing", path: billing }),
      { "content-type": "application/json" }
    );
    expect(await stale()).toEqual([]);
    expect((await send("DELETE", "/api/linked?name=billing")).status).toBe(204);
    expect(await stale()).toHaveLength(1);
  });

  test("a commit's review reads the tree docs around it as their working trees hold them: its kept copy answers, with a build behind it", async () => {
    const billing = repo({ "README.md": "billing\n" });
    const dir = repo({ "src/job.ts": JOB, "docs/job.md": DOC });
    const far = commit(
      dir,
      {
        "docs/job.md": DOC.replace(
          "send it → src/job.ts#send",
          "send it → src/job.ts#send ← see [[billing/docs/pay]]"
        ),
      },
      "far"
    );
    const { send, get } = await start(dir);
    await send(
      "POST",
      "/api/linked",
      JSON.stringify({ name: "billing", path: billing }),
      { "content-type": "application/json" }
    );
    const url = `/api/review?entry=commit:${far}`;
    const stale = (r: { flags: { kind: string }[] }) =>
      r.flags.filter((f) => f.kind === "stale").length;
    expect(stale(await (await get(url)).json())).toBe(1);
    // The doc it links to written in the linked repo's working tree, no commit of this repo's moved
    write(billing, { "docs/pay.md": PAY });
    const kept = await get(url);
    const tag = kept.headers.get("x-treefy-kept");
    expect([stale(await kept.json()), tag]).toEqual([1, expect.any(String)]);
    const fresh = await get(`${url}&after=${encodeURIComponent(tag!)}`);
    expect([fresh.status, stale(await fresh.json())]).toEqual([200, 0]);
  });
});

describe("your review, kept for every app", () => {
  const AT = "2026-11-25T10:00:00.000Z";
  const LATER = "2026-11-25T11:00:00.000Z";
  const CODE = "c:src/job.ts:1x";
  const NODE = "n:docs/job.md#send it:2y";
  const DONE = { rev: "h1", at: AT, file: "src/job.ts", lines: ["-a", "+b"] };
  /** Posts a change to a review, or with `merge` entries to merge in, as the app does: JSON, unless headers say otherwise. */
  const poster =
    (send: Awaited<ReturnType<typeof start>>["send"]) =>
    (
      body: unknown,
      merge = false,
      headers: Record<string, string> = { "content-type": "application/json" }
    ) =>
      send(
        "POST",
        merge ? "/api/marks/merge" : "/api/marks",
        typeof body === "string" ? body : JSON.stringify(body),
        headers
      );
  const fileOf = (dir: string) =>
    JSON.parse(readFileSync(`${dir}/.git/treefy/review.json`, "utf-8"));

  test("/api/marks: GET reads each entry's review, or one's; POST changes one, marks made and taken back, answers, the verdict, when you looked; all in .git/treefy/review.json", async () => {
    const dir = fixture();
    const { send, json } = await start(dir);
    const post = poster(send);
    expect(await json("/api/marks")).toEqual({});
    const made = await post({
      entry: "branch:wt/send",
      mark: { [CODE]: DONE, [NODE]: { rev: "h1", at: AT } },
    });
    expect([made.status, await made.json()]).toEqual([
      200,
      {
        "branch:wt/send": {
          marks: [CODE, NODE],
          marked: { [CODE]: DONE, [NODE]: { rev: "h1", at: AT } },
          answers: {},
        },
      },
    ]);
    await post({ entry: "branch:wt/send", answers: { "Why 50?": "a limit" } });
    await post({
      entry: "branch:wt/send",
      unmark: [NODE],
      verdict: { kind: "approved", rev: "h1", at: AT },
      seen: { rev: "h1", at: LATER },
    });
    await post({ entry: "commit:c1", answers: { "Why?": "because" } });
    const send1 = {
      marks: [CODE],
      marked: { [CODE]: DONE },
      answers: { "Why 50?": "a limit" },
      verdict: { kind: "approved", rev: "h1", at: AT },
      seen: { rev: "h1", at: LATER },
    };
    expect(await json("/api/marks?entry=branch%3Awt%2Fsend")).toEqual({
      "branch:wt/send": send1,
    });
    expect(await json("/api/marks?entry=branch%3Agone")).toEqual({});
    // The repo's own entries under its path from the home's root, "" for the home's own
    expect(fileOf(dir)).toEqual({
      version: 1,
      projects: {
        "": {
          entries: {
            "branch:wt/send": send1,
            "commit:c1": {
              marks: [],
              marked: {},
              answers: { "Why?": "because" },
            },
          },
        },
      },
    });
    // An empty answer removes it; a null verdict clears it
    const cleared = await post({
      entry: "branch:wt/send",
      answers: { "Why 50?": "" },
      verdict: null,
    });
    expect(await cleared.json()).toEqual({
      "branch:wt/send": {
        marks: [CODE],
        marked: { [CODE]: DONE },
        answers: {},
        seen: { rev: "h1", at: LATER },
      },
    });
    // What each mark remembers: the newest 400; the marks themselves all stay
    const many = Object.fromEntries(
      Array.from({ length: 401 }, (_, i) => [
        `c:a.ts:${i}`,
        { rev: "h2", at: new Date(Date.parse(LATER) + i * 1000).toISOString() },
      ])
    );
    const all = (
      await (await post({ entry: "branch:many", mark: many })).json()
    )["branch:many"];
    expect([
      all.marks.length,
      Object.keys(all.marked).length,
      "c:a.ts:0" in all.marked,
      "c:a.ts:400" in all.marked,
    ]).toEqual([401, 400, false, true]);
  });

  test("POST /api/marks takes only a change as JSON: anything else is refused, another site's too, and nothing is written", async () => {
    const dir = fixture();
    const { send } = await start(dir);
    const post = poster(send);
    const status = async (
      body: unknown,
      merge = false,
      headers?: Record<string, string>
    ) => {
      const r = await post(body, merge, headers);
      expect((await r.json()).error).toBeTypeOf("string");
      return r.status;
    };
    const ok = { entry: "branch:wt/send", mark: { [CODE]: DONE } };
    expect(await status(ok, false, { "content-type": "text/plain" })).toBe(415);
    expect(await status(ok, false, {})).toBe(415);
    expect(await status(ok, true, {})).toBe(415);
    for (const site of ["cross-site", "same-site"]) {
      expect(
        await status(ok, false, {
          "content-type": "application/json",
          "Sec-Fetch-Site": site,
        })
      ).toBe(403);
    }
    const bad: unknown[] = [
      '{"entry":',
      "[]",
      "null",
      { entry: "branch:wt/send" },
      { ...ok, extra: 1 },
      ...["", "x".repeat(513), 7, undefined].map((entry) => ({ ...ok, entry })),
      { ...ok, mark: [CODE] },
      { ...ok, mark: { [CODE]: { ...DONE, at: "yesterday" } } },
      { ...ok, mark: { [CODE]: { ...DONE, rev: 7 } } },
      { ...ok, mark: { [CODE]: { ...DONE, file: "../x.ts" } } },
      { ...ok, mark: { [CODE]: { ...DONE, lines: [1] } } },
      { ...ok, mark: { [CODE]: { ...DONE, color: "red" } } },
      { ...ok, mark: { "": DONE } },
      { entry: "branch:wt/send", unmark: CODE },
      { entry: "branch:wt/send", unmark: [7] },
      { entry: "branch:wt/send", answers: { "Why?": 7 } },
      { entry: "branch:wt/send", answers: { "Why?": "x".repeat(20_001) } },
      { entry: "branch:wt/send", verdict: { kind: "fine", rev: "h1", at: AT } },
      { entry: "branch:wt/send", verdict: { kind: "approved", at: AT } },
      { entry: "branch:wt/send", seen: { rev: "h1" } },
      { entry: "branch:wt/send", seen: null },
    ];
    for (const body of bad) {
      expect([body, await status(body)]).toEqual([body, 400]);
    }
    for (const body of [
      "[]",
      { "branch:wt/send": { marks: [CODE] } },
      { "branch:wt/send": { marks: [7], marked: {}, answers: {} } },
      { "": { marks: [], marked: {}, answers: {} } },
      {
        "branch:wt/send": {
          marks: [],
          marked: {},
          answers: {},
          verdict: null,
        },
      },
    ]) {
      expect([body, await status(body, true)]).toEqual([body, 400]);
    }
    expect(existsSync(`${dir}/.git/treefy/review.json`)).toBe(false);
  });

  test("POST /api/marks takes an empty list beside nothing else, as the app's undo of a check sends one: it changes nothing", async () => {
    const dir = fixture();
    const post = poster((await start(dir)).send);
    for (const body of [
      { entry: "branch:wt/send", mark: {} },
      { entry: "branch:wt/send", unmark: [] },
    ]) {
      const r = await post(body);
      expect([body, r.status, await r.json()]).toEqual([
        body,
        200,
        { "branch:wt/send": { marks: [], marked: {}, answers: {} } },
      ]);
    }
  });

  test("POST /api/marks/merge merges a browser's review in: every mark of both, the newer of what a mark remembers, of the verdict and of when you looked; the file's answers kept", async () => {
    const dir = fixture();
    const { send, json } = await start(dir);
    const post = poster(send);
    await post({
      entry: "branch:wt/send",
      mark: { [CODE]: { ...DONE, at: LATER } },
      answers: { "Why 50?": "the file's" },
      verdict: { kind: "changes", rev: "h1", at: AT },
      seen: { rev: "h2", at: LATER },
    });
    const merged = await post(
      {
        "branch:wt/send": {
          marks: [CODE, NODE],
          marked: { [CODE]: DONE, [NODE]: { rev: "h1", at: AT } },
          answers: { "Why 50?": "the browser's", "Why 60?": "too" },
          verdict: { kind: "approved", rev: "h2", at: LATER },
          seen: { rev: "h1", at: AT },
        },
        "commit:c1": { marks: [NODE], marked: {}, answers: {} },
      },
      true
    );
    const want = {
      "branch:wt/send": {
        marks: [CODE, NODE],
        marked: {
          [CODE]: { ...DONE, at: LATER },
          [NODE]: { rev: "h1", at: AT },
        },
        answers: { "Why 50?": "the file's", "Why 60?": "too" },
        verdict: { kind: "approved", rev: "h2", at: LATER },
        seen: { rev: "h2", at: LATER },
      },
      "commit:c1": { marks: [NODE], marked: {}, answers: {} },
    };
    expect([merged.status, await merged.json()]).toEqual([200, want]);
    expect(await json("/api/marks")).toEqual(want);
    // Merged again, nothing changes
    await post(want, true);
    expect(await json("/api/marks")).toEqual(want);
  });

  test("a submodule served as a repo of its own keeps its review in its home's file, under its path from the home's root", async () => {
    const top = repo({ "README.md": "workspace\n" });
    git(
      top,
      "submodule",
      "add",
      "-q",
      repo({ "lib.ts": "export const load = () => 1\n" }),
      "lib"
    );
    git(top, "commit", "-qm", "add lib");
    const { send, json, connect } = await start(top);
    expect((await (await connect({ path: `${top}/lib` })).json()).name).toBe(
      "lib"
    );
    await poster(send)({ entry: "branch:x", mark: { [CODE]: DONE } });
    await send(
      "POST",
      "/api/marks?project=lib",
      JSON.stringify({ entry: "branch:y", mark: { [NODE]: DONE } }),
      { "content-type": "application/json" }
    );
    expect(Object.keys(await json("/api/marks?project=lib"))).toEqual([
      "branch:y",
    ]);
    expect(
      Object.fromEntries(
        Object.entries(
          fileOf(top).projects as Record<string, { entries: object }>
        ).map(([k, v]) => [k, Object.keys(v.entries)])
      )
    ).toEqual({ "": ["branch:x"], lib: ["branch:y"] });
    expect(existsSync(`${top}/.git/modules/lib/treefy`)).toBe(false);
  });

  test("a tour written from the workspace's top reads in a submodule served as a repo of its own: its paths from the submodule's top", async () => {
    const top = repo({ "README.md": "workspace\n" });
    const lib = repo({ "src/job.ts": "export const send = () => 1\n" });
    git(lib, "switch", "-qc", "wt/send");
    writeFileSync(`${lib}/src/job.ts`, "export const send = () => 2\n");
    git(lib, "commit", "-qam", "send two");
    git(lib, "switch", "-q", "main");
    git(top, "submodule", "add", "-q", lib, "lib");
    git(`${top}/lib`, "fetch", "-q", "origin", "wt/send:wt/send");
    git(top, "commit", "-qm", "add lib");
    // As treefy tour --write saves it, from the workspace's top: the agent named the file from there
    saveTour(
      `${top}/.git/treefy`,
      await tourFor(
        io,
        top,
        await named(io, top, "wt/send"),
        "# Send two\n\n## The send\ncode: lib/src/job.ts:1\n\nCheck it.\n"
      )
    );
    const { json, get, connect } = await start(top);
    await connect({ path: `${top}/lib` });
    const entry = "branch%3Awt%2Fsend";
    const t = (await json(`/api/tour?project=lib&entry=${entry}`)) as Tour;
    expect(t.steps[0]!.at).toEqual({ file: "src/job.ts", lines: [1, 1] });
    const file = await get(
      `/api/file?project=lib&path=${encodeURIComponent(t.steps[0]!.at.file!)}&entry=${entry}&side=head`
    );
    expect([file.status, await file.text()]).toEqual([
      200,
      "export const send = () => 2\n",
    ]);
    // The workspace's own app reads it as written, from its top
    expect(
      ((await json(`/api/tour?entry=${entry}`)) as Tour).steps[0]!.at.file
    ).toBe("lib/src/job.ts");
  });

  test("a file of another version, or not JSON, is neither read nor written over", async () => {
    const dir = fixture();
    const { send, get } = await start(dir);
    mkdirSync(`${dir}/.git/treefy`, { recursive: true });
    for (const text of ['{"version":2,"projects":{}}', "{"]) {
      writeFileSync(`${dir}/.git/treefy/review.json`, text);
      expect((await get("/api/marks")).status).toBe(500);
      const r = await poster(send)({
        entry: "branch:x",
        mark: { [CODE]: DONE },
      });
      expect([
        r.status,
        readFileSync(`${dir}/.git/treefy/review.json`, "utf-8"),
      ]).toEqual([500, text]);
    }
  });
});

describe("live", () => {
  /** Reads a server's /api/events until a message names `project`, or gives up after `ms`; with `marks`, one that says so of its review file, or not. */
  const heard = async (
    body: ReadableStream<Uint8Array>,
    project: string,
    // A CI runner's watcher is slower to tell
    ms = 4000 * slow,
    marks?: boolean
  ) => {
    const reader = body.getReader();
    const text = new TextDecoder();
    let got = "";
    const end = Date.now() + ms;
    try {
      while (Date.now() < end) {
        const next = await Promise.race([
          reader.read(),
          sleep(end - Date.now()).then(() => undefined),
        ]);
        if (!next || next.done) {
          return false;
        }
        got += text.decode(next.value);
        if (
          got.split("\n").some((l) => {
            if (!l.startsWith("data:")) {
              return false;
            }
            const m = JSON.parse(l.slice(5)) as {
              project: string;
              marks?: boolean;
            };
            return (
              m.project === project &&
              (marks === undefined || !!m.marks === marks)
            );
          })
        ) {
          return true;
        }
      }
      return false;
    } finally {
      reader.releaseLock();
    }
  };

  test("/api/events tells a page when git or a tracked file changes in a repo it serves: a file written, a commit", async () => {
    const dir = fixture();
    const { get } = await start(dir);
    const events = await get("/api/events");
    expect([events.status, events.headers.get("content-type")]).toEqual([
      200,
      "text/event-stream",
    ]);
    const body = events.body!;
    // It opens once the watches are set: a change from now on is told
    write(dir, { "src/job.ts": "written again\n" });
    expect(await heard(body, basename(dir))).toBe(true);
    commit(dir, { "README.md": "a commit\n" }, "a commit");
    expect(await heard(body, basename(dir))).toBe(true);
    await body.cancel();
  });

  test("a repo disconnected is watched no more: a change in it is told to no page, so connecting it again tells each change once", async () => {
    const [a, b] = [fixture(), fixture()];
    const { get, send, connect } = await start(a);
    const nb = (await (await connect({ path: b })).json()).name;
    const events = await get("/api/events");
    const body = events.body!;
    write(b, { "src/job.ts": "written\n" });
    expect(await heard(body, nb)).toBe(true);
    expect((await send("DELETE", `/api/projects?name=${nb}`)).status).toBe(204);
    write(b, { "src/job.ts": "written again\n" });
    expect(await heard(body, nb, 1500 * slow)).toBe(false);
    await body.cancel();
  });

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

  test("writing those copies is no change: a page listening hears nothing of it", async () => {
    const dir = fixture();
    const { get } = await start(dir);
    const events = await get("/api/events");
    const body = events.body!;
    await get("/api/project");
    await get("/api/review?entry=branch%3Awt%2Fsend");
    expect(await heard(body, basename(dir), 1500)).toBe(false);
    await body.cancel();
  });

  test("a change to the review file, this server's or another app's, tells a page that its review changed, and nothing else", async () => {
    const dir = fixture();
    const { send, get } = await start(dir);
    const events = await get("/api/events");
    const body = events.body!;
    await send(
      "POST",
      "/api/marks",
      JSON.stringify({
        entry: "branch:wt/send",
        mark: {
          "c:src/job.ts:1x": { rev: "h1", at: "2026-11-25T10:00:00.000Z" },
        },
      }),
      { "content-type": "application/json" }
    );
    expect(await heard(body, basename(dir), 4000, true)).toBe(true);
    // No review read again for it: git and the tracked files didn't change
    expect(await heard(body, basename(dir), 1500, false)).toBe(false);
    // Another app's server writes the file itself
    saveReviewed(`${dir}/.git/treefy`, "", (e) => ({
      ...e,
      "branch:other": { marks: ["x"], marked: {}, answers: {} },
    }));
    expect(await heard(body, basename(dir), 4000, true)).toBe(true);
    await body.cancel();
  });

  test("a submodule served as a repo of its own is told when its home's store changes: a tour, a doubt, a session's notes", async () => {
    const top = repo({ "README.md": "workspace\n" });
    git(top, "submodule", "add", "-q", repo({ "a.ts": "a\n" }), "lib");
    git(top, "commit", "-qm", "add lib");
    const { get, connect } = await start(top);
    await connect({ path: `${top}/lib` });
    const events = await get("/api/events");
    const body = events.body!;
    const store = `${top}/.git/treefy`;
    const tour: Tour = {
      entry: "branch:wt/send",
      title: "Send",
      steps: [],
      written: "2026-11-25T10:00:00.000Z",
    };
    saveTour(store, tour);
    expect(await heard(body, "lib")).toBe(true);
    saveDoubt(store, {
      id: "d1",
      file: "lib/a.ts",
      line: 1,
      lines: ["a"],
      why: "Unsure",
      created: "2026-11-25T10:00:00.000Z",
    });
    expect(await heard(body, "lib")).toBe(true);
    saveNote(store, NOTE);
    expect(await heard(body, "lib")).toBe(true);
    await body.cancel();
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

describe("changes in a worktree, kept or undone", () => {
  const LONG = `${Array.from({ length: 30 }, (_, i) => `line ${i + 1}`).join("\n")}\n`;
  /** A repo whose working tree changes line 3 and line 25 of a file, two hunks apart; `first` runs on it before. */
  const edited = (first?: (dir: string) => void) => {
    const dir = repo({ "src/long.ts": LONG, "src/other.ts": "other\n" });
    first?.(dir);
    write(dir, {
      "src/long.ts": LONG.replace("line 3\n", "line three\n").replace(
        "line 25\n",
        "line twenty-five\n"
      ),
    });
    return dir;
  };
  const hunksOf = async (json: (path: string) => Promise<any>, dir: string) =>
    (
      await json(`/api/review?entry=${encodeURIComponent(`worktree:${dir}`)}`)
    ).files.find((f: { path: string }) => f.path === "src/long.ts").hunks;

  test("POST /api/hunk undoes one hunk of a worktree's file as the review read it, the rest left alone; the same hunk applied back undoes that", async () => {
    const dir = edited();
    const { send, json } = await start(dir);
    const hunks = await hunksOf(json, dir);
    expect(hunks).toHaveLength(2);
    const post = (body: unknown) =>
      send("POST", "/api/hunk", JSON.stringify(body), {
        "content-type": "application/json",
      });
    const r = await post({
      entry: `worktree:${dir}`,
      file: "src/long.ts",
      hunks,
      hunk: hunks[0],
      reverse: true,
    });
    expect(r.status).toBe(200);
    const now = (await r.json()).hunks;
    expect(readFileSync(`${dir}/src/long.ts`, "utf-8")).toBe(
      LONG.replace("line 25\n", "line twenty-five\n")
    );
    expect(now).toEqual([hunks[1]]);
    // Undone in turn: the hunk applied again, from the file as the undo left it
    const back = await post({
      entry: `worktree:${dir}`,
      file: "src/long.ts",
      hunks: now,
      hunk: hunks[0],
      reverse: false,
    });
    expect([back.status, (await back.json()).hunks]).toEqual([200, hunks]);
    expect(readFileSync(`${dir}/src/long.ts`, "utf-8")).toBe(
      LONG.replace("line 3\n", "line three\n").replace(
        "line 25\n",
        "line twenty-five\n"
      )
    );
    // The last hunk of a file undone leaves it as it was, no longer changed; it applies back the same way
    const one = await post({
      entry: `worktree:${dir}`,
      file: "src/long.ts",
      hunks,
      hunk: hunks[1],
      reverse: true,
    });
    const both = await post({
      entry: `worktree:${dir}`,
      file: "src/long.ts",
      hunks: (await one.json()).hunks,
      hunk: hunks[0],
      reverse: true,
    });
    expect([
      both.status,
      (await both.json()).hunks,
      readFileSync(`${dir}/src/long.ts`, "utf-8"),
    ]).toEqual([200, [], LONG]);
    expect(
      (
        await post({
          entry: `worktree:${dir}`,
          file: "src/long.ts",
          hunks: [],
          hunk: hunks[0],
          reverse: false,
        })
      ).status
    ).toBe(200);
    expect(readFileSync(`${dir}/src/long.ts`, "utf-8")).toBe(
      LONG.replace("line 3\n", "line three\n")
    );
  });

  test("POST /api/hunk undoes and applies back a hunk of a CRLF file: its lines' \\r kept, as git wrote them", async () => {
    const crlf = LONG.replaceAll("\n", "\r\n");
    const dir = repo({ "src/long.ts": crlf });
    write(dir, { "src/long.ts": crlf.replace("line 3\r\n", "line three\r\n") });
    const { send, json } = await start(dir);
    const hunks = await hunksOf(json, dir);
    const post = (body: unknown) =>
      send("POST", "/api/hunk", JSON.stringify(body), {
        "content-type": "application/json",
      });
    const ask = { entry: `worktree:${dir}`, file: "src/long.ts" };
    const undo = await post({ ...ask, hunks, hunk: hunks[0], reverse: true });
    expect([undo.status, readFileSync(`${dir}/src/long.ts`, "utf-8")]).toEqual([
      200,
      crlf,
    ]);
    const back = await post({
      ...ask,
      hunks: [],
      hunk: hunks[0],
      reverse: false,
    });
    expect([back.status, readFileSync(`${dir}/src/long.ts`, "utf-8")]).toEqual([
      200,
      crlf.replace("line 3\r\n", "line three\r\n"),
    ]);
  });

  test("POST /api/hunk refuses a file changed since the review was read, a hunk it does not hold, another kind of entry, a path out of the repo, and anything but JSON; nothing is written", async () => {
    const dir = edited((d) => branch(d, "wt/x", { "src/other.ts": "more\n" }));
    const { send, json } = await start(dir);
    const hunks = await hunksOf(json, dir);
    const post = (
      body: unknown,
      headers: Record<string, string> = { "content-type": "application/json" }
    ) =>
      send(
        "POST",
        "/api/hunk",
        typeof body === "string" ? body : JSON.stringify(body),
        headers
      );
    const ask = {
      entry: `worktree:${dir}`,
      file: "src/long.ts",
      hunks,
      hunk: hunks[0],
      reverse: true,
    };
    const disk = readFileSync(`${dir}/src/long.ts`, "utf-8");
    expect((await post(ask, { "content-type": "text/plain" })).status).toBe(
      415
    );
    expect(
      (
        await post(ask, {
          "content-type": "application/json",
          "Sec-Fetch-Site": "cross-site",
        })
      ).status
    ).toBe(403);
    for (const bad of [
      "{",
      "[]",
      { ...ask, more: 1 },
      { ...ask, reverse: "yes" },
      { ...ask, hunk: { ...hunks[0], lines: "x" } },
      // A line carrying a second file's section, which git apply would create
      {
        ...ask,
        hunk: {
          ...hunks[0],
          lines: [
            ...hunks[0].lines,
            "+x\n--- /dev/null\n+++ b/evil.sh\n@@ -0,0 +1 @@\n+evil",
          ],
        },
      },
      { ...ask, hunk: { ...hunks[0], context: "x\n+++ b/evil.sh" } },
      { ...ask, file: "../x.ts" },
      { ...ask, entry: 7 },
    ]) {
      expect([bad, (await post(bad)).status]).toEqual([bad, 400]);
    }
    expect((await post({ ...ask, entry: "branch:wt/x" })).status).toBe(400);
    expect((await post({ ...ask, file: "src/other.ts" })).status).toBe(400);
    expect(
      (await post({ ...ask, hunk: { ...hunks[0], lines: [" nope"] } })).status
    ).toBe(400);
    // A worktree of another repo on the machine is no worktree of this one: not read, and nothing outside the workspace is written
    const away = edited();
    const there = await send(
      "GET",
      `/api/review?entry=${encodeURIComponent(`worktree:${away}`)}`
    );
    expect([there.status, (await there.json()).error]).toEqual([
      404,
      `${away} is no worktree of this repo or its submodules`,
    ]);
    expect((await post({ ...ask, entry: `worktree:${away}` })).status).toBe(
      400
    );
    expect(readFileSync(`${away}/src/long.ts`, "utf-8")).toContain(
      "line three"
    );
    // The file changed after the review read it: refused, the change left as it is
    write(dir, { "src/long.ts": `${disk}line 31\n` });
    const late = await post(ask);
    expect([late.status, (await late.json()).error]).toEqual([
      409,
      "src/long.ts changed since the review was read: read it again",
    ]);
    expect(readFileSync(`${dir}/src/long.ts`, "utf-8")).toBe(
      `${disk}line 31\n`
    );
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
    expect(d.base).toEqual(["line 9", "line nine"]);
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
});

describe("suggestions applied", () => {
  const ask = (
    send: Awaited<ReturnType<typeof start>>["send"],
    body: unknown,
    headers: Record<string, string> = { "content-type": "application/json" }
  ) =>
    send(
      "POST",
      "/api/suggestion",
      typeof body === "string" ? body : JSON.stringify(body),
      headers
    );
  const suggestion = (
    id: string,
    entry: string,
    more: Partial<Note> = {}
  ): Note => ({
    ...NOTE,
    id,
    entry,
    at: { file: "src/job.ts", lines: [2, 2] },
    suggest: {
      from: "  return batch.length",
      to: "  if (!batch.length) return 0\n  return batch.length",
    },
    ...more,
  });

  test("POST /api/suggestion applies a note's suggestion to its worktree's file, and undo takes it back; each only while the lines read as it expects", async () => {
    const dir = repo({ "src/job.ts": JOB });
    write(dir, { "src/other.ts": "more\n" });
    const { send, post } = await start(dir);
    await post(suggestion("n-sug", `worktree:${dir}`));
    const r = await ask(send, { id: "n-sug" });
    expect([r.status, readFileSync(`${dir}/src/job.ts`, "utf-8")]).toEqual([
      200,
      JOB.replace(
        "  return batch.length\n",
        "  if (!batch.length) return 0\n  return batch.length\n"
      ),
    ]);
    // Applied: line 2 no longer reads as it did, so it isn't applied twice
    expect((await ask(send, { id: "n-sug" })).status).toBe(409);
    expect((await ask(send, { id: "n-sug", undo: true })).status).toBe(200);
    expect(readFileSync(`${dir}/src/job.ts`, "utf-8")).toBe(JOB);
    expect((await ask(send, { id: "n-sug", undo: true })).status).toBe(409);
    expect(readFileSync(`${dir}/src/job.ts`, "utf-8")).toBe(JOB);
  });

  test("a suggestion to a CRLF file keeps the file's own line endings, applied and taken back, its last line's too", async () => {
    const crlf = JOB.replaceAll("\n", "\r\n");
    const dir = repo({ "src/job.ts": crlf });
    const { send, post } = await start(dir);
    // As the page reads it, the lines without their \r; and as an older page kept them, with it
    await post(suggestion("n-lf", `worktree:${dir}`));
    await post(
      suggestion("n-cr", `worktree:${dir}`, {
        at: { file: "src/job.ts", lines: [3, 3] },
        suggest: { from: "}\r", to: "}\n// sent" },
      })
    );
    const want = crlf.replace(
      "  return batch.length\r\n",
      "  if (!batch.length) return 0\r\n  return batch.length\r\n"
    );
    expect((await ask(send, { id: "n-lf" })).status).toBe(200);
    expect(readFileSync(`${dir}/src/job.ts`, "utf-8")).toBe(want);
    expect((await ask(send, { id: "n-lf", undo: true })).status).toBe(200);
    expect(readFileSync(`${dir}/src/job.ts`, "utf-8")).toBe(crlf);
    expect((await ask(send, { id: "n-cr" })).status).toBe(200);
    expect(readFileSync(`${dir}/src/job.ts`, "utf-8")).toBe(
      crlf.replace("}\r\n", "}\r\n// sent\r\n")
    );
    expect((await ask(send, { id: "n-cr", undo: true })).status).toBe(200);
    expect(readFileSync(`${dir}/src/job.ts`, "utf-8")).toBe(crlf);
    // A last line with no line end gets none
    writeFileSync(`${dir}/src/job.ts`, crlf.slice(0, -2));
    expect((await ask(send, { id: "n-cr" })).status).toBe(200);
    expect(readFileSync(`${dir}/src/job.ts`, "utf-8")).toBe(
      `${crlf.slice(0, -2)}\r\n// sent`
    );
  });

  test("a suggestion is written into its file in place: its mode kept, and through a link to the file it names in this workspace, the link kept", async () => {
    const dir = repo({ "src/job.ts": JOB, "run.sh": "#!/bin/sh\necho hi\n" });
    chmodSync(`${dir}/run.sh`, 0o755);
    symlinkSync("job.ts", `${dir}/src/link.ts`);
    const { send, post } = await start(dir);
    await post(
      suggestion("n-mode", `worktree:${dir}`, {
        at: { file: "run.sh", lines: [2, 2] },
        suggest: { from: "echo hi", to: "echo hello" },
      })
    );
    await post(
      suggestion("n-link", `worktree:${dir}`, {
        at: { file: "src/link.ts", lines: [2, 2] },
      })
    );
    expect([
      (await ask(send, { id: "n-mode" })).status,
      readFileSync(`${dir}/run.sh`, "utf-8"),
      statSync(`${dir}/run.sh`).mode & 0o777,
    ]).toEqual([200, "#!/bin/sh\necho hello\n", 0o755]);
    expect((await ask(send, { id: "n-link" })).status).toBe(200);
    expect([
      lstatSync(`${dir}/src/link.ts`).isSymbolicLink(),
      readFileSync(`${dir}/src/job.ts`, "utf-8"),
    ]).toEqual([
      true,
      JOB.replace(
        "  return batch.length\n",
        "  if (!batch.length) return 0\n  return batch.length\n"
      ),
    ]);
  });

  test("a link out of its worktree, or a path into git's own folder, through a link or named straight, is refused, and nothing is written there", async () => {
    const dir = repo({ "src/job.ts": JOB });
    const away = write(scratch(), { "job.ts": JOB });
    symlinkSync(`${away}/job.ts`, `${dir}/src/away.ts`);
    symlinkSync("../.git/config", `${dir}/src/config.ts`);
    // A linked worktree's .git is a file: where its git folder is
    const wt = `${scratch()}/wt-x`;
    git(dir, "worktree", "add", "-q", "-b", "wt/x", wt);
    const config = readFileSync(`${dir}/.git/config`, "utf-8");
    const pointer = readFileSync(`${wt}/.git`, "utf-8");
    const { send, post } = await start(dir);
    const hooks = { from: config.split("\n")[1]!, to: "\thooksPath = /tmp" };
    await post(
      suggestion("n-away", `worktree:${dir}`, {
        at: { file: "src/away.ts", lines: [2, 2] },
      })
    );
    await post(
      suggestion("n-git", `worktree:${dir}`, {
        at: { file: "src/config.ts", lines: [2, 2] },
        suggest: hooks,
      })
    );
    await post(
      suggestion("n-config", `worktree:${dir}`, {
        at: { file: ".git/config", lines: [2, 2] },
        suggest: hooks,
      })
    );
    await post(
      suggestion("n-pointer", `worktree:${wt}`, {
        at: { file: ".git", lines: [1, 1] },
        suggest: { from: pointer.trimEnd(), to: `gitdir: ${away}` },
      })
    );
    expect(
      await Promise.all(
        ["n-away", "n-git", "n-config", "n-pointer"].map(
          async (id) => (await ask(send, { id })).status
        )
      )
    ).toEqual([400, 400, 400, 400]);
    expect([
      readFileSync(`${away}/job.ts`, "utf-8"),
      readFileSync(`${dir}/.git/config`, "utf-8"),
      readFileSync(`${wt}/.git`, "utf-8"),
      lstatSync(`${dir}/src/away.ts`).isSymbolicLink(),
    ]).toEqual([JOB, config, pointer, true]);
  });

  test("a branch's suggestion goes to the worktree that has the branch out", async () => {
    const dir = repo({ "src/job.ts": JOB });
    const wt = `${scratch()}/wt-send`;
    git(dir, "worktree", "add", "-q", "-b", "wt/send", wt);
    commit(wt, { "README.md": "send\n" }, "send");
    const { send, post } = await start(dir);
    await post(suggestion("n-br", "branch:wt/send"));
    expect((await ask(send, { id: "n-br" })).status).toBe(200);
    expect([
      readFileSync(`${wt}/src/job.ts`, "utf-8"),
      readFileSync(`${dir}/src/job.ts`, "utf-8"),
    ]).toEqual([
      JOB.replace(
        "  return batch.length\n",
        "  if (!batch.length) return 0\n  return batch.length\n"
      ),
      JOB,
    ]);
  });

  test("refused: a note with no suggestion, one not there, a commit, a branch no worktree has out, and anything but JSON; nothing is written", async () => {
    const dir = repo({ "src/job.ts": JOB });
    const rev = commit(dir, { "README.md": "x\n" }, "readme");
    branch(dir, "wt/away", { "README.md": "away\n" });
    const { send, post } = await start(dir);
    await post({ ...NOTE, id: "n-plain", entry: `worktree:${dir}` });
    await post(suggestion("n-commit", `commit:${rev}`));
    await post(suggestion("n-away", "branch:wt/away"));
    await post(suggestion("n-ok", `worktree:${dir}`));
    expect(
      (await ask(send, { id: "n-ok" }, { "content-type": "text/plain" })).status
    ).toBe(415);
    expect(
      (
        await ask(
          send,
          { id: "n-ok" },
          { "content-type": "application/json", "Sec-Fetch-Site": "cross-site" }
        )
      ).status
    ).toBe(403);
    for (const bad of [
      "{",
      "[]",
      { id: 7 },
      { id: "n-ok", more: 1 },
      { id: "n-ok", undo: "yes" },
    ]) {
      expect([bad, (await ask(send, bad)).status]).toEqual([bad, 400]);
    }
    expect((await ask(send, { id: "nope" })).status).toBe(404);
    // A worktree of another repo on the machine is none of this one's
    const elsewhere = repo({ "src/job.ts": JOB });
    await post(suggestion("n-else", `worktree:${elsewhere}`));
    for (const id of ["n-plain", "n-commit", "n-away", "n-else"]) {
      expect([id, (await ask(send, { id })).status]).toEqual([id, 400]);
    }
    expect(readFileSync(`${elsewhere}/src/job.ts`, "utf-8")).toBe(JOB);
    expect(readFileSync(`${dir}/src/job.ts`, "utf-8")).toBe(JOB);
  });
});

describe("acting on PRs", () => {
  const SHA = "a".repeat(40);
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
});

describe("guards and the app", () => {
  test("refuses a request whose Host isn't this server, as a DNS rebinding attack sends it", async () => {
    const { server, get } = await start(fixture());
    expect((await get("/api/projects", { Host: "evil.example" })).status).toBe(
      403
    );
    expect(
      (await get("/api/projects", { Host: `evil.example:${server.port}` }))
        .status
    ).toBe(403);
    expect((await get("/", { Host: "evil.example" })).status).toBe(403);
    // Any port of its own names: a forwarded port (VS Code Remote, ssh -L) reaches it as localhost:<another>
    expect((await get("/api/projects", { Host: "127.0.0.1:1" })).status).toBe(
      200
    );
    expect(
      (await get("/api/projects", { Host: "localhost:9999" })).status
    ).toBe(200);
    expect(
      (await get("/api/projects", { Host: "localhost.evil.example:1" })).status
    ).toBe(403);
    expect(
      (await get("/api/projects", { Host: `localhost:${server.port}` })).status
    ).toBe(200);
    expect((await get("/api/projects")).status).toBe(200);
  });

  test("refuses another site's page, even a blind request: browsers say where it comes from", async () => {
    const { get } = await start(fixture());
    expect(
      (await get("/api/project", { "Sec-Fetch-Site": "cross-site" })).status
    ).toBe(403);
    expect(
      (await get("/api/project", { "Sec-Fetch-Site": "same-site" })).status
    ).toBe(403);
    expect((await get("/", { "Sec-Fetch-Site": "cross-site" })).status).toBe(
      403
    );
    expect(
      (await get("/api/projects", { "Sec-Fetch-Site": "same-origin" })).status
    ).toBe(200);
    expect((await get("/", { "Sec-Fetch-Site": "none" })).status).toBe(200);
  });

  test("no other site's frame loads a page or the API, and no page may be framed at all", async () => {
    const { get } = await start(fixture());
    const framed = {
      "Sec-Fetch-Site": "cross-site",
      "Sec-Fetch-Dest": "iframe",
    };
    expect((await get("/", framed)).status).toBe(403);
    expect((await get("/api/projects", framed)).status).toBe(403);
    expect((await get("/")).headers.get("content-security-policy")).toBe(
      "frame-ancestors 'none'"
    );
  });

  test("refuses another site's note, sent or deleted, and a rebinding Host's: nothing is written", async () => {
    const dir = fixture();
    const { server, get, post, send } = await start(dir);
    const json = { "content-type": "application/json" };
    expect(
      (await post(NOTE, { ...json, "Sec-Fetch-Site": "cross-site" })).status
    ).toBe(403);
    expect(
      (await post(NOTE, { ...json, "Sec-Fetch-Site": "same-site" })).status
    ).toBe(403);
    expect((await post(NOTE, { ...json, Host: "evil.example" })).status).toBe(
      403
    );
    expect(
      (await post(NOTE, { ...json, Host: `evil.example:${server.port}` }))
        .status
    ).toBe(403);
    expect(notes(`${dir}/.git/treefy`, "s1")).toEqual([]);
    expect(
      (await post(NOTE, { ...json, "Sec-Fetch-Site": "same-origin" })).status
    ).toBe(200);
    expect(
      (
        await send("DELETE", "/api/notes?id=n-1", undefined, {
          "Sec-Fetch-Site": "cross-site",
        })
      ).status
    ).toBe(403);
    expect(
      (
        await send("DELETE", "/api/notes?id=n-1", undefined, {
          Host: "evil.example",
        })
      ).status
    ).toBe(403);
    expect(
      (await get("/api/notes?session=s1", { "Sec-Fetch-Site": "cross-site" }))
        .status
    ).toBe(403);
    expect(notes(`${dir}/.git/treefy`, "s1")).toEqual([NOTE]);
  });

  test("every /api/ route asks for the run's key, another user's curl on this machine too: none, or another, is 401 and nothing is done", async () => {
    const dir = fixture();
    const { server, get, post } = await start(dir);
    expect(server.key).toMatch(/^[\w-]{43}$/);
    const json = { "content-type": "application/json" };
    for (const authorization of ["", "Bearer", "Bearer nope", server.key]) {
      expect((await get("/api/projects", { authorization })).status).toBe(401);
      expect((await post(NOTE, { ...json, authorization })).status).toBe(401);
      expect((await get("/api/events", { authorization })).status).toBe(401);
    }
    expect(notes(`${dir}/.git/treefy`, "s1")).toEqual([]);
    // Its header, or ?key=, as an EventSource and an <img> can send it; never a cookie, which a browser sends every port of 127.0.0.1
    expect((await get("/api/projects")).status).toBe(200);
    for (const cookie of [
      `a=b; treefy-${server.port}=${server.key}`,
      `treefy-1=${server.key}`,
    ]) {
      expect(
        (await get("/api/projects", { authorization: "", cookie })).status
      ).toBe(401);
    }
    expect(
      (await get(`/api/projects?key=${server.key}`, { authorization: "" }))
        .status
    ).toBe(200);
    // Two servers, two keys
    const other = await start(fixture());
    expect(other.server.key).not.toBe(server.key);
    expect(
      (
        await other.get("/api/projects", {
          authorization: `Bearer ${server.key}`,
        })
      ).status
    ).toBe(401);
  });

  test("the page's link carries the key, and no cookie: a cookie goes to every port of 127.0.0.1, where another account's server would catch it", async () => {
    const { server, get } = await start(fixture());
    for (const path of [`/?key=${server.key}`, "/?key=nope", "/"]) {
      const r = await get(path, { authorization: "" });
      expect([path, r.status, r.headers.get("set-cookie")]).toEqual([
        path,
        200,
        null,
      ]);
    }
  });

  test("the app's page needs no key, as a reload or a browser that can't read the page treefy app opens asks for it; its API says to open the link treefy app printed", async () => {
    const { server, get } = await start(fixture());
    const app = await (await get("/")).text();
    for (const path of ["/", "/?key=nope", `/?key=${server.key}`, "/app.js"]) {
      const r = await get(path, { authorization: "" });
      expect([path, r.status]).toEqual([path, 200]);
    }
    expect(await (await get("/", { authorization: "" })).text()).toBe(app);
    expect(app).not.toContain(server.key);
    const api = await get("/api/projects", { authorization: "" });
    expect([api.status, (await api.json()).error]).toEqual([
      401,
      "no key: open the link treefy app printed",
    ]);
  });

  test("the page treefy app opens from a file comes in as another site's navigation: let through to / with the key, and nothing more", async () => {
    const { server, get } = await start(fixture());
    const nav = {
      authorization: "",
      "Sec-Fetch-Site": "cross-site",
      "Sec-Fetch-Mode": "navigate",
      "Sec-Fetch-Dest": "document",
    };
    expect((await get(`/?key=${server.key}`, nav)).status).toBe(200);
    for (const [path, headers] of [
      ["/?key=nope", nav],
      ["/", nav],
      [`/x?key=${server.key}`, nav],
      [`/api/projects?key=${server.key}`, nav],
      [`/?key=${server.key}`, { ...nav, "Sec-Fetch-Mode": "no-cors" }],
      [`/?key=${server.key}`, { ...nav, "Sec-Fetch-Dest": "image" }],
    ] as const) {
      expect([path, headers, (await get(path, headers)).status]).toEqual([
        path,
        headers,
        403,
      ]);
    }
  });

  test("the key is in a file only you can read, $XDG_CONFIG_HOME/treefy/keys/<port>, for the mod; gone when it stops", async () => {
    const config = scratch();
    const { server } = await start(fixture(), { config });
    const file = `${config}/treefy/keys/${server.port}`;
    expect(readFileSync(file, "utf-8")).toBe(server.key);
    expect(statSync(file).mode & 0o777).toBe(0o600);
    expect(statSync(`${config}/treefy/keys`).mode & 0o777).toBe(0o700);
    // Beside it, the page treefy app opens: it sends the browser on with the key, so no command line carries it
    expect(server.opener).toBe(`${file}.html`);
    expect(statSync(server.opener).mode & 0o777).toBe(0o600);
    expect(readFileSync(server.opener, "utf-8")).toContain(
      `content="0;url=${server.url}?key=${server.key}"`
    );
    server.stop(true);
    expect([existsSync(file), existsSync(server.opener)]).toEqual([
      false,
      false,
    ]);
  });

  test("every POST and PUT is JSON only, as another site's page can't send that without asking first: one check, one answer", async () => {
    const quit: string[] = [];
    const { send } = await start(fixture(), { quit: () => quit.push("quit") });
    for (const route of [
      "POST /api/quit",
      "POST /api/projects",
      "POST /api/pick",
      "POST /api/open",
      "POST /api/draw",
      "PUT /api/sessions/active",
      "POST /api/notes",
      "POST /api/notes/resolve",
      "POST /api/marks",
      "POST /api/marks/merge",
      "POST /api/prs/merge",
      "POST /api/prs/restack",
      "POST /api/prs/cleanup",
      "POST /api/prs/checkout",
      "POST /api/linked",
      "POST /api/linked/dismiss",
      "POST /api/links",
      "POST /api/hunk",
      "POST /api/launch",
      "POST /api/suggestion",
    ]) {
      const [method, path] = route.split(" ") as [string, string];
      for (const headers of [{ "content-type": "text/plain" }, {}] as Record<
        string,
        string
      >[]) {
        const r = await send(method, path, "{}", headers);
        expect([route, r.status, (await r.json()).error]).toEqual([
          route,
          415,
          "send it as application/json",
        ]);
      }
    }
    await sleep(50);
    expect(quit).toEqual([]);
  });

  test("listens on 127.0.0.1 only", async () => {
    expect((await start(fixture())).server.hostname).toBe("127.0.0.1");
  });

  test("serves the build, and its index.html for any other path", async () => {
    const { get } = await start(fixture());
    const page = async (path: string) => {
      const r = await get(path);
      return [
        r.status,
        r.headers.get("content-type")?.split(";")[0],
        await r.text(),
      ];
    };
    const index = [200, "text/html", "<!doctype html><p>treefy</p>"];
    expect(await page("/")).toEqual(index);
    expect(await page("/app.js")).toEqual([
      200,
      "text/javascript",
      "console.log(1)\n",
    ]);
    expect(await page("/review/branch:wt%2Fsend")).toEqual(index);
    expect(await page("/none.js")).toEqual(index);
    expect(await page("/api")).toEqual(index);
  });

  test("no static path leaves the build", async () => {
    const { get } = await start(fixture());
    for (const path of [
      "/..%2Fsecret.txt",
      "/..%5Csecret.txt",
      "/%2e%2e/secret.txt",
      "/../secret.txt",
      "/x/%2E%2E%2F%2E%2E%2Fsecret.txt",
    ]) {
      expect(await (await get(path)).text()).not.toContain("TOP SECRET");
    }
    expect((await get("/..%2Fsecret.txt")).status).toBe(400);
  });

  test("without a build, it says how to make one", async () => {
    await expect(
      serve({ root: fixture(), port: 0, dist: scratch() })
    ).rejects.toThrow(/no build in .*: run `pnpm build` in apps\/local\//);
  });
});

describe("getting around the code", () => {
  /** The fixture, with a submodule and a file git doesn't track. */
  const workspace = () => {
    const dir = fixture();
    git(
      dir,
      "submodule",
      "add",
      "-q",
      repo({ "lib.ts": "export const load = () => 1\n" }),
      "lib"
    );
    git(dir, "commit", "-qm", "lib");
    write(dir, { "loose.ts": "loose\n" });
    return dir;
  };
  const code = async () => ({
    ...(await import("./modules/code/code")),
    ...(await import("./shared/io")),
  });

  test("/api/files: every file the repo tracks, its submodules' too, the untracked ones not; cut at a cap, saying so", async () => {
    const dir = workspace();
    const { json } = await start(dir);
    expect(await json("/api/files")).toEqual({
      files: [
        ".gitmodules",
        "README.md",
        "docs/job.md",
        "lib/lib.ts",
        "src/job.ts",
      ],
      cut: false,
    });
    const { files, io } = await code();
    expect(await files(io, dir, 2)).toEqual({
      files: [".gitmodules", "README.md"],
      cut: true,
    });
  });

  /** A repo whose job calls a mail defined twice, a doc headed by a name, and a branch that changes the mail. */
  const MAILER = t(
    "export function mail(to: string) {",
    "  return to",
    "}",
    ""
  );
  const calls = () => {
    const dir = repo({
      "src/job.ts": t(
        'import { mail } from "./mail"',
        "export function send(batch: string[]) {",
        "  return mail(batch.join())",
        "}",
        ""
      ),
      "src/mail.ts": MAILER,
      "lib/mail.ts": t("export const mail = (to: string) => to", ""),
      "docs/send.md": t("# send", "", "Call send to mail a batch.", ""),
    });
    branch(dir, "wt/mail", {
      "src/mail.ts": MAILER.replace(
        "to: string",
        'to: string, cc = ""'
      ).replace("return to", "return to + cc"),
    });
    return dir;
  };
  const at = (hits: { path: string; line: number }[]) =>
    hits.map((h) => `${h.path}:${h.line}`);

  test("/api/defs: where a name is defined, by the core's finder over the files git grep -w turns up; the file asked from first, then its neighbors", async () => {
    const dir = calls();
    const { json } = await start(dir);
    const mail = await json("/api/defs?name=mail&from=src/job.ts");
    expect(mail).toEqual({
      defs: [
        {
          path: "src/mail.ts",
          lines: [1, 3],
          text: MAILER.trimEnd(),
          cut: false,
        },
        {
          path: "lib/mail.ts",
          lines: [1, 1],
          text: "export const mail = (to: string) => to",
          cut: false,
        },
      ],
      cut: false,
    });
    // A call is no definition; a doc's heading is one, by name, after the code asked from
    expect(
      (await json("/api/defs?name=send&from=src/job.ts")).defs.map(
        (d: { path: string; lines: number[] }) => [d.path, d.lines]
      )
    ).toEqual([
      ["src/job.ts", [2, 4]],
      ["docs/send.md", [1, 1]],
    ]);
    expect(await json("/api/defs?name=batch")).toEqual({
      defs: [],
      cut: false,
    });
    // Either side of a review
    const head = await json(
      "/api/defs?name=mail&from=src/job.ts&entry=branch:wt/mail&side=head"
    );
    expect(head.defs[0].text).toContain('cc = ""');
    expect(
      (
        await json(
          "/api/defs?name=mail&from=src/job.ts&entry=branch:wt/mail&side=base"
        )
      ).defs[0].text
    ).toBe(MAILER.trimEnd());
  });

  test("/api/defs: a long definition is cut to its first lines, and more files than it reads say so", async () => {
    const dir = repo({
      "src/long.ts": t(
        "export function long() {",
        ...Array.from({ length: 200 }, (_, i) => `  const x${i} = ${i}`),
        "}",
        ""
      ),
      ...Object.fromEntries(
        Array.from({ length: 25 }, (_, i) => [
          `src/m${i}.ts`,
          `export const m = ${i}\n`,
        ])
      ),
    });
    const { json } = await start(dir);
    const long = (await json("/api/defs?name=long")).defs[0];
    expect([long.lines, long.text.split("\n").length, long.cut]).toEqual([
      [1, 202],
      120,
      true,
    ]);
    const many = await json("/api/defs?name=m");
    expect([many.defs.length, many.cut]).toEqual([10, true]);
  });

  test("/api/grep: the lines that hold a pattern, as words, in any case unless asked, or as a regular expression; in the paths asked", async () => {
    const dir = calls();
    const { json } = await start(dir);
    expect(
      at((await json("/api/grep?pattern=mail&word=1&case=1")).hits)
    ).toEqual([
      "docs/send.md:3",
      "lib/mail.ts:1",
      "src/job.ts:1",
      "src/job.ts:3",
      "src/mail.ts:1",
    ]);
    expect(
      (await json("/api/grep?pattern=mail&word=1&case=1")).hits[3]
    ).toEqual({
      path: "src/job.ts",
      line: 3,
      text: "  return mail(batch.join())",
    });
    expect(at((await json("/api/grep?pattern=MAIL&word=1")).hits)).toHaveLength(
      5
    );
    expect((await json("/api/grep?pattern=MAIL&word=1&case=1")).hits).toEqual(
      []
    );
    expect(at((await json("/api/grep?pattern=ail(")).hits)).toEqual([
      "src/job.ts:3",
      "src/mail.ts:1",
    ]);
    expect(
      at(
        (
          await json(
            `/api/grep?pattern=${encodeURIComponent("^export (function|const) m")}&regex=1`
          )
        ).hits
      )
    ).toEqual(["lib/mail.ts:1", "src/mail.ts:1"]);
    expect(
      at((await json("/api/grep?pattern=mail&path=lib/&path=docs/")).hits)
    ).toEqual(["docs/send.md:3", "lib/mail.ts:1"]);
    expect(
      at(
        (
          await json(
            `/api/grep?pattern=mail&path=${encodeURIComponent("*.md")}`
          )
        ).hits
      )
    ).toEqual(["docs/send.md:3"]);
    // Either side of a review; a worktree's files git doesn't track yet too
    expect(
      at(
        (
          await json(
            "/api/grep?pattern=cc&word=1&entry=branch:wt/mail&side=head"
          )
        ).hits
      )
    ).toEqual(["src/mail.ts:1", "src/mail.ts:2"]);
    expect(
      (await json("/api/grep?pattern=cc&word=1&entry=branch:wt/mail&side=base"))
        .hits
    ).toEqual([]);
    write(dir, { "src/new.ts": 'mail("x")\n' });
    expect(
      at((await json("/api/grep?pattern=mail&path=src/new.ts")).hits)
    ).toEqual([]);
    expect(
      at(
        (
          await json(
            `/api/grep?pattern=mail&path=src/new.ts&entry=${encodeURIComponent(`worktree:${dir}`)}&side=head`
          )
        ).hits
      )
    ).toEqual(["src/new.ts:1"]);
  });

  test("/api/grep: a submodule's files are searched; hits are cut per file and in all, saying so", async () => {
    const dir = workspace();
    const { json } = await start(dir);
    expect(at((await json("/api/grep?pattern=load&word=1")).hits)).toEqual([
      "lib/lib.ts:1",
    ]);
    const { grep } = await code();
    const many = repo({ "a.ts": "x\nx\nx\n", "b.ts": "x\n", "c.ts": "x\n" });
    expect(
      await grep(many, { pattern: "x" }, undefined, {
        hits: 10,
        perFile: 2,
      })
    ).toEqual({
      hits: [
        { path: "a.ts", line: 1, text: "x" },
        { path: "a.ts", line: 2, text: "x" },
        { path: "b.ts", line: 1, text: "x" },
        { path: "c.ts", line: 1, text: "x" },
      ],
      cut: true,
    });
    expect(
      (
        await grep(many, { pattern: "x" }, undefined, {
          hits: 2,
          perFile: 5,
        })
      ).hits
    ).toHaveLength(2);
    expect(
      (
        await grep(many, { pattern: "x" }, undefined, {
          hits: 5,
          perFile: 5,
        })
      ).cut
    ).toBe(false);
    const wide = repo({
      "w.ts": `${"y".repeat(1000)}\n${"z".repeat(5000)} needle ${"z".repeat(5000)}\n`,
    });
    expect((await grep(wide, { pattern: "y" })).hits[0]!.text).toBe(
      `${"y".repeat(400)}…`
    );
    // A long line is cut around its first match
    const far = (await grep(wide, { pattern: "needle" })).hits[0]!.text;
    expect([
      far.length,
      far.indexOf("needle"),
      far.startsWith("…"),
      far.endsWith("…"),
    ]).toEqual([402, 81, true, true]);
  });

  test("/api/grep reads git's lines as they come and ends git once it has the hits it shows, or once a newer search supersedes it", async () => {
    const { grep, gitLines } = await code();
    const big = repo({ "a.ts": "x\n".repeat(200_000) });
    // Its lines handed over as they come: git is ended at the first no, not read to its end
    const seen: string[] = [];
    await gitLines(["-C", big, "grep", "-n", "-e", "x"], (l) => {
      seen.push(l);
      return seen.length < 3;
    });
    expect(seen).toEqual(["a.ts:1:x", "a.ts:2:x", "a.ts:3:x"]);
    expect(
      await grep(big, { pattern: "x" }, undefined, {
        hits: 2,
        perFile: 1_000_000,
      })
    ).toEqual({
      hits: [
        { path: "a.ts", line: 1, text: "x" },
        { path: "a.ts", line: 2, text: "x" },
      ],
      cut: true,
    });
    // A search superseded: its signal ends git, and it says so rather than answer
    const gone = new AbortController();
    const search = grep(big, { pattern: "x" }, undefined, {}, gone.signal);
    gone.abort();
    await expect(search).rejects.toThrow(/abort/i);
    // git's own refusal, in its words
    await expect(
      gitLines(["-C", big, "grep", "-E", "-e", "("], () => true)
    ).rejects.toThrow();
  });

  test("/api/grep and /api/defs refuse a bad request: 400 for a missing or bad pattern or name, an unsafe path or a side missing", async () => {
    const { get } = await start(calls());
    const status = async (path: string) => {
      const r = await get(path);
      expect((await r.json()).error).toBeTypeOf("string");
      return r.status;
    };
    for (const bad of [
      "/api/grep",
      "/api/grep?pattern=",
      `/api/grep?pattern=${"x".repeat(501)}`,
      "/api/grep?pattern=(&regex=1",
      "/api/grep?pattern=x&path=..%2Fx",
      "/api/grep?pattern=x&path=%2Fetc",
      `/api/grep?pattern=x&path=${encodeURIComponent(":(top)x")}`,
      "/api/grep?pattern=x&entry=branch:wt/mail",
      "/api/defs",
      "/api/defs?name=a%20b",
      "/api/defs?name=--all",
      "/api/defs?name=a.b",
      "/api/defs?name=x&from=..%2Fx",
      "/api/defs?name=x&entry=branch:wt/mail&side=middle",
    ]) {
      expect([bad, await status(bad)]).toEqual([bad, 400]);
    }
    expect(
      await status("/api/grep?pattern=x&entry=branch:nope&side=head")
    ).toBe(404);
  });

  test("/api/project: the repo's folder, to open a file in an editor, and its GitHub page when origin is on GitHub, never with a password", async () => {
    const dir = calls();
    git(dir, "remote", "add", "origin", "git@github.com:someone/sample.git");
    const wt = `${scratch()}/wt-mail`;
    git(dir, "worktree", "add", "-q", wt, "wt/mail");
    const p = await (await start(dir)).json("/api/project");
    expect([p.root, p.github]).toEqual([
      dir,
      "https://github.com/someone/sample",
    ]);
    // A branch checked out in a worktree is edited there
    expect(
      p.entries.find((e: { id: string }) => e.id === "branch:wt/mail").worktree
    ).toBe(wt);
    expect(
      (await (await start(fixture())).json("/api/project")).github
    ).toBeUndefined();
    const { github } = await import("./shared/data");
    expect(
      [
        "https://github.com/someone/sample.git",
        "https://someone:secret@github.com/someone/sample",
        "ssh://git@github.com/someone/sample.git",
        "git@github.com:someone/sample",
        "https://gitlab.com/someone/sample.git",
        "https://github.com/someone",
        "",
      ].map(github)
    ).toEqual([
      "https://github.com/someone/sample",
      "https://github.com/someone/sample",
      "https://github.com/someone/sample",
      "https://github.com/someone/sample",
      undefined,
      undefined,
      undefined,
    ]);
  });

  /** A file three commits wrote: the base, a change to its second line, and a change of the third's indent alone. */
  const blamed = () => {
    const dir = repo({ "src/job.ts": t("one", "two", "three", "") });
    const second = commit(
      dir,
      { "src/job.ts": t("one", "TWO", "three", "") },
      "second"
    );
    commit(dir, { "src/job.ts": t("one", "TWO", "  three", "") }, "spaces");
    return { dir, base: git(dir, "rev-parse", "HEAD~2").trim(), second };
  };
  const who = (
    b: { lines: { rev: string; from: number; text: string }[] },
    revs: Record<string, string>
  ) =>
    b.lines.map(
      (l) => `${revs[l.rev] ?? l.rev.slice(0, 7)}:${l.from}:${l.text}`
    );

  test("/api/blame: each line by the commit that last changed it, whitespace and moves aside, each commit with the one before it", async () => {
    const { dir, base, second } = blamed();
    const { json } = await start(dir);
    const revs = { [base]: "base", [second]: "second" };
    const b = await json("/api/blame?path=src/job.ts");
    expect([who(b, revs), b.cut]).toEqual([
      ["base:1:one", "second:2:TWO", "base:3:  three"],
      false,
    ]);
    expect(b.commits[second]).toEqual({
      short: second.slice(0, 7),
      subject: "second",
      author: "t",
      date: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
      previous: { rev: base, path: "src/job.ts" },
    });
    expect(b.commits[base].previous).toBeUndefined();
    // The blame before a change: the file at the commit before it, by its lines then
    expect(
      who(await json(`/api/blame?path=src/job.ts&rev=${base}`), revs)
    ).toEqual(["base:1:one", "base:2:two", "base:3:three"]);
    // What isn't committed yet
    write(dir, { "src/job.ts": t("ONE", "TWO", "  three", "") });
    const now = await json("/api/blame?path=src/job.ts");
    expect([now.lines[0].rev, now.commits[now.lines[0].rev].subject]).toEqual([
      "0".repeat(40),
      "Not committed yet",
    ]);
  });

  test("/api/blame: the commits .git-blame-ignore-revs names are skipped; a review's side, and a submodule's file, are blamed where they are", async () => {
    const { dir, base, second } = blamed();
    write(dir, { ".git-blame-ignore-revs": `${second}\n` });
    expect(
      who(await (await start(dir)).json("/api/blame?path=src/job.ts"), {
        [base]: "base",
      })
    ).toEqual(["base:1:one", "base:2:TWO", "base:3:  three"]);
    const f = fixture();
    const { json } = await start(f);
    expect(
      (
        await json("/api/blame?path=src/job.ts&entry=branch:wt/send&side=head")
      ).lines.map((l: { text: string }) => l.text)
    ).toEqual(SEND.trimEnd().split("\n"));
    const w = workspace();
    expect(
      (await (await start(w)).json("/api/blame?path=lib/lib.ts")).lines.map(
        (l: { text: string }) => l.text
      )
    ).toEqual(["export const load = () => 1"]);
    const { blame, io } = await code();
    expect(await blame(io, dir, "src/job.ts", undefined, 2)).toMatchObject({
      lines: [{ text: "one" }, { text: "TWO" }],
      cut: true,
    });
  });

  test("/api/blame refuses a bad request: 400 for a path missing or unsafe, a rev that is no commit id, a side missing; 404 for a file not there", async () => {
    const { get } = await start(blamed().dir);
    for (const bad of [
      "/api/blame",
      "/api/blame?path=..%2Fx",
      "/api/blame?path=src/job.ts&rev=HEAD",
      "/api/blame?path=src/job.ts&rev=--all",
      "/api/blame?path=src/job.ts&entry=commit:abc",
    ]) {
      expect([bad, (await get(bad)).status]).toEqual([bad, 400]);
    }
    expect((await get("/api/blame?path=src/none.ts")).status).toBe(404);
  });

  /** Two functions changed one at a time, then a line put above them both. */
  const lived = () => {
    const dir = repo({
      "src/job.ts": t(
        "export function send() {",
        "  return 1",
        "}",
        "",
        "export function mail() {",
        "  return 2",
        "}",
        ""
      ),
    });
    commit(
      dir,
      {
        "src/job.ts": t(
          "export function send() {",
          "  return 10",
          "}",
          "",
          "export function mail() {",
          "  return 2",
          "}",
          ""
        ),
      },
      "send changes"
    );
    commit(
      dir,
      {
        "src/job.ts": t(
          "export function send() {",
          "  return 10",
          "}",
          "",
          "export function mail() {",
          "  return 20",
          "}",
          ""
        ),
      },
      "mail changes"
    );
    commit(
      dir,
      {
        "src/job.ts": t(
          "// jobs",
          "export function send() {",
          "  return 10",
          "}",
          "",
          "export function mail() {",
          "  return 20",
          "}",
          ""
        ),
      },
      "top"
    );
    return dir;
  };
  const subjects = (h: { commits: { subject: string }[] }) =>
    h.commits.map((c) => c.subject);

  test("/api/history: the commits that changed some lines, by git log -L, followed as they move; or a symbol's, its lines as the core finds them", async () => {
    const dir = lived();
    branch(dir, "wt/send", {
      "src/job.ts": t(
        "// jobs",
        "export function send() {",
        "  return 100",
        "}",
        "",
        "export function mail() {",
        "  return 20",
        "}",
        ""
      ),
    });
    const { json } = await start(dir);
    // "top" added the comment right above send, which is part of it
    expect(
      subjects(await json("/api/history?path=src/job.ts&symbol=send"))
    ).toEqual(["top", "send changes", "base"]);
    expect(
      await json("/api/history?path=src/job.ts&symbol=mail")
    ).toMatchObject({ lines: [6, 8], cut: false });
    expect(
      subjects(await json("/api/history?path=src/job.ts&symbol=mail"))
    ).toEqual(["mail changes", "base"]);
    expect(
      subjects(await json("/api/history?path=src/job.ts&lines=1,1"))
    ).toEqual(["top"]);
    // From a side of a review
    expect(
      subjects(
        await json(
          "/api/history?path=src/job.ts&symbol=send&entry=branch:wt/send&side=head"
        )
      )
    ).toEqual(["wt/send", "top", "send changes", "base"]);
    const { history, io } = await code();
    expect(
      await history(io, dir, "src/job.ts", { symbol: "send" }, undefined, 1)
    ).toMatchObject({ commits: [{ subject: "top" }], cut: true });
  });

  test("/api/history refuses a bad request: 400 for a path, lines or symbol amiss; 404 for a symbol not there; lines past the end read to it", async () => {
    const { get, json } = await start(lived());
    for (const bad of [
      "/api/history?path=src/job.ts",
      "/api/history?path=..%2Fx&lines=1,1",
      "/api/history?path=src/job.ts&lines=0,1",
      "/api/history?path=src/job.ts&lines=3,2",
      "/api/history?path=src/job.ts&lines=1",
      "/api/history?path=src/job.ts&symbol=a%20b",
      "/api/history?path=src/none.ts&lines=1,1",
    ]) {
      expect([bad, (await get(bad)).status]).toEqual([bad, 400]);
    }
    expect((await get("/api/history?path=src/job.ts&symbol=nope")).status).toBe(
      404
    );
    expect(
      subjects(await json("/api/history?path=src/job.ts&lines=1,999"))
    ).toEqual(["top", "mail changes", "send changes", "base"]);
  });

  /** A retry added, written about, then dropped. */
  const searched = () => {
    const dir = repo({
      "src/job.ts": "export function send() {}\n",
      "docs/a.md": "x\n",
    });
    commit(
      dir,
      { "src/job.ts": "export function send() { retryOnce() }\n" },
      "add a retry"
    );
    commit(dir, { "docs/a.md": "retryOnce is gone\n" }, "doc it");
    commit(
      dir,
      { "src/job.ts": "export function send() {}\n" },
      "drop the Retry"
    );
    return dir;
  };

  test("/api/commits: history search, by git log -G for what the lines added or removed held, --grep for the message, in the paths asked", async () => {
    const dir = searched();
    const { json } = await start(dir);
    expect(subjects(await json("/api/commits?contents=retryOnce"))).toEqual([
      "drop the Retry",
      "doc it",
      "add a retry",
    ]);
    expect(
      subjects(await json("/api/commits?contents=retryOnce&path=src/"))
    ).toEqual(["drop the Retry", "add a retry"]);
    // As written, not as a regular expression
    expect(
      subjects(
        await json(`/api/commits?contents=${encodeURIComponent("retryOnce()")}`)
      )
    ).toEqual(["drop the Retry", "add a retry"]);
    expect(subjects(await json("/api/commits?message=retry"))).toEqual([
      "drop the Retry",
      "add a retry",
    ]);
    expect(
      subjects(
        await json("/api/commits?message=retry&contents=retryOnce&path=docs/")
      )
    ).toEqual([]);
    const { commitsWith } = await code();
    expect(await commitsWith(dir, { contents: "retryOnce" }, 2)).toMatchObject({
      commits: [{ subject: "drop the Retry" }, { subject: "doc it" }],
      cut: true,
    });
  });

  test("/api/commits refuses a bad request: 400 for nothing to look for, too long a word, or an unsafe path", async () => {
    const { get } = await start(searched());
    for (const bad of [
      "/api/commits",
      "/api/commits?path=src/",
      `/api/commits?contents=${"x".repeat(501)}`,
      "/api/commits?contents=x&path=..%2Fx",
      `/api/commits?contents=x&path=${encodeURIComponent(":(top)x")}`,
    ]) {
      expect([bad, (await get(bad)).status]).toEqual([bad, 400]);
    }
  });

  test("/api/commits: a newer search in the repo stops the one still running, as its request's end does; git ended, never read to its end", async () => {
    // A long history, each commit changing every line, so git log -G takes a while
    const dir = repo({ "a.ts": "0\n" });
    let stream = "";
    for (let i = 1; i <= 2000; i++) {
      const text = Array.from({ length: 200 }, (_, k) => `${k} ${i}`).join(
        "\n"
      );
      stream += `commit refs/heads/main\ncommitter t <t@t> ${1_700_000_000 + i} +0000\ndata 2\nc\n${i === 1 ? "from refs/heads/main^0\n" : ""}M 644 inline a.ts\ndata ${Buffer.byteLength(text)}\n${text}\n\n`;
    }
    execFileSync("git", ["-C", dir, "fast-import", "--quiet"], {
      input: stream,
    });
    const { commitsWith } = await code();
    const gone = new AbortController();
    const search = commitsWith(dir, { contents: "nowhere" }, 50, gone.signal);
    gone.abort();
    await expect(search).rejects.toThrow(/abort/i);
    const { get } = await start(dir);
    const answers = await Promise.all(
      ["nowhere", "elsewhere"].map(
        async (w) => (await get(`/api/commits?contents=${w}`)).status
      )
    );
    expect(answers.sort()).toEqual([200, 400]);
  });
});

describe("keep: a copy kept, answered at once, and a build behind it", () => {
  test("an ask made while a build runs gets a build that starts after it, so a change made meanwhile shows", async () => {
    let state = 1;
    let release = () => {};
    let wait = Promise.resolve();
    const k = keep(async () => {
      const seen = state;
      await wait;
      return { state: seen };
    });
    expect(await (await k.answer("")).json()).toEqual({ state: 1 });
    // A slow build starts behind the next ask, reading the repo as it is
    wait = new Promise((r) => (release = r));
    await k.answer("");
    // A change lands while it runs; the page, told, asks again, then after the tag it was given
    state = 2;
    const told = await k.answer("");
    const after = k.answer(told.headers.get("x-treefy-kept")!);
    release();
    const fresh = await after;
    expect([
      fresh.status,
      fresh.status === 200 && (await fresh.json()),
    ]).toEqual([200, { state: 2 }]);
  });
});
