import { execFile, spawn } from "node:child_process";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  realpathSync,
  rmSync,
  statSync,
  watch,
  writeFileSync,
} from "node:fs";
import type { FSWatcher } from "node:fs";
import { readFile } from "node:fs/promises";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir, tmpdir } from "node:os";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
} from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import {
  branchOf,
  linkedDir,
  LIVE,
  patch,
  review,
  targetOf,
  treesIn,
} from "@treefy/core";
import type { Hunk, Review } from "@treefy/core";

import cli from "../cli/package.json";
import { opens } from "./app/lib/files";
import {
  applied,
  IMAGE_CAP,
  imageType,
  KINDS_OF_NOTE,
  merged,
} from "./app/types";
import type {
  Note,
  NoteKind,
  PrLink,
  ReviewChange,
  Reviewed,
  Side,
} from "./app/types";
import { build, fresh, sources } from "./build";
import { asset, built, embedded } from "./modules/app/assets";
import { openFile, showApp } from "./modules/app/open";
import {
  blame,
  commitsWith,
  definitions,
  files,
  grep,
  history,
} from "./modules/code/code";
import { watchRepo, watchReview } from "./modules/live/watch";
import { lanes as lanesOf } from "./modules/prs/lanes";
import { act, basesOf, gh as ghCli, prGraph, Refusal } from "./modules/prs/prs";
import type { Gh } from "./modules/prs/prs";
import {
  commitsOf,
  file,
  image,
  log,
  project as projectOf,
  safe,
  worktrees,
} from "./shared/data";
import { io } from "./shared/io";
import {
  autoLink,
  dismissedRepos,
  dismissRepo,
  linkedRepos,
  linkRepo,
  nameFlaw,
  nearRepos,
  unlinkRepo,
} from "./shared/links";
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
  setResolved,
  doubts,
  prereview,
  tour,
  tourIn,
} from "./shared/notes";

const fail = (status: number, error: string) =>
  Response.json({ error }, { status });
/**
 * An image, as Files draws it: its bytes under its own type, never sniffed as another, and a policy that runs nothing, so an SVG's
 * script never runs, even opened on its own; a larger one than the cap says its size, any other file isn't one.
 */
const imageOf = async (path: string, got: Awaited<ReturnType<typeof image>>) =>
  imageType(path) === undefined
    ? fail(415, `not an image: ${path}`)
    : got === undefined
      ? fail(404, `no image ${path}`)
      : "size" in got
        ? fail(
            413,
            `${path} is ${got.size} bytes, over the ${IMAGE_CAP} bytes drawn`
          )
        : new Response(new Uint8Array(got.bytes), {
            headers: {
              "content-type": got.type,
              "x-content-type-options": "nosniff",
              "content-security-policy":
                "default-src 'none'; style-src 'unsafe-inline'; sandbox",
              "cache-control": "no-store",
            },
          });

/** A short name for some text, as a tag or a folder's name. */
const hashOf = (text: string) =>
  createHash("sha256").update(text).digest("base64url").slice(0, 16);
const message = (e: unknown) => (e instanceof Error ? e.message : String(e));

/** A PR as notes and links name one: pr:<number>, or a branch with none, branch:<name>. */
const PR = /^(pr:\d{1,9}|branch:\S{1,250})$/;

const ISO =
  /^\d{4}-\d\d-\d\dT\d\d:\d\d(?::\d\d(?:\.\d+)?)?(?:Z|[+-]\d\d:\d\d)$/;

