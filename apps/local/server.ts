import { execFile, spawn } from "node:child_process";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir, tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, relative } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import {
  docDiff,
  parse,
  patch,
  review,
  symbolLines,
  targetOf,
  treeDoc,
} from "@treefy/core";
import type { Hunk, Review } from "@treefy/core";

import { docView, factsOf } from "./app/lib/derive";
import { units } from "./app/lib/marks";
import { outlineOf } from "./app/lib/outline";
import { model, places } from "./app/lib/tree";
import { applied, KINDS_OF_NOTE, merged } from "./app/types";
import type {
  Note,
  NoteKind,
  PrLink,
  ReviewChange,
  Reviewed,
  Side,
} from "./app/types";
import { asset, built, embedded } from "./assets";
import { atlasFacts } from "./atlas";
import { build, fresh, sources } from "./build";
import { blame, commitsWith, definitions, files, grep, history } from "./code";
import { commitsOf, file, log, project as projectOf, safe } from "./data";
import { io } from "./io";
import { lanes as lanesOf } from "./lanes";
import {
  activate,
  active,
  deleteLink,
  deleteNote,
  got,
  home,
  ID,
  links,
  noteById,
  notes,
  put,
  putText,
  reviewed,
  saveLink,
  saveNote,
  saveReviewed,
  sessions,
  tour,
} from "./notes";
import { showApp } from "./open";
import { act, gh as ghCli, prGraph, Refusal } from "./prs";
import type { Gh } from "./prs";
import { watchRepo, watchReview } from "./watch";

const fail = (status: number, error: string) =>
  Response.json({ error }, { status });
/** A short name for some text, as a tag or a folder's name. */
const hashOf = (text: string) =>
  createHash("sha256").update(text).digest("base64url").slice(0, 16);
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A PR as notes and links name one: pr:<number>, or a branch with none, branch:<name>. */
const PR = /^(pr:\d{1,9}|branch:\S{1,250})$/;

const ISO =
  /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/;

/** Why a request's body is no Note, or undefined when it is one: no key it doesn't know, each of its type and in its bounds, the anchor's paths in the repo. */
function flaw(x: unknown): string | undefined {
  const object = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v);
  const string = (v: unknown, max = Infinity): v is string =>
    typeof v === "string" && v.length <= max;
  const date = (v: unknown) =>
    string(v) && ISO.test(v) && !Number.isNaN(Date.parse(v));
  if (!object(x)) {
    return "a note is a JSON object";
  }
  // A place: a node, lines of a file, a PR, and the words picked there
  const place = (at: unknown, name: string): string | undefined => {
    if (!object(at)) {
      return `${name} is an object`;
    }
    const extra = Object.keys(at).filter(
      (k) =>
        !["doc", "node", "file", "lines", "symbol", "pr", "quote"].includes(k)
    );
    if (extra.length) {
      return `a note has no ${extra.map((k) => `${name}.${k}`).join(", ")}`;
    }
    for (const k of ["doc", "node", "file", "symbol"]) {
      if (at[k] !== undefined && !string(at[k])) {
        return `${name}.${k} is a string`;
      }
    }
    for (const k of ["doc", "file"]) {
      if (at[k] !== undefined && !safe(at[k] as string)) {
        return `${name}.${k} is not a path in the repo`;
      }
    }
    if (at.pr !== undefined && !(string(at.pr) && PR.test(at.pr))) {
      return `${name}.pr is a PR, pr:<number>, or a branch, branch:<name>`;
    }
    if (at.quote !== undefined && !string(at.quote, 20_000)) {
      return `${name}.quote is at most 20000 characters`;
    }
    const l = at.lines;
    if (
      l !== undefined &&
      !(
        Array.isArray(l) &&
        l.length === 2 &&
        l.every(Number.isInteger) &&
        l[0] >= 1 &&
        l[1] >= l[0]
      )
    ) {
      return `${name}.lines is [first, last], from line 1`;
    }
    return undefined;
  };
  const unknown = Object.keys(x).filter(
    (k) =>
      ![
        "id",
        "session",
        "entry",
        "at",
        "refs",
        "text",
        "created",
        "resolved",
        "reply",
        "kind",
        "suggest",
      ].includes(k)
  );
  if (unknown.length) {
    return `a note has no ${unknown.join(", ")}`;
  }
  if (!string(x.id) || !/^[A-Za-z0-9_-]{1,64}$/.test(x.id)) {
    return "id is 1 to 64 letters, digits, _ or -";
  }
  if (!string(x.session) || !ID.test(x.session)) {
    return "session is 1 to 64 letters, digits, _ or -";
  }
  if (x.entry !== undefined && (!string(x.entry, 512) || !x.entry)) {
    return "entry is 1 to 512 characters";
  }
  if (!string(x.text, 20_000)) {
    return "text is at most 20000 characters";
  }
  if (!date(x.created)) {
    return "created is an ISO 8601 date and time";
  }
  if (x.resolved !== undefined && !date(x.resolved)) {
    return "resolved is an ISO 8601 date and time";
  }
  if (x.reply !== undefined && !string(x.reply, 20_000)) {
    return "reply is at most 20000 characters";
  }
  if (x.refs !== undefined && !(Array.isArray(x.refs) && x.refs.length <= 20)) {
    return "refs is a list of at most 20 places";
  }
  if (x.kind !== undefined && !KINDS_OF_NOTE.includes(x.kind as NoteKind)) {
    return `kind is ${KINDS_OF_NOTE.join(", ")}`;
  }
  const sg = x.suggest as Record<string, unknown> | undefined;
  if (
    sg !== undefined &&
    !(
      object(sg) &&
      Object.keys(sg).sort().join(",") === "from,to" &&
      string(sg.from, 20_000) &&
      string(sg.to, 20_000)
    )
  ) {
    return 'suggest is {"from", "to"}: the lines as they read and as they should, each at most 20000 characters';
  }
  if (sg !== undefined && !(object(x.at) && x.at.file && x.at.lines)) {
    return "a suggestion is for lines of a file: at.file and at.lines";
  }
  for (const [at, name] of [
    [x.at, "at"],
    ...((x.refs as unknown[] | undefined) ?? []).map((r, i) => [
      r,
      `refs.${i}`,
    ]),
  ] as [unknown, string][]) {
    const why = place(at, name);
    if (why) {
      return why;
    }
  }
  return undefined;
}

/** Why a request's body is no ask for the core's reading of texts, or undefined when it is one: lists of texts, each in its bounds. */
function parseFlaw(x: unknown): string | undefined {
  const texts = (v: unknown, ok: (t: unknown) => boolean) =>
    v === undefined || (Array.isArray(v) && v.length <= 2000 && v.every(ok));
  const text = (t: unknown) => typeof t === "string" && t.length <= 4_000_000;
  if (
    typeof x !== "object" ||
    x === null ||
    Array.isArray(x) ||
    !Object.keys(x).every((k) => ["trees", "docs", "symbols"].includes(k))
  ) {
    return "an ask is {trees?, docs?, symbols?}";
  }
  const b = x as Record<string, unknown>;
  if (!texts(b.trees, text) || !texts(b.docs, text)) {
    return "trees and docs are lists of at most 2000 texts";
  }
  if (
    !texts(
      b.symbols,
      (s) =>
        typeof s === "object" &&
        s !== null &&
        text((s as { text?: unknown }).text) &&
        typeof (s as { symbol?: unknown }).symbol === "string" &&
        (s as { symbol: string }).symbol.length <= 500
    )
  ) {
    return "symbols are a list of {text, symbol}";
  }
  return undefined;
}

/**
 * Why a request's body is no change to an entry's review, or with `merge` no entries' reviews to merge in, by entry; undefined when it
 * is one: no key it doesn't know, each of its type and in its bounds, a file a path in the repo.
 */
