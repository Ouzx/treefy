// The server's tests' fixture: a server on a scratch config, asked as a browser asks, and the repos and notes the tests read
import { request } from "node:http";
import { basename } from "node:path";
import { Readable } from "node:stream";

import {
  branch,
  commit,
  repo,
  scratch,
  t,
  write,
} from "@treefy/core/test/fixture";
import { afterAll } from "vitest";

import type { Note } from "../app/types";
import type { Gh } from "../modules/prs/prs";
import { serve } from "../server";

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

export const JOB = t(
  "export function send(batch: string[]) {",
  "  return batch.length",
  "}",
  ""
);
export const SEND = JOB.replace("batch.length", "batch.length > 0");
export const DOC = t(
  "# Uploads",
  "",
  "```text",
  "Upload job (src/job.ts)",
  "└── send it → src/job.ts#send",
  "```",
  ""
);
export const MAIL = t(
  "export function mail(to: string) {",
  "  return to",
  "}",
  ""
);

/** A fake build: an index.html, a script and one named by its hash, in a folder that also holds a file outside it. */
export const build = () =>
  write(scratch(), {
    "dist/index.html": "<!doctype html><p>treefy</p>",
    "dist/app.js": "console.log(1)\n",
    "dist/app-CbSZ4HVD.js": "console.log(2)\n",
    "secret.txt": "TOP SECRET\n",
  });

export const servers: { stop(force?: boolean): unknown }[] = [];

afterAll(() => {
  for (const s of servers) {
    s.stop(true);
  }
});

/** Asks the server as a browser would, through node's http, so every header goes as given: fetch sets Host itself. */
export const ask = (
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
export const start = async (
  root: string,
  {
    config = scratch(),
    data = scratch(),
    gh,
    fetch,
    pick,
    show,
    front,
    launch,
    visit,
    warm = false,
    quit,
  }: {
    config?: string;
    data?: string;
    gh?: Gh;
    fetch?: (top: string) => Promise<boolean>;
    pick?: () => Promise<string | undefined>;
    show?: (url: string) => void;
    front?: (on: boolean) => void;
    launch?: (path: string) => void;
    visit?: (url: string) => Promise<boolean>;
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
    // Never a remote's fetch for real in a test: none, unless a test gives its own
    fetch: fetch ?? (async () => false),
    pick,
    show,
    front,
    // Never the OS's opener for real in a test: one that opens nothing, unless a test gives its own
    launch: launch ?? (() => {}),
    visit: visit ?? (async () => true),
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
export const PR = {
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

export const NOTE: Note = {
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
export const fixture = () => {
  const dir = repo({ "src/job.ts": JOB, "docs/job.md": DOC });
  branch(dir, "wt/send", { "src/job.ts": SEND });
  commit(dir, { "README.md": "treefy\n" }, "readme");
  write(dir, { "src/job.ts": "on disk\n" });
  return dir;
};

/** Another repo, with a branch of the same name that changes another file. */
export const other = (dir = scratch()) => {
  repo({ "src/mail.ts": MAIL }, dir);
  branch(dir, "wt/send", {
    "src/mail.ts": MAIL.replace("return to", "return to.trim()"),
  });
  return dir;
};