/** Where in the app a note was written: the views and the tours, and what each keeps of it. */
const WRITTEN_IN = [
  "overview",
  "review",
  "wizard",
  "files",
  "docs",
  "prs",
  "tour",
];
const FROM_KEYS = [
  "view",
  "entry",
  "mode",
  "doc",
  "node",
  "file",
  "hunk",
  "side",
  "line",
  "to",
  "symbol",
  "commits",
  "step",
  "pr",
  "tour",
  "label",
];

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
  // Where in the app it was written: a view or a tour, what it showed, and the part in words (packages/core/src/notes.ts#NoteFrom)
  const written = (f: unknown, name: string): string | undefined => {
    if (!object(f)) {
      return `${name} is an object`;
    }
    const extra = Object.keys(f).filter((k) => !FROM_KEYS.includes(k));
    if (extra.length) {
      return `a note has no ${extra.map((k) => `${name}.${k}`).join(", ")}`;
    }
    if (!WRITTEN_IN.includes(f.view as string)) {
      return `${name}.view is ${WRITTEN_IN.join(", ")}`;
    }
    for (const [k, max] of [
      ["label", 200],
      ["entry", 512],
      ["node", 200],
      ["symbol", 500],
      ["commits", 200],
      ["tour", 100],
    ] as const) {
      if (
        (f[k] !== undefined || k === "label") &&
        !(string(f[k], max) && f[k] !== "")
      ) {
        return `${name}.${k} is 1 to ${max} characters`;
      }
    }
    for (const k of ["doc", "file"]) {
      if (f[k] !== undefined && !(string(f[k]) && safe(f[k]))) {
        return `${name}.${k} is a path in the repo`;
      }
    }
    for (const [k, least] of [
      ["hunk", -1],
      ["step", 0],
      ["line", 1],
      ["to", 1],
    ] as const) {
      const n = f[k];
      if (n !== undefined && !(Number.isInteger(n) && (n as number) >= least)) {
        return `${name}.${k} is a whole number from ${least}`;
      }
    }
    if (
      f.mode !== undefined &&
      !["split", "map", "flags"].includes(f.mode as string)
    ) {
      return `${name}.mode is split, map or flags`;
    }
    if (f.side !== undefined && f.side !== "base" && f.side !== "head") {
      return `${name}.side is base or head`;
    }
    if (f.pr !== undefined && !(string(f.pr) && PR.test(f.pr))) {
      return `${name}.pr is a PR, pr:<number>, or a branch, branch:<name>`;
    }
    return undefined;
  };
  // A place: a node, lines of a file, a PR, the words picked there, and where in the app it was added
  const place = (at: unknown, name: string): string | undefined => {
    if (!object(at)) {
      return `${name} is an object`;
    }
    const extra = Object.keys(at).filter(
      (k) =>
        ![
          "doc",
          "node",
          "file",
          "lines",
          "symbol",
          "pr",
          "quote",
          "from",
        ].includes(k)
    );
    if (extra.length) {
      return `a note has no ${extra.map((k) => `${name}.${k}`).join(", ")}`;
    }
    if (at.from !== undefined) {
      const why = written(at.from, `${name}.from`);
      if (why) {
        return why;
      }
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
        "from",
      ].includes(k)
  );
  if (unknown.length) {
    return `a note has no ${unknown.join(", ")}`;
  }
  if (x.from !== undefined) {
    const why = written(x.from, "from");
    if (why) {
      return why;
    }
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
  const at = (await worktrees(io, repo ? join(top, repo) : top)).get(
    target.name
  );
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
      "apps/local/modules",
      "apps/local/shared",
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

/**
 * Watches a home's store, for a repo served on its own whose git folder doesn't hold it, as a submodule's doesn't: its sessions,
 * tours, pre-reviews, doubts and links, not the review file (watch.ts#watchReview), the copies kept, the locks or the temp files.
 * Calls `changed` once writes settle, `wait` ms after the last. Its folders are made where there are none, as a folder is watched,
 * not a file a rename replaces. None when `store` gives none; `ready` once it watches; `stop` stops it.
 */
function watchStore(
  store: Promise<string | undefined>,
  changed: () => void,
  wait = 300
) {
  const watchers: FSWatcher[] = [];
  let timer: ReturnType<typeof setTimeout> | undefined;
  let stopped = false;
  const ready = store
    .then((dir) => {
      if (!dir || stopped) {
        return;
      }
      const folders = ["", "sessions", "tours", "prereviews"].map((f) =>
        join(dir, f)
      );
      // All made first: a folder made after the store is watched would be a change
      for (const f of folders) {
        mkdirSync(f, { recursive: true });
      }
      for (const f of folders) {
        watchers.push(
          watch(f, (_, file) => {
            if (
              !file ||
              !/^(review\.json|cache)$|\.(lock|tmp)$/.test(String(file))
            ) {
              clearTimeout(timer);
              timer = setTimeout(changed, wait);
            }
          })
        );
      }
    })
    .catch(() => {});
  return {
    ready,
    stop: () => {
      stopped = true;
      clearTimeout(timer);
      for (const w of watchers) {
        w.close();
      }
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
      : process.platform === "win32"
        ? [
            [
              "powershell",
              [
                "-NoProfile",
                "-STA",
                "-Command",
                `[Console]::OutputEncoding = [Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $d = New-Object System.Windows.Forms.FolderBrowserDialog; $d.Description = "${title}"; if ($d.ShowDialog() -eq "OK") { $d.SelectedPath }`,
              ],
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
  launch = openFile,
  warm = true,
  version = cli.version,
  quit = () => process.exit(0),
}: {
  root?: string;
  port?: number;
  dev?: boolean;
  dist?: string;
  gh?: Gh;
  pick?: () => Promise<string | undefined>;
  show?: (page: string) => void;
  /** Opens a file in the OS's default app (open.ts#openFile); a test gives its own, so none opens for real. */
  launch?: (path: string) => void;
  warm?: boolean;
  /** The version of treefy it is, @treefy/cli's: a second treefy app of another one asks it to step aside. */
  version?: string;
  /** Ends it, once it has stopped: asked to by POST /api/quit; this process's end, but in a test. */
  quit?: () => void;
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
    // Each entry's review, a commit's too, as each reads the tree docs around it as their working trees hold them; files read the
    // one kept. Each reads the links into the repos linked to the project there (links.ts), and its copy on disk is kept by them
    // too. The newest 100 asked for are held, the one asked for longest ago dropped first: asked again, it starts from its copy on disk
    const reviews = new Map<string, ReturnType<typeof keep<Review>>>();
    const reviewOf = (id: string) => {
      let r = reviews.get(id);
      reviews.delete(id);
      if (!r) {
        // A branch's part in each repo starts where its open PR there merges into, as GitHub compares it; its copy is kept by them too
        const bases = async () =>
          id.startsWith("branch:")
            ? basesOf(io, top, id.slice("branch:".length), gh)
            : {};
        reviews.set(
          id,
          (r = keep(
            async () => {
              const target = await targetOf(io, top, id);
              return review(
                io,
                top,
                target.kind === "branch"
                  ? { ...target, bases: await bases() }
                  : target,
                linkedRepos(await store())
              );
            },
            0,
            async () =>
              disk(
                `review-${hashOf(`${id}\0${JSON.stringify(linkedRepos(await store()))}\0${JSON.stringify(await bases())}`)}`
              )()
          ))
        );
      }
      reviews.set(id, r);
      for (const old of reviews.keys()) {
        if (reviews.size <= 100) {
          break;
        }
        reviews.delete(old);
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
    // to the review file, its own or another app's, is told apart, as the review alone is read again for it. A repo whose home is
    // another, a submodule served on its own, has the home's store outside its git folder, so the store is watched for it too.
    // Gives what is kept once all watch
    let watched: { ready: Promise<unknown>; stop: () => void } | undefined;
    const watching = (on: boolean) => {
      if (on && !watched) {
        const repo = watchRepo(io, top, () => tell(name));
        const marks = watchReview(store(), () => tell(name, true));
        const kept = watchStore(
          path().then((p) => (p ? store() : undefined)),
          () => tell(name)
        );
        watched = {
          ready: Promise.all([repo.ready, marks.ready, kept.ready]),
          stop: () => (repo.stop(), marks.stop(), kept.stop()),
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
      /** Drops the reviews held, so each is read again: the repos linked to the project changed. */
      forget: () => reviews.clear(),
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
  // The trees handed over to draw on a page of their own (treefy draw, a paste), by a hash of their text: the newest 50, for this run
  const drawn = new Map<string, string>();
  // The GitHub repos being cloned, by their folder, and the history searches running, by repo: what a second ask waits for, or stops
  const cloning = new Map<string, Promise<void>>();
  const searching = new Map<string, AbortController>();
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
  // Started outside a repo, as from a menu: only the ones connected before, maybe none, which the app asks for
  const started = root === undefined ? undefined : add(root);
  // A folder the list names that is gone is skipped, not fatal
  for (const top of listed()) {
    if (existsSync(top)) {
      add(top);
    }
  }

  async function api(req: Request, url: URL): Promise<Response> {
    const q = (key: string) => url.searchParams.get(key) ?? "";
    // Every action JSON only: another site's page can't send that without asking first, which this server never answers
    if (
      (req.method === "POST" || req.method === "PUT") &&
      !/^application\/json\s*(;|$)/i.test(req.headers.get("content-type") ?? "")
    ) {
      return fail(415, "send it as application/json");
    }
    switch (`${req.method} ${url.pathname}`) {
      case "GET /api/projects": {
        return Response.json([...repos.keys()]);
      }
      case "GET /api/version": {
        // And the repo it started with, which the page offers no disconnect for
        return Response.json({ version, started });
      }
      case "POST /api/quit": {
        // It answers, then ends
        setTimeout(end, 0);
        return new Response(null, { status: 204 });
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
              // Told twice, as the page's request ends and its stream is cancelled: once is enough
              if (!listeners.delete(send)) {
                return;
              }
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
        // A big repo takes minutes: this request waits for it, and a second ask for it while it clones waits for that clone
        let clone = slug ? cloning.get(at) : undefined;
        if (slug && !clone && !existsSync(join(at, ".git"))) {
          const fresh = !existsSync(at);
          mkdirSync(dirname(at), { recursive: true });
          clone = gh(["repo", "clone", slug, at], dirname(at))
            .then(
              () => {},
              (e: unknown) => {
                if (fresh) {
                  rmSync(at, { recursive: true, force: true });
                }
                throw e;
              }
            )
            .finally(() => cloning.delete(at));
          cloning.set(at, clone);
        }
        try {
          await clone;
        } catch (e) {
          return fail(400, `${slug} couldn't be cloned: ${message(e)}`);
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
        // Its submodules checked out inside it and not served yet, which the app offers to connect as repos of their own
        const served = [...repos.values()].map((r) => r.top);
        const submodules = (
          await io
            .git([
              "-C",
              top,
              "config",
              "-z",
              "--file",
              ".gitmodules",
              "--get-regexp",
              String.raw`\.path$`,
            ])
            .catch(() => "")
        )
          .split("\0")
          .map((kv) => {
            const folder = resolve(top, kv.slice(kv.indexOf("\n") + 1));
            return { path: relative(top, folder), folder };
          })
          .filter(
            ({ path, folder }) =>
              !!path &&
              !path.startsWith("..") &&
              !isAbsolute(path) &&
              !served.some((s) => relative(s, folder) === "") &&
              existsSync(join(folder, ".git"))
          );
        return Response.json({ name, submodules });
      }
      case "POST /api/pick": {
        // The dialog stays open as long as you take
        const picked = await pick().catch(() => null);
        return picked === null
          ? fail(
              501,
              "no folder dialog here: run treefy app in the repo's folder, which connects it"
            )
          : Response.json({ path: picked ?? null });
      }
      case "POST /api/open": {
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
      case "POST /api/draw": {
        const { text } = ((await req.json().catch(() => undefined)) ??
          {}) as Record<string, unknown>;
        if (typeof text === "string" && text.length > 1024 * 1024) {
          return fail(413, "a tree of at most 1 MB");
        }
        if (typeof text !== "string" || !treesIn(text).length) {
          return fail(400, 'a text that holds a tree, as {"text": "…"}');
        }
        const id = hashOf(text);
        drawn.delete(id);
        drawn.set(id, text);
        for (const old of drawn.keys()) {
          if (drawn.size <= 50) {
            break;
          }
          drawn.delete(old);
        }
        return Response.json({ id });
      }
      case "GET /api/draw": {
        const text = drawn.get(q("id"));
        return text === undefined
          ? fail(
              404,
              `no tree ${q("id")}: treefy keeps a tree only while it runs`
            )
          : Response.json({ text });
      }
      case "DELETE /api/projects": {
        const gone = repos.get(q("name"));
        if (!gone) {
          return fail(404, `no project ${q("name")}`);
        }
        if (q("name") === started) {
          return fail(400, `${started} is the repo treefy app started with`);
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
        url.pathname === "/api/image" ||
        url.pathname === "/api/log") &&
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
      case "GET /api/file":
      case "GET /api/image": {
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
        const at = r && { review: r, side: side as Side };
        if (url.pathname === "/api/image") {
          return await imageOf(path, await image(io, repo.top, path, at));
        }
        // A path whose first folder isn't one here but a linked repo's name, as a tour's step in another repo names one, is read
        // there, in its worktree on the review's branch (core review.ts#linkedDir); a repo by that name beside the project on that
        // branch is linked first, with no press (links.ts#autoLink)
        const first = path.slice(0, path.indexOf("/"));
        const far = async () => {
          if (!first || nameFlaw(first) || existsSync(join(repo.top, first))) {
            return undefined;
          }
          const branch = r ? await branchOf(io, r.target) : undefined;
          const served = [...repos.values()].map((x) => x.top);
          if (
            (await autoLink(await store(), repo.top, [first], branch, served))
              .length
          ) {
            repo.forget();
          }
          const l = linkedRepos(await store());
          const folder = Object.hasOwn(l, first) ? l[first] : undefined;
          return folder
            ? file(
                io,
                await linkedDir(io, folder, branch),
                path.slice(first.length + 1)
              )
            : undefined;
        };
        const text = (await file(io, repo.top, path, at)) ?? (await far());
        return text === undefined
          ? fail(404, `no file ${path}`)
          : new Response(text, {
              headers: { "content-type": "text/plain; charset=utf-8" },
            });
      }
      case "GET /api/log": {
        return Response.json(await log(io, repo.top, path));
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
          // A newer search in the repo stops this one's git, as its request's end does: each runs through all history
          searching.get(repo.top)?.abort();
          const stop = new AbortController();
          searching.set(repo.top, stop);
          try {
            return Response.json(
              await commitsWith(
                repo.top,
                { contents, message: words, paths },
                undefined,
                AbortSignal.any([req.signal, stop.signal])
              )
            );
          } catch (e) {
            return fail(400, message(e));
          } finally {
            if (searching.get(repo.top) === stop) {
              searching.delete(repo.top);
            }
          }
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
        const body: unknown = await req.json().catch(() => undefined);
        const why = flaw(body);
        return why
          ? fail(400, why)
          : Response.json(saveNote(await store(), body as Note));
      }
      case "POST /api/notes/resolve": {
        // Resolved, or open again, as the note's file holds it under its lock, never the page's copy: a reply written since stays
        const body: unknown = await req.json().catch(() => undefined);
        const b = body as { id: unknown; resolved: unknown; reply?: unknown };
        if (
          typeof body !== "object" ||
          body === null ||
          !Object.keys(body).every((k) =>
            ["id", "resolved", "reply"].includes(k)
          ) ||
          typeof b.id !== "string" ||
          typeof b.resolved !== "boolean" ||
          !(
            b.reply === undefined ||
            (typeof b.reply === "string" && b.reply.length <= 20_000)
          )
        ) {
          return fail(
            400,
            'send {"id": "<note>", "resolved": true or false, "reply"?: "<the app\'s own words, at most 20000 characters>"}'
          );
        }
        return noteById(await store(), b.id)
          ? Response.json(
              setResolved(await store(), b.id, b.resolved, b.reply as string)
            )
          : fail(404, `no note ${b.id}`);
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
      case "POST /api/prs/merge":
      case "POST /api/prs/restack":
      case "POST /api/prs/cleanup":
      case "POST /api/prs/checkout": {
        // A refusal says why, gh's in its words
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
      case "GET /api/linked":
      case "POST /api/linked":
      case "DELETE /api/linked":
      case "POST /api/linked/dismiss": {
        // The repos linked to the project, and the folders at its top: a link whose first folder is neither opens nothing (links.ts);
        // and the ones dismissed, which its docs link into and you don't have
        const linked = async () =>
          Response.json({
            repos: linkedRepos(await store()),
            folders: readdirSync(repo.top, { withFileTypes: true })
              .filter((e) => e.isDirectory() && e.name !== ".git")
              .map((e) => e.name)
              .sort(),
            dismissed: dismissedRepos(await store()),
          });
        if (req.method === "GET") {
          return linked();
        }
        if (req.method === "DELETE") {
          if (!unlinkRepo(await store(), q("name"))) {
            return fail(404, `no repo linked as ${q("name")}`);
          }
          repo.forget();
          return new Response(null, { status: 204 });
        }
        const body: unknown = await req.json().catch(() => undefined);
        const b = body as { name: unknown; path: unknown; dismissed: unknown };
        const keys =
          typeof body === "object" && body !== null && !Array.isArray(body)
            ? Object.keys(body).sort().join(",")
            : "";
        // A repo you don't have, dismissed by its name or brought back: its links ask no more
        if (url.pathname === "/api/linked/dismiss") {
          if (
            keys !== "dismissed,name" ||
            typeof b.dismissed !== "boolean" ||
            nameFlaw(b.name)
          ) {
            return fail(
              400,
              `send {"name": "<the first folder of the links into it>", "dismissed": true or false}: ${nameFlaw(b?.name) ?? "dismissed a boolean"}`
            );
          }
          dismissRepo(await store(), b.name as string, b.dismissed);
          return linked();
        }
        if (
          keys !== "name,path" ||
          typeof b.path !== "string" ||
          nameFlaw(b.name)
        ) {
          return fail(
            400,
            `send {"name": "<the first folder of the links into it>", "path": "<the repo's absolute path>"}: ${nameFlaw(b?.name) ?? "a path as a string"}`
          );
        }
        try {
          await linkRepo(await store(), b.name as string, b.path);
        } catch (e) {
          return fail(400, message(e));
        }
        // Each review is read again, a commit's kept one too; the watch tells the pages
        repo.forget();
        return linked();
      }
      case "POST /api/linked/auto": {
        // The repos by these names that sit beside the project on the branch of the review open, linked with no press
        const body: unknown = await req.json().catch(() => undefined);
        const b = body as { names: unknown; entry: unknown };
        if (
          !Array.isArray(b?.names) ||
          b.names.length > 100 ||
          b.names.some((n) => nameFlaw(n)) ||
          typeof b.entry !== "string"
        ) {
          return fail(
            400,
            'send {"names": [<repo names>], "entry": "<the review\'s entry>"}'
          );
        }
        let branch: string | undefined;
        try {
          branch = await branchOf(io, await targetOf(io, repo.top, b.entry));
        } catch (e) {
          return fail(404, message(e));
        }
        const done = await autoLink(
          await store(),
          repo.top,
          b.names as string[],
          branch,
          [...repos.values()].map((x) => x.top)
        );
        if (done.length) {
          repo.forget();
        }
        return Response.json(done);
      }
      case "GET /api/linked/near": {
        // Where the repos by these names likely are, to link with one press: beside the project, or served here (links.ts#nearRepos)
        return Response.json(
          await nearRepos(
            repo.top,
            url.searchParams.getAll("name"),
            [...repos.values()].map((r) => r.top)
          )
        );
      }
      case "GET /api/links": {
        return Response.json(links(await store()));
      }
      case "POST /api/links": {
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
        // A worktree's hunk undone, or applied again: only while its file reads as the review read it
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
        // Its path in the worktree: a submodule's worktree reviews under the submodule's folder, which the review kept says
        let prefix: string;
        try {
          const at = (await repo.reviewOf(ask.entry).value()).repos[0]?.path;
          prefix = at ? `${at}/` : "";
        } catch (e) {
          return fail(400, message(e));
        }
        if (!ask.file.startsWith(prefix)) {
          return fail(400, `${ask.file} is not in ${ask.entry}`);
        }
        const [dir, file] = [target.path, ask.file.slice(prefix.length)];
        // That file's diff alone, as the review reads it, not a whole review again
        const now = async () =>
          patch(await io.git(["-C", dir, ...LIVE, "HEAD", "--", file]))[0];
        // A file the worktree modified; or, to apply a hunk back, one it no longer changes at all
        const f = await now();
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
        try {
          await applyHunk(dir, file, ask.hunk, ask.reverse);
        } catch (e) {
          return fail(409, message(e));
        }
        return Response.json({ hunks: (await now())?.hunks ?? [] });
      }
      case "POST /api/launch": {
        // A file of this repo, or of a worktree's review, opened in the OS's default app: one an image, a PDF or a sheet the page
        // can't show. Only a regular file whose real path, links resolved, is inside that folder
        const body: unknown = await req.json().catch(() => undefined);
        const b = body as { path: unknown; entry?: unknown };
        if (
          typeof body !== "object" ||
          body === null ||
          Array.isArray(body) ||
          !Object.keys(body).every((k) => k === "path" || k === "entry") ||
          typeof b.path !== "string" ||
          !safe(b.path) ||
          (b.entry !== undefined && typeof b.entry !== "string")
        ) {
          return fail(
            400,
            'send {"path": "<a path in the repo>", "entry"?: "<a worktree\'s review>"}'
          );
        }
        let dir = repo.top;
        if (typeof b.entry === "string") {
          try {
            const t = await targetOf(io, repo.top, b.entry);
            if (t.kind === "worktree") {
              dir = t.path;
            }
          } catch (e) {
            return fail(404, message(e));
          }
        }
        const top = realpathSync(dir);
        let real: string;
        try {
          real = realpathSync(join(dir, b.path));
        } catch {
          return fail(404, `no file ${b.path}`);
        }
        const rel = relative(top, real);
        if (
          !rel ||
          rel.startsWith("..") ||
          isAbsolute(rel) ||
          !statSync(real).isFile()
        ) {
          return fail(404, `no file ${b.path} in the repo`);
        }
        if (!opens(real)) {
          return fail(
            403,
            `treefy opens documents and media, never a program or a script: ${b.path}`
          );
        }
        launch(real);
        return Response.json({ opened: b.path });
      }
      case "POST /api/suggestion": {
        // A note's suggestion applied to its worktree's file, or undone: only while those lines read as it expects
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
        const text = await io.read(place.dir, place.path);
        const lines = text?.split("\n");
        const [was, now] = b.undo
          ? [n.suggest.to, n.suggest.from]
          : [n.suggest.from, n.suggest.to];
        const at = n.at.lines[0] - 1;
        const count = was.split("\n").length;
        // A CRLF file's lines read without their \r, and written with it, the last one's as the line it replaces, so endings never mix
        const bare = (s: string) => s.replaceAll(/\r$/gm, "");
        const block = lines?.slice(at, at + count) ?? [];
        if (!lines || bare(block.join("\n")) !== bare(was)) {
          return fail(
            409,
            `${n.at.file}:${n.at.lines[0]} no longer reads as the suggestion ${b.undo ? "left it" : "expects"}: suggest again on the lines as they are`
          );
        }
        const crlf = text!.includes("\r\n");
        const last = !!block.at(-1)?.endsWith("\r");
        lines.splice(
          at,
          count,
          ...bare(now)
            .split("\n")
            .map((l, i, all) =>
              (i < all.length - 1 ? crlf : last) ? `${l}\r` : l
            )
        );
        writeFileSync(file, lines.join("\n"));
        return Response.json({ file: n.at.file });
      }
      case "DELETE /api/links": {
        return deleteLink(await store(), q("from"), q("to"))
          ? new Response(null, { status: 204 })
          : fail(404, `no link from ${q("from")} to ${q("to")}`);
      }
      case "GET /api/tour":
      case "GET /api/prereview": {
        const pre = url.pathname === "/api/prereview";
        const t = (pre ? prereview : tour)(await store(), q("entry"));
        // Its places from this repo's top: the CLI writes them from the home's, a submodule's under its path
        return t
          ? Response.json(tourIn(t, (await repo.path()).replaceAll("\\", "/")))
          : fail(404, `no ${pre ? "pre-review" : "tour"} for ${q("entry")}`);
      }
      // Every doubt the home holds: each from its own repo's top, which a review's path is or ends with (packages/core/src/notes.ts#doubtsIn)
      case "GET /api/doubts": {
        return Response.json(doubts(await store()));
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
        "content-security-policy": "frame-ancestors 'none'",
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
  // sites, not another user of this one, whose curl sends none of what a browser does. A page gets it from its link and keeps it
  // in its tab's session storage, this origin's alone (app/source.ts#runKey), never as a cookie, which a browser sends every port
  // of 127.0.0.1, another account's server too; it sends it as a header, or ?key= where it can send none (an EventSource, an
  // <img>). The mod and a second treefy app read it in the file only you can read, and the browser treefy app opens gets it from
  // the page beside it, as a command line is for all to read. The page itself, the build's files, holds nothing and needs none
  const key = randomBytes(32).toString("base64url");
  const digest = (s: string) => createHash("sha256").update(s).digest();
  const isKey = (s: string | null | undefined) =>
    typeof s === "string" && timingSafeEqual(digest(s), digest(key));
  const server = createServer(async (req, res) => {
    const gone = new AbortController();
    res.on("close", () => gone.abort());
    try {
      // DNS rebinding: a page of another site whose name now leads here still sends that name
      // Any port, as a forwarded one (VS Code Remote, ssh -L) reaches it on another
      const host = req.headers.host;
      if (!/^(127\.0\.0\.1|localhost)(:\d{1,5})?$/.test(host ?? "")) {
        return await send(res, fail(403, `not this server: ${host}`));
      }
      // Another site's page may not even send a blind request here, nor frame a page; browsers say where a request comes from
      const url = new URL(req.url ?? "/", `http://${host}`);
      const site = req.headers["sec-fetch-site"];
      // The page treefy app opens, a file, comes in as another site's: its top-level navigation to / with the key, and nothing more
      const opened =
        req.method === "GET" &&
        req.headers["sec-fetch-mode"] === "navigate" &&
        req.headers["sec-fetch-dest"] === "document" &&
        url.pathname === "/" &&
        isKey(url.searchParams.get("key"));
      if (site && site !== "same-origin" && site !== "none" && !opened) {
        return await send(res, fail(403, "not from this page"));
      }
      if (url.pathname.startsWith("/api/")) {
        const keyed = [
          /^Bearer (.+)$/.exec(req.headers.authorization ?? "")?.[1],
          url.searchParams.get("key"),
        ].some(isKey);
        // The bare address, as treefy app opens it in a browser that can't read the page it writes (a snap's), shows this
        if (!keyed) {
          return await send(
            res,
            fail(401, "no key: open the link treefy app printed")
          );
        }
        return await send(
          res,
          await api(await requestOf(req, url, gone.signal), url)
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
  const at = (server.address() as AddressInfo).port;
  // The key in a file only you can read, under this port, for the mod and a second treefy app, which start no server they ask;
  // beside it, the page that sends a browser on with the key, so treefy app opens the app with only that page's path on its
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
    stop,
  };
  /** Stops it; forced, it drops the connections still open, as the pages' event streams. */
  function stop(force = false) {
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
  }
  /** Stops it and ends, as POST /api/quit asks. */
  function end() {
    stop(true);
    quit();
  }
}

// bun apps/local/server.ts [--port N] [--dev] [--repo <path>]: serves the outermost repo around <path>, or around here, as treefy app does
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