function reviewFlaw(x: unknown, merge: boolean): string | undefined {
  const object = (v: unknown): v is Record<string, unknown> =>
    typeof v === "object" && v !== null && !Array.isArray(v);
  const string = (v: unknown, max = 5000): v is string =>
    typeof v === "string" && v.length <= max;
  const only = (v: Record<string, unknown>, keys: string[]) =>
    Object.keys(v).every((k) => keys.includes(k));
  const date = (v: unknown) =>
    string(v) && ISO.test(v) && !Number.isNaN(Date.parse(v));
  const entry = (v: unknown) => string(v, 512) && v !== "";
  // Marks, as a list or the keys of what each remembers: at most 20,000, each 1 to 5,000 characters
  const marks = (v: unknown) => {
    const keys = Array.isArray(v) ? v : object(v) ? Object.keys(v) : [];
    return (
      (Array.isArray(v) || object(v)) &&
      keys.length <= 20_000 &&
      keys.every((k) => string(k) && k !== "")
    );
  };
  const remembers = (v: unknown) =>
    object(v) &&
    Object.values(v).every(
      (m) =>
        object(m) &&
        only(m, ["rev", "at", "file", "lines"]) &&
        string(m.rev) &&
        date(m.at) &&
        (m.file === undefined || (string(m.file) && safe(m.file))) &&
        (m.lines === undefined ||
          (Array.isArray(m.lines) &&
            m.lines.every((l) => typeof l === "string")))
    );
  const answers = (v: unknown) =>
    object(v) &&
    Object.keys(v).length <= 20_000 &&
    Object.entries(v).every(([f, a]) => string(f, 20_000) && string(a, 20_000));
  const verdict = (v: unknown) =>
    object(v) &&
    only(v, ["kind", "rev", "at"]) &&
    (v.kind === "approved" || v.kind === "changes") &&
    string(v.rev) &&
    date(v.at);
  const seen = (v: unknown) =>
    object(v) && only(v, ["rev", "at"]) && string(v.rev) && date(v.at);
  /** The first check that fails says why, each run once those before it pass. */
  const first = (checks: [() => boolean, string][]) =>
    checks.find(([ok]) => !ok())?.[1];
  const MARKS = "marks are at most 20000, each 1 to 5000 characters";
  const MARKED =
    "what a mark remembers is {rev, at, file?, lines?}: its revision, an ISO 8601 date and time, a path in the repo, its lines";
  const ANSWERS =
    "answers are {<flag>: <answer>}, at most 20000, each at most 20000 characters";
  const VERDICT =
    'a verdict is {kind, rev, at}: "approved" or "changes", its revision, an ISO 8601 date and time';
  const SEEN = "seen is {rev, at}: a revision, an ISO 8601 date and time";
  if (merge) {
    if (!object(x) || Object.keys(x).length > 20_000) {
      return 'send {"<entry>": {"marks", "marked", "answers", "verdict"?, "seen"?}}, at most 20000 entries';
    }
    for (const [e, v] of Object.entries(x)) {
      const r = v as Record<string, unknown>;
      const why = first([
        [() => entry(e), "an entry is 1 to 512 characters"],
        [
          () =>
            object(v) &&
            only(r, ["marks", "marked", "answers", "verdict", "seen"]),
          `${e} is {"marks", "marked", "answers", "verdict"?, "seen"?}`,
        ],
        [
          () => Array.isArray(r.marks) && marks(r.marks) && marks(r.marked),
          `${e}: ${MARKS}`,
        ],
        [() => remembers(r.marked), `${e}: ${MARKED}`],
        [() => answers(r.answers), `${e}: ${ANSWERS}`],
        [
          () => r.verdict === undefined || verdict(r.verdict),
          `${e}: ${VERDICT}`,
        ],
        [() => r.seen === undefined || seen(r.seen), `${e}: ${SEEN}`],
      ]);
      if (why) {
        return why;
      }
    }
    return undefined;
  }
  const c = object(x) ? x : {};
  const keys = ["entry", "mark", "unmark", "answers", "verdict", "seen"];
  return first([
    [() => object(x), "a change is a JSON object"],
    [
      () => only(c, keys),
      `a change has no ${Object.keys(c)
        .filter((k) => !keys.includes(k))
        .join(", ")}`,
    ],
    [() => entry(c.entry), "entry is 1 to 512 characters"],
    [
      () => Object.keys(c).length > 1,
      "a change says what changes: mark, unmark, answers, verdict or seen",
    ],
    [
      () => c.mark === undefined || (object(c.mark) && marks(c.mark)),
      `mark is {<mark>: what it remembers}: ${MARKS}`,
    ],
    [() => c.mark === undefined || remembers(c.mark), MARKED],
    [
      () =>
        c.unmark === undefined || (Array.isArray(c.unmark) && marks(c.unmark)),
      `unmark is a list: ${MARKS}`,
    ],
    [() => c.answers === undefined || answers(c.answers), ANSWERS],
    [
      () => c.verdict === undefined || c.verdict === null || verdict(c.verdict),
      `${VERDICT}; null clears it`,
    ],
    [() => c.seen === undefined || seen(c.seen), SEEN],
  ]);
}

/** A hunk as a request carries it, checked whole: its numbers, what git wrote after its second @@, and its lines, each led by its mark, none breaking into a line of its own, as a second file's section would: only \n starts one for git apply, so a CRLF file's \r stays. */
const isHunk = (v: unknown): v is Hunk => {
  const h = v as Record<string, unknown>;
  return (
    typeof v === "object" &&
    v !== null &&
    !Array.isArray(v) &&
    Object.keys(h).sort().join(",") ===
      "context,lines,new,newLines,old,oldLines" &&
    ["old", "oldLines", "new", "newLines"].every(
      (k) => Number.isInteger(h[k]) && (h[k] as number) >= 0
    ) &&
    typeof h.context === "string" &&
    Array.isArray(h.lines) &&
    h.lines.length <= 50_000 &&
    !h.context.includes("\n") &&
    h.lines.every(
      (l) => typeof l === "string" && /^[-+ \\]/.test(l) && !l.includes("\n")
    )
  );
};
const sameHunk = (a: Hunk, b: Hunk) =>
  JSON.stringify([a.old, a.oldLines, a.new, a.newLines, a.context, a.lines]) ===
  JSON.stringify([b.old, b.oldLines, b.new, b.newLines, b.context, b.lines]);

/**
 * Applies one hunk to a file of a worktree, or undoes it: git apply, which checks its lines are where they should be. Throws when they
 * aren't: --numstat says what it applied, and says nothing when it can't.
 */
async function applyHunk(dir: string, path: string, h: Hunk, reverse: boolean) {
  const temp = join(
    tmpdir(),
    `treefy-${process.pid}-${Date.now().toString(36)}${Math.random().toString(36).slice(2)}.patch`
  );
  writeFileSync(
    temp,
    `--- a/${path}\n+++ b/${path}\n@@ -${h.old},${h.oldLines} +${h.new},${h.newLines} @@${h.context ? ` ${h.context}` : ""}\n${h.lines.join("\n")}\n`
  );
  try {
    const out = await io.git([
      "-C",
      dir,
      "apply",
      "--numstat",
      "--apply",
      "--whitespace=nowarn",
      ...(reverse ? ["-R"] : []),
      temp,
    ]);
    if (!out.trim()) {
      throw new Error(`${path} no longer holds those lines as they were`);
    }
  } finally {
    rmSync(temp, { force: true });
  }
}

/** Whether a folder is in the workspace a repo is served from, so a write never leaves it: its outermost repo is the repo's, as the notes' store is found. */
async function inside(top: string, dir: string) {
  try {
    return (await home(io, dir)).root === (await home(io, top)).root;
  } catch {
    return false;
  }
}

/**
 * The worktree a change's file is edited in, and the file's path there: a worktree's own folder; for a branch, the worktree that has it
 * out, in the repo (the top one or a submodule, by `repos`, the review's) that holds the file. A commit has none.
 */
async function worktreeFile(
  top: string,
  entry: string,
  file: string,
  repos: string[]
): Promise<{ dir: string; path: string }> {
  const target = await targetOf(io, top, entry);
  if (target.kind === "commit") {
    throw new Error("a commit's suggestion is the agent's to apply");
  }
  const repo = repos
    .filter((p) => !p || file.startsWith(`${p}/`))
    .sort((a, b) => b.length - a.length)[0];
  if (repo === undefined) {
    throw new Error(`${file} is in no repo of ${entry}`);
  }
  const path = repo ? file.slice(repo.length + 1) : file;
  if (target.kind === "worktree") {
    if (!(await inside(top, target.path))) {
      throw new Error(`${target.path} is no worktree here`);
    }
    return { dir: target.path, path };
  }
  const out = await io.git([
    "-C",
    repo ? join(top, repo) : top,
    "worktree",
    "list",
    "--porcelain",
  ]);
  const dir = out
    .split("\n\n")
    .find((w) => /^branch refs\/heads\/(.+)$/m.exec(w)?.[1] === target.name);
  const at = dir && /^worktree (.+)$/m.exec(dir)?.[1];
  if (!at) {
    throw new Error(
      `no worktree has ${target.name} out: apply it there by hand`
    );
  }
  return { dir: at, path };
}

/**
 * Builds the UI into `dist` when it has no build made from the code as it is: none yet, or one from before a pull changed the app.
 * Installs its packages first if they're missing, as in a plain clone (the plugin's): this app's and the core's alone, by pnpm.
 */
export async function ensureBuild(dir = import.meta.dirname) {
  // A binary carries its build
  if (embedded.files || fresh(join(dir, "dist"))) {
    return;
  }
  console.error(
    existsSync(join(dir, "dist", "index.html"))
      ? "treefy: the web UI changed since its build: building it again…"
      : "treefy: building the web UI once…"
  );
  if (!existsSync(join(dir, "node_modules", "vite"))) {
    const args = [
      "install",
      "--frozen-lockfile",
      "--filter",
      "@treefy/local...",
    ];
    await new Promise<void>((done, failed) =>
      execFile("pnpm", args, { cwd: dir }, (e, _, text) =>
        e
          ? failed(
              new Error(
                `pnpm ${args.join(" ")} failed in ${dir}: ${text.trim() || e.message}`
              )
            )
          : done()
      )
    );
  }
  await build(join(dir, "dist"));
}

// The code that makes the copies kept on disk: a copy another version of it made is never read. A binary has no source to read, so
// it carries its own name for it.
const VERSION =
  embedded.build ??
  hashOf(
    sources([
      "packages/core/src",
      ...readdirSync(import.meta.dirname)
        .filter((f) => f.endsWith(".ts"))
        .map((f) => `apps/local/${f}`),
    ])
  );

/** JSON already written out, with more headers. */
const sendJson = (body: string, headers: Record<string, string> = {}) =>
  new Response(body, {
    headers: { "content-type": "application/json", ...headers },
  });

/**
 * What a route answers from what it built last, so it answers at once: the first ask builds it; a later one gets the copy kept, its
 * tag in x-treefy-kept, and a build starts behind it, unless the copy is younger than `fresh` ms; an ask after a tag waits for the
 * build running, else makes one, and gets 204 when it came out the same. Every answer's tag is in x-treefy-tag. A build that fails
 * drops the copy, so the next ask says so too. With a `file`, each copy is written there too, and a server started later begins
 * from it, as old as can be.
 */
export function keep<T>(
  build: () => Promise<T>,
  fresh = 0,
  file?: () => Promise<string>
) {
  let last: { value: T; body: string; tag: string; at: number } | undefined;
  let running: Promise<NonNullable<typeof last>> | undefined;
  // The build after the one running, for the asks made while it ran: one that read the repo before them can't answer them
  let queued: Promise<NonNullable<typeof last>> | undefined;
  let read: Promise<void> | undefined;
  const load = () =>
    (read ??= (async () => {
      if (!file || last) {
        return;
      }
      try {
        const body = await readFile(await file(), "utf-8");
        last ??= {
          value: JSON.parse(body) as T,
          body,
          tag: hashOf(body),
          at: 0,
        };
      } catch {}
    })());
  const run = () =>
    (running ??= build()
      .then((value) => {
        const body = JSON.stringify(value);
        if (file) {
          void file()
            .then((path) => putText(path, body))
            .catch(() => {});
        }
        return (last = { value, body, tag: hashOf(body), at: Date.now() });
      })
      .catch((e: unknown) => {
        last = undefined;
        throw e;
      })
      .finally(() => (running = undefined)));
  /** A build that starts after now: a new one, else the one after the one running. */
  const anew = () =>
    running
      ? (queued ??= running
          .then(
            () => {},
            () => {}
          )
          .then(() => ((queued = undefined), run())))
      : run();
  return {
    /** The copy kept, else the one being built, else a new one. */
    value: async () => (await load(), last ?? (await run())).value,
    /** The answer to an ask: after a tag, the build behind it; with again, a new build. */
    async answer(after: string, again = false): Promise<Response> {
      await load();
      const tagged = (
        b: NonNullable<typeof last>,
        more: Record<string, string> = {}
      ) => sendJson(b.body, { "x-treefy-tag": b.tag, ...more });
      if (after) {
        const now = await (queued ?? running ?? run());
        return now.tag === after
          ? new Response(null, {
              status: 204,
              headers: { "x-treefy-tag": now.tag },
            })
          : tagged(now);
      }
      if (!last) {
        return tagged(await run());
      }
      if (again) {
        return tagged(await anew());
      }
      if (!running && Date.now() - last.at < fresh) {
        return tagged(last);
      }
      const kept = last;
      void anew().catch(() => {});
      return tagged(kept, { "x-treefy-kept": kept.tag });
    },
  };
}

/** Runs a program, its exit code and what it printed; undefined when there is no such program. */
const ran = (cmd: string, args: string[]) =>
  new Promise<{ code: number | null; out: string } | undefined>((done) => {
    const p = spawn(cmd, args, { stdio: ["ignore", "pipe", "ignore"] });
    let out = "";
    p.stdout.on("data", (c: Buffer) => (out += c));
    p.on("error", () => done(undefined));
    p.on("close", (code) => done({ code, out }));
  });

/** The OS's own folder dialog, which the local server opens: the folder picked, else undefined when it was closed. */
async function pickFolder(): Promise<string | undefined> {
  const title = "Connect a folder to treefy";
  const asks: [string, string[]][] =
    process.platform === "darwin"
      ? [
          [
            "osascript",
            ["-e", `POSIX path of (choose folder with prompt "${title}")`],
          ],
        ]
      : [
          ["zenity", ["--file-selection", "--directory", `--title=${title}`]],
          ["kdialog", ["--getexistingdirectory", homedir()]],
        ];
  for (const [cmd, args] of asks) {
    const r = await ran(cmd, args);
    if (!r) {
      continue;
    }
    const out = r.out.trim();
    return r.code === 0 && out ? out.replace(/(.)\/$/, "$1") : undefined;
  }
  throw new Error("no folder dialog here");
}

/** A request as fetch makes it, from one node's server took: its headers, and its body read whole (a local app's are small). */
async function requestOf(
  req: IncomingMessage,
  url: URL,
  gone: AbortSignal
): Promise<Request> {
  const headers = new Headers();
  for (const [k, v] of Object.entries(req.headers)) {
    for (const x of [v ?? []].flat()) {
      headers.append(k, x);
    }
  }
  const chunks: Buffer[] = [];
  if (req.method !== "GET" && req.method !== "HEAD") {
    for await (const c of req) {
      chunks.push(c as Buffer);
    }
  }
  return new Request(url, {
    method: req.method,
    headers,
    body: chunks.length ? Buffer.concat(chunks) : undefined,
    signal: gone,
  });
}

/** Writes a fetch Response to node's: its status and headers, then its body as it comes, until the page goes. */
async function send(res: ServerResponse, r: Response) {
  res.writeHead(r.status, Object.fromEntries(r.headers));
  const reader = r.body?.getReader();
  res.on("close", () => void reader?.cancel().catch(() => {}));
  for (
    let part = await reader?.read();
    part && !part.done && !res.destroyed;
    part = await reader!.read()
  ) {
    res.write(part.value);
  }
  res.end();
}

const TYPES: Record<string, string> = {
  html: "text/html;charset=utf-8",
  js: "text/javascript;charset=utf-8",
  css: "text/css;charset=utf-8",
  json: "application/json;charset=utf-8",
  svg: "image/svg+xml",
  png: "image/png",
  woff2: "font/woff2",
  txt: "text/plain;charset=utf-8",
};

/**
 * Serves the UI and its API on 127.0.0.1 only, for the repo at `root` and the ones connected to it, which a list kept for the user
 * outside any repo holds for the next time. Each repo's project, reviews and PRs are read ahead, unless `warm` is false. `dev`
 * serves the UI's source through Vite, with hot reload; else the build in `dist`, with its index.html for any path that
 * names no file there. `show` shows the app, given the opener page's file URL: in a browser's app window by default (open.ts).
 */
export async function serve({
  root,
  port = 8733,
  dev = false,
  dist = join(import.meta.dirname, "dist"),
  gh = ghCli,
  pick = pickFolder,
  show,
  warm = true,
}: {
  root: string;
  port?: number;
  dev?: boolean;
  dist?: string;
  gh?: Gh;
  pick?: () => Promise<string | undefined>;
  show?: (page: string) => void;
  warm?: boolean;
}) {
  if (!dev && !built(dist)) {
    throw new Error(`no build in ${dist}: run \`pnpm build\` in apps/local/`);
  }

  /** A repo it serves, by its top folder and the name it's served under, with its own store, project, reviews and PRs, each kept. */
  const repoAt = (top: string, name: string) => {
    // The notes and tours, in the store of the outermost repo around it, where the CLI keeps them too
    let homed: ReturnType<typeof home> | undefined;
    const store = () => (homed ??= home(io, top)).then((h) => h.store);
    // Its path from that repo's root, "" for its own: what the review file names it by, for every app
    const path = () =>
      (homed ??= home(io, top)).then((h) => relative(h.root, top));
    // The copies kept on disk: in the store, under this version of the code and this repo; other versions' go
    const disk = (key: string) => async () =>
      join(await cacheOf(await store()), hashOf(top), `${key}.json`);
    const project = keep(
      async () => ({ ...(await projectOf(io, top)), name }),
      0,
      disk("project")
    );
    // The PRs, read again behind the graph kept once it is a minute old
    const prs = keep(() => prGraph(io, top, gh), 60_000, disk("prs"));
    // Where the work stands: each branch against the base, read again behind the copy kept, as a project is
    const lanes = keep(() => lanesOf(io, top), 0, disk("lanes"));
    // Each entry's review: a commit's made once and kept for good; files read the one kept
    const reviews = new Map<string, ReturnType<typeof keep<Review>>>();
    const reviewOf = (id: string) => {
      let r = reviews.get(id);
      if (!r) {
        reviews.set(
          id,
          (r = keep(
            async () => review(io, top, await targetOf(io, top, id)),
            id.startsWith("commit:") ? Infinity : 0,
            disk(`review-${hashOf(id)}`)
          ))
        );
      }
      return r;
    };
    // Read ahead: the project, then each review it lists, one at a time, in its order; and the PRs
    const ahead = () => {
      void project
        .value()
        .then(async (p) => {
          for (const e of p.entries) {
            await reviewOf(e.id)
              .value()
              .catch(() => {});
          }
        })
        .catch(() => {});
      void prs.value().catch(() => {});
      void lanes.value().catch(() => {});
    };
    // Watched while a page listens: a change on disk or in git is told to every page, which asks again for what it shows; a change
    // to the review file, its own or another app's, is told apart, as the review alone is read again for it. Gives what is kept
    // once both watch
    let watched: { ready: Promise<unknown>; stop: () => void } | undefined;
    const watching = (on: boolean) => {
      if (on && !watched) {
        const repo = watchRepo(io, top, () => tell(name));
        const marks = watchReview(store(), () => tell(name, true));
        watched = {
          ready: Promise.all([repo.ready, marks.ready]),
          stop: () => (repo.stop(), marks.stop()),
        };
      } else if (!on) {
        (watched?.stop(), (watched = undefined));
      }
      return watched?.ready;
    };
    return {
      top,
      store,
      path,
      project,
      prs,
      lanes,
      reviewOf,
      ahead,
      watching,
    };
  };

  // Each store's folder of copies for this version, the other versions' removed the first time
  const cleared = new Set<string>();
  const cacheOf = async (store: string) => {
    const dir = join(store, "cache");
    if (!cleared.has(dir)) {
      cleared.add(dir);
      for (const v of existsSync(dir) ? readdirSync(dir) : []) {
        if (v !== VERSION) {
          rmSync(join(dir, v), { recursive: true, force: true });
        }
      }
    }
    return join(dir, VERSION);
  };

  // The pages listening for changes, each told the name of a repo that changed, and whether only its review file did
  const listeners = new Set<(project: string, marks: boolean) => void>();
  const tell = (project: string, marks = false) => {
    for (const l of listeners) {
      l(project, marks);
    }
  };

  // The repos, by name: the one it started with first, then the ones connected, which the list keeps for the user
  const list = join(
    process.env.XDG_CONFIG_HOME || join(homedir(), ".config"),
    "treefy",
    "repos.json"
  );
  const listed = (): string[] => got(list) ?? [];
  const repos = new Map<string, ReturnType<typeof repoAt>>();
  /** Serves the repo at a top folder, unless it is already: under the folder's name, a number after it when another has that name. */
  const add = (top: string) => {
    const known = [...repos].find(([, r]) => r.top === top);
    if (known) {
      return known[0];
    }
    let name = basename(top);
    for (let i = 2; repos.has(name); i++) {
      name = `${basename(top)}-${i}`;
    }
    const repo = repoAt(top, name);
    repos.set(name, repo);
    if (warm) {
      repo.ahead();
    }
    if (listeners.size) {
      repo.watching(true);
    }
    return name;
  };
  const started = add(root);
  // A folder the list names that is gone is skipped, not fatal
  for (const top of listed()) {
    if (existsSync(top)) {
      add(top);
    }
  }

  async function api(req: Request, url: URL): Promise<Response> {
    const q = (key: string) => url.searchParams.get(key) ?? "";
    switch (`${req.method} ${url.pathname}`) {
      case "GET /api/projects": {
        return Response.json([...repos.keys()]);
      }
      case "GET /api/events": {
        // A stream of the repos that changed, one message each; a comment every few seconds keeps it open. It opens once every repo
        // is watched, so a page that sees it open is told of any change from then on
        const line = new TextEncoder();
        const ready: (Promise<unknown> | undefined)[] = [];
        let done: (() => void) | undefined;
        const stream = new ReadableStream<Uint8Array>({
          start(c) {
            const send = (project: string, marks: boolean) =>
              c.enqueue(
                line.encode(
                  `data: ${JSON.stringify({ project, ...(marks && { marks }) })}\n\n`
                )
              );
            const beat = setInterval(
              () => c.enqueue(line.encode(":\n\n")),
              8000
            );
            listeners.add(send);
            for (const r of repos.values()) {
              ready.push(r.watching(true));
            }
            c.enqueue(line.encode(":\n\n"));
            done = () => {
              clearInterval(beat);
              listeners.delete(send);
              if (!listeners.size) {
                for (const r of repos.values()) {
                  r.watching(false);
                }
              }
            };
            req.signal.addEventListener("abort", () => done?.());
          },
          cancel: () => done?.(),
        });
        await Promise.all(ready);
        return new Response(stream, {
          headers: {
            "content-type": "text/event-stream",
            "cache-control": "no-store",
          },
        });
      }
      case "POST /api/projects": {
        // JSON only, as a note is: another site's page can't send that without asking first
        if (
          !/^application\/json\s*(;|$)/i.test(
            req.headers.get("content-type") ?? ""
          )
        ) {
          return fail(415, "a folder is sent as application/json");
        }
        const body: unknown = await req.json().catch(() => undefined);
        const folder =
          typeof body === "object" &&
          body !== null &&
          !Array.isArray(body) &&
          Object.keys(body).join(",") === "path"
            ? (body as { path: unknown }).path
            : undefined;
        if (typeof folder !== "string") {
          return fail(
            400,
            `send {"path": "<a folder's absolute path, or a GitHub link>"}`
          );
        }
        // A GitHub link: its repo cloned once by gh into treefy's own folder, outside any repo, then connected as a folder is
        const hub =
          /^(?:https:\/\/)?github\.com\/([\w.-]+)\/([\w.-]+?)(?:\.git)?(?:[/?#].*)?$/.exec(
            folder.trim()
          );
        const slug =
          hub && !/^\.+$/.test(hub[1]!) && !/^\.+$/.test(hub[2]!)
            ? `${hub[1]}/${hub[2]}`
            : undefined;
        const at = slug
          ? join(
              process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"),
              "treefy",
              "repos",
              slug
            )
          : folder;
        if (!isAbsolute(at)) {
          return fail(
            400,
            `${folder} is not an absolute path or a GitHub link`
          );
        }
        if (slug && !existsSync(join(at, ".git"))) {
          // A big repo takes minutes: this request waits for it
          const fresh = !existsSync(at);
          mkdirSync(dirname(at), { recursive: true });
          try {
            await gh(["repo", "clone", slug, at], dirname(at));
          } catch (e) {
            if (fresh) {
              rmSync(at, { recursive: true, force: true });
            }
            return fail(400, `${slug} couldn't be cloned: ${message(e)}`);
          }
        }
        // The repo whose top folder holds it: a submodule is a repo of its own, with its own branches and PRs
        const top = (
          await io
            .git(["-C", at, "rev-parse", "--show-toplevel"])
            .catch(() => "")
        ).trim();
        if (!top) {
          return fail(400, `${folder} is not a folder in a git repo`);
        }
        const name = add(top);
        const kept = listed();
        if (name !== started && !kept.includes(top)) {
          put(list, [...kept, top]);
        }
        return Response.json({ name });
      }
      case "POST /api/pick": {
        if (
          !/^application\/json\s*(;|$)/i.test(
            req.headers.get("content-type") ?? ""
          )
        ) {
          return fail(415, "asked as application/json");
        }
        // The dialog stays open as long as you take
        const picked = await pick().catch(() => null);
        return picked === null
          ? fail(501, "no folder dialog here: type its path")
          : Response.json({ path: picked ?? null });
      }
      case "POST /api/open": {
        // JSON only, as a note is: another site's page can't send that without asking first
        if (
          !/^application\/json\s*(;|$)/i.test(
            req.headers.get("content-type") ?? ""
          )
        ) {
          return fail(415, "asked as application/json");
        }
        const { project: wanted, route } = ((await req
          .json()
          .catch(() => undefined)) ?? {}) as Record<string, unknown>;
        if (
          wanted !== undefined &&
          (typeof wanted !== "string" || !repos.has(wanted))
        ) {
          return fail(404, `no project ${String(wanted)}`);
        }
        // A route as the app writes one in its address (app/store.ts#toHash): a view, then its query
        if (
          route !== undefined &&
          (typeof route !== "string" || !/^\w+(\?[^\s#]*)?$/.test(route))
        ) {
          return fail(
            400,
            "a route is a view and its query, as review?entry=…"
          );
        }
        open(wanted as string | undefined, route as string | undefined);
        return new Response(null, { status: 204 });
      }
      case "DELETE /api/projects": {
        const gone = repos.get(q("name"));
        if (!gone) {
          return fail(404, `no project ${q("name")}`);
        }
        if (q("name") === started) {
          return fail(400, `${started} is the repo treefy web started with`);
        }
        // Its watches stop too, else connecting it again would tell each change twice
        gone.watching(false);
        repos.delete(q("name"));
        put(
          list,
          listed().filter((top) => top !== gone.top)
        );
        return new Response(null, { status: 204 });
      }
    }
    // Every other route is one repo's, by its name
    const repo = repos.get(q("project"));
    if (!repo) {
      return q("project")
        ? fail(404, `no project ${q("project")}`)
        : fail(400, "project is required");
    }
    const { store } = repo;
    const path = q("path");
    if (
      (url.pathname === "/api/file" ||
        url.pathname === "/api/log" ||
        url.pathname === "/api/outline") &&
      !safe(path)
    ) {
      return fail(400, `not a path in the repo: ${path}`);
    }
    switch (`${req.method} ${url.pathname}`) {
      case "GET /api/project": {
        return repo.project.answer(q("after"));
      }
      case "GET /api/review": {
        if (!q("entry")) {
          return fail(400, "entry is required");
        }
        try {
          return await repo.reviewOf(q("entry")).answer(q("after"));
        } catch (e) {
          return fail(404, message(e));
        }
      }
      case "GET /api/file": {
        const [entry, side] = [q("entry"), q("side")];
        if (entry && side !== "base" && side !== "head") {
          return fail(400, "side is base or head");
        }
        let r: Review | undefined;
        try {
          r = entry ? await repo.reviewOf(entry).value() : undefined;
        } catch (e) {
          return fail(404, message(e));
        }
        const text = await file(
          io,
          repo.top,
          path,
          r && { review: r, side: side as Side }
        );
        return text === undefined
          ? fail(404, `no file ${path}`)
          : new Response(text, {
              headers: { "content-type": "text/plain; charset=utf-8" },
            });
      }
      case "GET /api/log": {
        return Response.json(await log(io, repo.top, path));
      }
      // What the desktop app reads of the core that the web app runs itself: a file's outline, and the trees' nodes and places
      case "GET /api/outline": {
        const [entry, side] = [q("entry"), q("side")];
        if (entry && side !== "base" && side !== "head") {
          return fail(400, "side is base or head");
        }
        let r: Review | undefined;
        try {
          r = entry ? await repo.reviewOf(entry).value() : undefined;
        } catch (e) {
          return fail(404, message(e));
        }
        const text = await file(
          io,
          repo.top,
          path,
          r && { review: r, side: side as Side }
        );
        return text === undefined
          ? fail(404, `no file ${path}`)
          : Response.json(outlineOf(path, text));
      }
      case "GET /api/nodes": {
        let r: Review | undefined;
        try {
          r = q("entry") ? await repo.reviewOf(q("entry")).value() : undefined;
        } catch (e) {
          return fail(404, message(e));
        }
        const p = await repo.project.value();
        // On an entry, a doc it changes is read in its diff tree, whose ids its review's routes name; one it adds comes last
        const docs = [
          ...p.catalog.flows,
          ...(r?.docs ?? []).filter(
            (d) => !p.catalog.flows.some((f) => f.path === d.path)
          ),
        ];
        return Response.json(
          docs.map((f) => {
            const m = model(
              r?.docs.find((d) => d.path === f.path)?.tree ?? f.tree
            );
            return {
              doc: f.path,
              title: f.title,
              nodes: m.order.map((id) => ({
                id,
                name: m.names.get(id) ?? "",
                places: places(m.byId.get(id)!).map((pl) => ({
                  path: pl.path,
                  ...(pl.line !== undefined && { line: pl.line }),
                  ...(pl.symbol !== undefined && { symbol: pl.symbol }),
                })),
              })),
            };
          })
        );
      }
      // Getting around the code: every file; in the working tree or on a side of a review, a search, a name's definitions, a blame,
      // the history of some lines; and the history searched
      case "GET /api/files": {
        return Response.json(await files(io, repo.top));
      }
      case "GET /api/grep":
      case "GET /api/defs":
      case "GET /api/blame":
      case "GET /api/history":
      case "GET /api/commits": {
        const [entry, side] = [q("entry"), q("side")];
        if (entry && side !== "base" && side !== "head") {
          return fail(400, "side is base or head");
        }
        let at: { review: Review; side: Side } | undefined;
        try {
          at = entry
            ? { review: await repo.reviewOf(entry).value(), side: side as Side }
            : undefined;
        } catch (e) {
          return fail(404, message(e));
        }
        // A path is the repo's, with none of git's magic: `src/`, `*.ts`
        const paths = url.searchParams.getAll("path");
        const bad = paths.find((p) => !safe(p) || p.startsWith(":"));
        if (url.pathname === "/api/commits") {
          const [contents, words] = [q("contents"), q("message")];
          if (!contents && !words) {
            return fail(400, "contents or message is required");
          }
          if (contents.length > 500 || words.length > 500) {
            return fail(400, "contents and message are at most 500 characters");
          }
          if (bad !== undefined || paths.length > 20) {
            return fail(
              400,
              bad === undefined
                ? "at most 20 paths"
                : `not a path in the repo: ${bad}`
            );
          }
          return Response.json(
            await commitsWith(io, repo.top, { contents, message: words, paths })
          );
        }
        if (url.pathname === "/api/history") {
          // Some lines, first,last; else a symbol, as a code reference names one
          if (!safe(path)) {
            return fail(400, `not a path in the repo: ${path}`);
          }
          const m = /^(\d{1,7}),(\d{1,7})$/.exec(q("lines"));
          const lines = m
            ? ([Number(m[1]), Number(m[2])] as [number, number])
            : undefined;
          if (q("lines") && !(lines && lines[0] >= 1 && lines[1] >= lines[0])) {
            return fail(400, "lines is <first>,<last>, from line 1");
          }
          if (!lines && !/^[\w$.]{1,200}$/.test(q("symbol"))) {
            return fail(400, "lines, or a symbol as a code reference names it");
          }
          try {
            const h = await history(
              io,
              repo.top,
              path,
              lines ? { lines } : { symbol: q("symbol") },
              at
            );
            return h
              ? Response.json(h)
              : fail(404, `no ${q("symbol")} in ${path}`);
          } catch (e) {
            return fail(400, message(e));
          }
        }
        if (url.pathname === "/api/blame") {
          // At a commit, as the blame before a change asks it, else on the side asked, else in the working tree
          if (!safe(path)) {
            return fail(400, `not a path in the repo: ${path}`);
          }
          if (q("rev") && !/^[0-9a-f]{7,64}$/.test(q("rev"))) {
            return fail(400, "rev is a commit id");
          }
          try {
            return Response.json(
              await blame(io, repo.top, path, q("rev") ? { rev: q("rev") } : at)
            );
          } catch (e) {
            return fail(404, message(e));
          }
        }
        if (url.pathname === "/api/defs") {
          if (!/^[\p{L}_$][\p{L}\p{N}_$]{0,199}$/u.test(q("name"))) {
            return fail(400, "name is a word of code: letters, digits, _ or $");
          }
          if (q("from") && !safe(q("from"))) {
            return fail(400, `not a path in the repo: ${q("from")}`);
          }
          return Response.json(
            await definitions(io, repo.top, q("name"), q("from"), at)
          );
        }
        const pattern = q("pattern");
        if (!pattern || pattern.length > 500) {
          return fail(400, "pattern is 1 to 500 characters");
        }
        if (bad !== undefined || paths.length > 20) {
          return fail(
            400,
            bad === undefined
              ? "at most 20 paths"
              : `not a path in the repo: ${bad}`
          );
        }
        try {
          return Response.json(
            // A newer search drops this one's request, which ends its git
            await grep(
              repo.top,
              {
                pattern,
                word: q("word") === "1",
                regex: q("regex") === "1",
                case: q("case") === "1",
                paths,
              },
              at,
              undefined,
              req.signal
            )
          );
        } catch (e) {
          return fail(400, message(e));
        }
      }
      case "GET /api/notes": {
        return ID.test(q("session"))
          ? Response.json(notes(await store(), q("session")))
          : fail(400, "session is 1 to 64 letters, digits, _ or -");
      }
      case "GET /api/sessions": {
        return Response.json({
          active: active(await store()) ?? null,
          sessions: sessions(await store()),
        });
      }
      case "PUT /api/sessions/active": {
        // JSON only, as a note is: another site's page can't send that without asking first
        if (
          !/^application\/json\s*(;|$)/i.test(
            req.headers.get("content-type") ?? ""
          )
        ) {
          return fail(415, "the session is sent as application/json");
        }
        const body: unknown = await req.json().catch(() => undefined);
        const id =
          typeof body === "object" &&
          body !== null &&
          !Array.isArray(body) &&
          Object.keys(body).join(",") === "id"
            ? (body as { id: unknown }).id
            : undefined;
        if (typeof id !== "string" || !ID.test(id)) {
          return fail(
            400,
            'send {"id": "<session>"}: 1 to 64 letters, digits, _ or -'
          );
        }
        activate(await store(), id);
        return Response.json({ active: id });
      }
      case "POST /api/notes": {
        // JSON only: another site's page can't send that without asking first, which this server never answers
        if (
          !/^application\/json\s*(;|$)/i.test(
            req.headers.get("content-type") ?? ""
          )
        ) {
          return fail(415, "a note is sent as application/json");
        }
        const body: unknown = await req.json().catch(() => undefined);
        const why = flaw(body);
        return why
          ? fail(400, why)
          : Response.json(saveNote(await store(), body as Note));
      }
      case "DELETE /api/notes": {
        return deleteNote(await store(), q("id"))
          ? new Response(null, { status: 204 })
          : fail(404, `no note ${q("id")}`);
      }
      case "GET /api/marks": {
        const all = reviewed(await store(), await repo.path());
        const one = q("entry");
        return Response.json(one ? (all[one] ? { [one]: all[one] } : {}) : all);
      }
      case "POST /api/marks":
      case "POST /api/marks/merge": {
        // JSON only, as a note is: another site's page can't send that without asking first
        if (
          !/^application\/json\s*(;|$)/i.test(
            req.headers.get("content-type") ?? ""
          )
        ) {
          return fail(415, "a review's change is sent as application/json");
        }
        const body: unknown = await req.json().catch(() => undefined);
        const merge = url.pathname === "/api/marks/merge";
        const why = reviewFlaw(body, merge);
        if (why) {
          return fail(400, why);
        }
        const all = saveReviewed(await store(), await repo.path(), (now) => {
          if (!merge) {
            const c = body as ReviewChange;
            return { ...now, [c.entry]: applied(now[c.entry], c) };
          }
          const next = { ...now };
          for (const [e, r] of Object.entries(
            body as Record<string, Reviewed>
          )) {
            next[e] = merged(now[e], r);
          }
          return next;
        });
        const e = (body as ReviewChange).entry;
        return Response.json(merge ? all : { [e]: all[e] });
      }
      case "GET /api/prs": {
        try {
          return await repo.prs.answer(q("after"), q("again") === "1");
        } catch (e) {
          return fail(500, `the PRs weren't read: ${message(e)}`);
        }
      }
      case "GET /api/lanes": {
        try {
          return await repo.lanes.answer(q("after"));
        } catch (e) {
          return fail(500, `the branches weren't read: ${message(e)}`);
        }
      }
      case "GET /api/facts": {
        // The tree docs in numbers, for an app that doesn't parse trees: what the web app's Overview works out itself
        const f = factsOf((await repo.project.value()).catalog);
        return Response.json({
          ...f,
          byFile: Object.fromEntries(f.byFile),
          loose: f.loose.map((x) => x.path),
          overlaps: f.overlaps.map((x) => ({
            path: x.path,
            variants: x.variants.length,
          })),
        });
      }
      case "GET /api/units": {
        // Every mark a review asks for, as the web app's review pane makes them: an app that doesn't parse trees tells by them
        // whether every change of an entry is marked reviewed
        try {
          const r = await repo.reviewOf(q("entry")).value();
          return Response.json(
            units(
              r,
              r.docs.map((d) => docView(r, d))
            ).all
          );
        } catch (e) {
          return fail(404, message(e));
        }
      }
      case "POST /api/prs/merge":
      case "POST /api/prs/restack":
      case "POST /api/prs/cleanup":
      case "POST /api/prs/checkout": {
        // JSON only, as a note is: another site's page can't send that without asking first; a refusal says why, gh's in its words
        if (
          !/^application\/json\s*(;|$)/i.test(
            req.headers.get("content-type") ?? ""
          )
        ) {
          return fail(415, "an action is sent as application/json");
        }
        const body: unknown = await req.json().catch(() => undefined);
        try {
          return Response.json(
            await act(
              io,
              gh,
              repo.top,
              await repo.prs.value(),
              url.pathname.slice("/api/prs/".length),
              body
            )
          );
        } catch (e) {
          return e instanceof Refusal
            ? fail(e.status, e.message)
            : fail(500, message(e));
        }
      }
      case "GET /api/links": {
        return Response.json(links(await store()));
      }
      case "GET /api/atlas": {
        // What the atlases read off the tree docs with the core, for an app without it; an entry's review lights them
        let r: Review | undefined;
        try {
          r = q("entry") ? await repo.reviewOf(q("entry")).value() : undefined;
        } catch (e) {
          return fail(404, message(e));
        }
        return Response.json(
          atlasFacts((await repo.project.value()).catalog, r)
        );
      }
      case "POST /api/links": {
        if (
          !/^application\/json\s*(;|$)/i.test(
            req.headers.get("content-type") ?? ""
          )
        ) {
          return fail(415, "a link is sent as application/json");
        }
        const body: unknown = await req.json().catch(() => undefined);
        const end = (v: unknown) => typeof v === "string" && PR.test(v);
        const l = body as PrLink;
        const ok =
          typeof body === "object" &&
          body !== null &&
          !Array.isArray(body) &&
          Object.keys(body).every((k) => ["from", "to", "note"].includes(k)) &&
          end(l.from) &&
          end(l.to) &&
          l.from !== l.to &&
          (l.note === undefined ||
            (typeof l.note === "string" && l.note.length <= 500));
        if (!ok) {
          return fail(
            400,
            'a link is {"from", "to", "note"?}: two different PRs (pr:<n>) or branches (branch:<name>), a note of at most 500 characters'
          );
        }
        saveLink(await store(), l);
        return Response.json(l);
      }
      case "POST /api/parse": {
        // The core's reading, for an app that draws trees itself (the desktop app): a tree as parse reads it; a doc's tree and sections as
        // an unchanged one's diff, its tree parsed too; a symbol's lines in a text. JSON only, as every write is
        if (
          !/^application\/json\s*(;|$)/i.test(
            req.headers.get("content-type") ?? ""
          )
        ) {
          return fail(415, "an ask is sent as application/json");
        }
        const body: unknown = await req.json().catch(() => undefined);
        const why = parseFlaw(body);
        if (why) {
          return fail(400, why);
        }
        const b = body as {
          trees?: string[];
          docs?: string[];
          symbols?: { text: string; symbol: string }[];
        };
        return Response.json({
          trees: (b.trees ?? []).map((x) => parse(x)),
          docs: (b.docs ?? []).map((md) => {
            const td = treeDoc(md);
            if (!td) {
              return null;
            }
            const d = docDiff(td, td);
            return { ...d, parsed: parse(d.tree) };
          }),
          symbols: (b.symbols ?? []).map(
            (s) => symbolLines(s.text, s.symbol) ?? null
          ),
        });
      }
      case "GET /api/picks": {
        // A branch's own commits, to pick one or a range of them (R2): in the repo's top only
        let r: Review;
        try {
          if ((await targetOf(io, repo.top, q("entry"))).kind !== "branch") {
            return fail(400, "only a branch has commits to pick");
          }
          r = await repo.reviewOf(q("entry")).value();
        } catch (e) {
          return fail(400, message(e));
        }
        // A branch outside the repo's top, or across its submodules, has none to pick: the picker stays hidden
        if (r.repos.length !== 1 || r.repos[0]!.path) {
          return Response.json({ base: "", commits: [] });
        }
        return Response.json({
          base: r.repos[0]!.base,
          commits: await commitsOf(
            io,
            repo.top,
            r.repos[0]!.base,
            r.repos[0]!.head
          ),
        });
      }
      case "GET /api/interdiff": {
        // What changed in a branch's files between two of its heads (R1), and the lines that came only with its base, as a rebase brings them
        const [from, to] = [q("from"), q("to")];
        if (![from, to].every((x) => /^[0-9a-f]{7,64}$/.test(x))) {
          return fail(400, "from and to are commits, by their hashes");
        }
        let target;
        let r: Review;
        try {
          target = await targetOf(io, repo.top, q("entry"));
          r = await repo.reviewOf(q("entry")).value();
        } catch (e) {
          return fail(400, message(e));
        }
        if (
          target.kind !== "branch" ||
          r.repos.length !== 1 ||
          r.repos[0]!.path
        ) {
          return fail(
            400,
            "only a branch's heads in the repo's top are diffed"
          );
        }
        const run = (...args: string[]) => io.git(["-C", repo.top, ...args]);
        for (const rev of [from, to]) {
          if (
            !(
              await run("rev-parse", "-q", "--verify", `${rev}^{commit}`)
            ).trim()
          ) {
            return fail(400, `no commit ${rev}`);
          }
        }
        const paths = r.files.flatMap((f) => [
          f.path,
          ...(f.from ? [f.from] : []),
        ]);
        if (!paths.length) {
          return Response.json({ files: [], base: [] });
        }
        const diff = async (a: string, b: string) =>
          patch(
            await run(
              "-c",
              "core.quotePath=false",
              "diff",
              "--no-color",
              "--no-ext-diff",
              "--no-textconv",
              "-M",
              "--src-prefix=a/",
              "--dst-prefix=b/",
              a,
              b,
              "--",
              ...paths
            )
          );
        const [ba, bb] = await Promise.all(
          [from, to].map(async (rev) =>
            (await run("merge-base", rev, r.repos[0]!.base)).trim()
          )
        );
        const moved =
          ba && bb && ba !== bb
            ? (await diff(ba, bb)).flatMap((f) =>
                f.hunks.flatMap((h) =>
                  h.lines.filter((l) => /^[-+]/.test(l)).map((l) => l.slice(1))
                )
              )
            : [];
        return Response.json({
          files: await diff(from, to),
          base: [...new Set(moved)],
        });
      }
      case "POST /api/hunk": {
        // A worktree's hunk undone, or applied again: JSON only, and only while its file reads as the review read it
        if (
          !/^application\/json\s*(;|$)/i.test(
            req.headers.get("content-type") ?? ""
          )
        ) {
          return fail(415, "a hunk is sent as application/json");
        }
        const body: unknown = await req.json().catch(() => undefined);
        const b = body as {
          entry: unknown;
          file: unknown;
          hunks: unknown;
          hunk: unknown;
          reverse: unknown;
        };
        const ok =
          typeof body === "object" &&
          body !== null &&
          !Array.isArray(body) &&
          Object.keys(body).sort().join(",") ===
            "entry,file,hunk,hunks,reverse" &&
          typeof b.entry === "string" &&
          typeof b.file === "string" &&
          safe(b.file) &&
          typeof b.reverse === "boolean" &&
          isHunk(b.hunk) &&
          Array.isArray(b.hunks) &&
          b.hunks.length <= 5000 &&
          b.hunks.every(isHunk);
        if (!ok) {
          return fail(
            400,
            'send {"entry", "file", "hunks", "hunk", "reverse"}: a worktree, a path in it, its hunks as the review read them, the hunk, and whether to undo it'
          );
        }
        const ask = body as {
          entry: string;
          file: string;
          hunks: Hunk[];
          hunk: Hunk;
          reverse: boolean;
        };
        let target;
        try {
          target = await targetOf(io, repo.top, ask.entry);
        } catch (e) {
          return fail(400, message(e));
        }
        if (target.kind !== "worktree") {
          return fail(
            400,
            "only a worktree's uncommitted changes are undone here"
          );
        }
        if (!(await inside(repo.top, target.path))) {
          return fail(400, `${target.path} is no worktree here`);
        }
        const now = await review(io, repo.top, target);
        // A file the worktree modified; or, to apply a hunk back, one it no longer changes at all
        const f = now.files.find((x) => x.path === ask.file);
        if (f ? f.status !== "modified" || f.binary : ask.reverse) {
          return fail(400, `${ask.file} is no text file the worktree modified`);
        }
        const hunks = f?.hunks ?? [];
        if (
          hunks.length !== ask.hunks.length ||
          hunks.some((h, i) => !sameHunk(h, ask.hunks[i]!))
        ) {
          return fail(
            409,
            `${ask.file} changed since the review was read: read it again`
          );
        }
        if (ask.reverse && !hunks.some((h) => sameHunk(h, ask.hunk))) {
          return fail(400, `${ask.file} holds no such hunk`);
        }
        // Its path in the worktree: a submodule's worktree reviews under the submodule's folder
        const prefix = now.repos[0]?.path ? `${now.repos[0].path}/` : "";
        try {
          await applyHunk(
            target.path,
            ask.file.slice(prefix.length),
            ask.hunk,
            ask.reverse
          );
        } catch (e) {
          return fail(409, message(e));
        }
        const after = await review(io, repo.top, target);
        return Response.json({
          hunks: after.files.find((x) => x.path === ask.file)?.hunks ?? [],
        });
      }
      case "POST /api/suggestion": {
        // A note's suggestion applied to its worktree's file, or undone: JSON only, and only while those lines read as it expects
        if (
          !/^application\/json\s*(;|$)/i.test(
            req.headers.get("content-type") ?? ""
          )
        ) {
          return fail(415, "a suggestion is sent as application/json");
        }
        const body: unknown = await req.json().catch(() => undefined);
        const b = body as { id: unknown; undo?: unknown };
        const ok =
          typeof body === "object" &&
          body !== null &&
          !Array.isArray(body) &&
          Object.keys(body).every((k) => k === "id" || k === "undo") &&
          typeof b.id === "string" &&
          (b.undo === undefined || typeof b.undo === "boolean");
        if (!ok) {
          return fail(400, 'send {"id": "<note>", "undo"?: true}');
        }
        const n = noteById(await store(), b.id as string);
        if (!n) {
          return fail(404, `no note ${b.id}`);
        }
        if (!n.suggest || !n.at.file || !n.at.lines || !n.entry) {
          return fail(400, `the note ${n.id} suggests no lines of a change`);
        }
        let place: { dir: string; path: string };
        try {
          place = await worktreeFile(
            repo.top,
            n.entry,
            n.at.file,
            (await repo.reviewOf(n.entry).value()).repos.map((x) => x.path)
          );
        } catch (e) {
          return fail(400, message(e));
        }
        // The file the path names, through a link that stays in its worktree; never in git's own folder, a worktree's .git file
        // included, named straight or through a link: written in place, so its mode, and a link to it, stay
        const named = join(place.dir, place.path);
        const file = existsSync(named) ? realpathSync(named) : named;
        const tree = `${realpathSync(place.dir)}/`;
        if (file !== named && !file.startsWith(tree)) {
          return fail(
            400,
            `${n.at.file} links out of its worktree: apply it there by hand`
          );
        }
        if (
          [
            place.path,
            file.startsWith(tree) ? file.slice(tree.length) : "",
          ].some((p) => p.split("/").includes(".git"))
        ) {
          return fail(
            400,
            `${n.at.file} is in git's own folder: apply it there by hand`
          );
        }
        const lines = (await io.read(place.dir, place.path))?.split("\n");
        const [was, now] = b.undo
          ? [n.suggest.to, n.suggest.from]
          : [n.suggest.from, n.suggest.to];
        const at = n.at.lines[0] - 1;
        const count = was.split("\n").length;
        if (!lines || lines.slice(at, at + count).join("\n") !== was) {
          return fail(
            409,
            `${n.at.file}:${n.at.lines[0]} no longer reads as the suggestion ${b.undo ? "left it" : "expects"}: suggest again on the lines as they are`
          );
        }
        lines.splice(at, count, ...now.split("\n"));
        writeFileSync(file, lines.join("\n"));
        return Response.json({ file: n.at.file });
      }
      case "DELETE /api/links": {
        return deleteLink(await store(), q("from"), q("to"))
          ? new Response(null, { status: 204 })
          : fail(404, `no link from ${q("from")} to ${q("to")}`);
      }
      case "GET /api/tour": {
        const t = tour(await store(), q("entry"));
        return t ? Response.json(t) : fail(404, `no tour for ${q("entry")}`);
      }
    }
    return fail(404, `no ${req.method} ${url.pathname}`);
  }

  /** A file of the build, else its index.html; a path that would leave the build is refused. */
  async function page(pathname: string) {
    let path: string;
    try {
      path = decodeURIComponent(pathname).slice(1);
    } catch {
      return fail(400, "not a path");
    }
    if (path && !safe(path)) {
      return fail(400, "not a path in the build");
    }
    const named = path
      ? await asset(dist, path).catch(() => undefined)
      : undefined;
    const [body, ext] = named
      ? [named, path.slice(path.lastIndexOf(".") + 1)]
      : [await asset(dist, "index.html"), "html"];
    return new Response(body, {
      headers: {
        "content-type": TYPES[ext] ?? "application/octet-stream",
        "content-security-policy": "frame-ancestors 'self' vscode-webview:",
      },
    });
  }

  // In dev, Vite serves the UI's source, with hot reload, the highlighter's worker too (vite.config.ts)
  const vite = dev
    ? await (
        await import("vite")
      ).createServer({
        configFile: join(import.meta.dirname, "vite.config.ts"),
        server: { middlewareMode: true },
        appType: "spa",
      })
    : undefined;
  // The run's key, which every /api/ route asks for: 127.0.0.1, the Host and Sec-Fetch-Site keep out other machines and other
  // sites, not another user of this one, whose curl sends none of what a browser does. A page gets it from its link, once, as a
  // cookie for this port; an app as a header, or ?key= where it can send none (an EventSource); the mod and the extension from
  // the file only you can read, and the browser treefy web opens from the page beside it, as a command line is for all to read
  const key = randomBytes(32).toString("base64url");
  const digest = (s: string) => createHash("sha256").update(s).digest();
  const isKey = (s: string | null | undefined) =>
    typeof s === "string" && timingSafeEqual(digest(s), digest(key));
  let at = port;
  const server = createServer(async (req, res) => {
    const gone = new AbortController();
    res.on("close", () => gone.abort());
    try {
      // DNS rebinding: a page of another site whose name now leads here still sends that name
      // Any port, as VS Code Remote forwards one to another
      const host = req.headers.host;
      if (!/^(127\.0\.0\.1|localhost)(:\d{1,5})?$/.test(host ?? "")) {
        return await send(res, fail(403, `not this server: ${host}`));
      }
      // Another site's page may not even send a blind request here; browsers say where a request comes from. A frame of
      // another site's may load the built app, which the pages' frame-ancestors lets only VS Code's webviews draw: never the
      // API, nor Vite's pages in dev, which carry no frame-ancestors
      const url = new URL(req.url ?? "/", `http://${host}`);
      const site = req.headers["sec-fetch-site"];
      const framed =
        !vite &&
        req.headers["sec-fetch-dest"] === "iframe" &&
        !url.pathname.startsWith("/api/");
      // The page treefy web opens, a file, comes in as another site's: its top-level navigation to / with the key, and nothing more
      const opened =
        req.method === "GET" &&
        req.headers["sec-fetch-mode"] === "navigate" &&
        req.headers["sec-fetch-dest"] === "document" &&
        url.pathname === "/" &&
        isKey(url.searchParams.get("key"));
      if (
        site &&
        site !== "same-origin" &&
        site !== "none" &&
        !framed &&
        !opened
      ) {
        return await send(res, fail(403, "not from this page"));
      }
      const cookie = `treefy-${at}`;
      const keyed = [
        /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1],
        req.headers.cookie
          ?.split(/;\s*/)
          .find((c) => c.startsWith(`${cookie}=`))
          ?.slice(cookie.length + 1),
        url.searchParams.get("key"),
      ].some(isKey);
      if (url.pathname.startsWith("/api/")) {
        if (!keyed) {
          return await send(
            res,
            fail(401, "no key: open the link treefy web printed")
          );
        }
        return await send(
          res,
          await api(await requestOf(req, url, gone.signal), url)
        );
      }
      if (isKey(url.searchParams.get("key"))) {
        res.setHeader(
          "set-cookie",
          `${cookie}=${key}; HttpOnly; SameSite=Strict; Path=/`
        );
      }
      // The bare address, as treefy web opens it in a browser that can't read the page it writes (a snap's): the app would get no key
      if (url.pathname === "/" && !keyed) {
        return await send(
          res,
          new Response(
            '<!doctype html>\n<meta charset="utf-8">\n<title>treefy</title>\n<p>treefy is running. To use it, open the link treefy web printed in the terminal: it carries this run\'s key.</p>\n',
            {
              status: 401,
              headers: {
                "content-type": "text/html; charset=utf-8",
                "cache-control": "no-store",
              },
            }
          )
        );
      }
      if (vite) {
        return vite.middlewares(req, res);
      }
      return await send(res, await page(url.pathname));
    } catch (e) {
      if (res.headersSent) {
        res.end();
      } else {
        await send(res, fail(500, message(e)));
      }
    }
  });
  await new Promise<void>(
    (done, failed) => (
      server.once("error", failed),
      server.listen(port, "127.0.0.1", done)
    )
  );
  at = (server.address() as AddressInfo).port;
  // The key in a file only you can read, under this port, for the mod and the extension, which start no server they could ask;
  // beside it, the page that sends a browser on with the key, so treefy web opens the app with only that page's path on its
  // command line, where others on this machine can read it
  const keys = join(dirname(list), "keys");
  const keyFile = join(keys, String(at));
  const opener = `${keyFile}.html`;
  const address = `http://127.0.0.1:${at}/`;
  mkdirSync(keys, { recursive: true, mode: 0o700 });
  chmodSync(keys, 0o700);
  const secret = (file: string, text: string) => {
    rmSync(file, { force: true });
    writeFileSync(file, text, { mode: 0o600, flag: "wx" });
  };
  secret(keyFile, key);
  // It carries on the project and route it was opened with (?project=…#review?entry=…); the refresh is for a page with no script
  secret(
    opener,
    `<!doctype html>\n<meta charset="utf-8">\n<script>location.replace(${JSON.stringify(`${address}?key=${key}`)} + location.search.replace("?", "&") + location.hash)</script>\n<meta http-equiv="refresh" content="0;url=${address}?key=${key}">\n<title>treefy</title>\n<a href="${address}?key=${key}">Open treefy</a>\n`
  );
  /** Shows the app through the opener page, at a project it serves and a route, else as it opens on its own. */
  function open(project?: string, route?: string) {
    const page = pathToFileURL(opener);
    if (project) {
      page.searchParams.set("project", project);
    }
    page.hash = route ?? "";
    (show ?? ((p) => showApp(p, address)))(page.href);
  }
  return {
    hostname: "127.0.0.1",
    port: at,
    url: address,
    key,
    /** The page only you can read that opens the app with the key: a browser opened on its path carries no key on its command line. */
    opener,
    open,
    /** Stops it; forced, it drops the connections still open, as the pages' event streams. */
    stop(force = false) {
      rmSync(keyFile, { force: true });
      rmSync(opener, { force: true });
      if (force) {
        server.closeAllConnections();
      }
      server.close();
      void vite?.close();
      for (const r of repos.values()) {
        r.watching(false);
      }
    },
  };
}

// bun apps/local/server.ts [--port N] [--dev] [--repo <path>]: serves the outermost repo around <path>, or around here, as treefy web does
if (import.meta.main) {
  try {
    const { values } = parseArgs({
      args: process.argv.slice(2),
      options: {
        port: { type: "string" },
        dev: { type: "boolean" },
        repo: { type: "string" },
      },
    });
    const { root } = await home(io, values.repo ?? ".");
    if (!values.dev) {
      await ensureBuild();
    }
    const { url, key } = await serve({
      root,
      port: values.port === undefined ? undefined : Number(values.port),
      dev: values.dev,
    });
    console.log(`${url}?key=${key}`);
  } catch (e) {
    console.error(`treefy: ${message(e)}`);
    process.exit(1);
  }
}
