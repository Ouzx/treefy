import { basename } from "node:path";

import { repo, scratch, write } from "@treefy/core/test/fixture";
import {
  afterAll,
  beforeEach,
  describe,
  expect,
  onTestFinished,
  test,
  vi,
} from "vitest";

import { serve } from "../server";
import { resolveNote, reviewed, saveReviewed } from "../shared/notes";
import { api, runKey, snapshot } from "./source";
import type { Snapshot } from "./types";

const AT = "2026-11-25T10:00:00.000Z";
const LATER = "2026-11-25T11:00:00.000Z";

// This browser's storage, as a page has it
const storage = new Map<string, string>();
(globalThis as { localStorage?: Storage }).localStorage = {
  getItem: (k: string) => storage.get(k) ?? null,
  setItem: (k: string, v: string) => void storage.set(k, String(v)),
  removeItem: (k: string) => void storage.delete(k),
  key: (i: number) => [...storage.keys()][i] ?? null,
  get length() {
    return storage.size;
  },
  clear: () => storage.clear(),
} as Storage;

const servers: { stop(force?: boolean): unknown }[] = [];

afterAll(() => {
  for (const s of servers) {
    s.stop(true);
  }
});

test("the server's first read of a project sends what this browser kept of its review, once: merged into the file, and the browser's copy gone", async () => {
  const dir = repo({ "a.ts": "a\n" });
  process.env.XDG_CONFIG_HOME = scratch();
  const server = await serve({
    root: dir,
    port: 0,
    dist: `${write(scratch(), { "dist/index.html": "<p>treefy</p>" })}/dist`,
    warm: false,
  });
  servers.push(server);
  // The page's requests, to this server
  const real = globalThis.fetch;
  const asked: string[] = [];
  const keys = new Set<unknown>();
  globalThis.fetch = (url: string | URL | Request, init?: RequestInit) => (
    asked.push(`${init?.method ?? "GET"} ${String(url)}`),
    keys.add((init?.headers as Record<string, string>)?.authorization),
    real(`http://127.0.0.1:${server.port}${String(url)}`, init)
  );
  const name = basename(dir);
  const store = `${dir}/.git/treefy`;
  // Another app marked in the file already
  saveReviewed(store, "", () => ({
    "branch:x": {
      marks: ["m2"],
      marked: { m2: { rev: "h2", at: LATER } },
      answers: { "Why?": "the file's" },
    },
  }));
  // What this browser kept before the server did, and what it keeps still: another project's, its settings
  const old = {
    [`treefy:marks:${name}:branch:x`]: ["m1"],
    [`treefy:marked:${name}:branch:x`]: { m1: { rev: "h1", at: AT } },
    [`treefy:answers:${name}:branch:x`]: { "Why?": "mine", "How?": "so" },
    [`treefy:verdicts:${name}`]: {
      "branch:x": { kind: "approved", rev: "h1", at: AT },
    },
    [`treefy:seen-at:${name}`]: { "commit:c1": { rev: "c1", at: AT } },
    "treefy:marks:other:branch:x": ["o"],
    "treefy:settings": {},
  };
  for (const [k, v] of Object.entries(old)) {
    storage.set(k, JSON.stringify(v));
  }
  const want = {
    "branch:x": {
      marks: ["m2", "m1"],
      marked: { m2: { rev: "h2", at: LATER }, m1: { rev: "h1", at: AT } },
      answers: { "Why?": "the file's", "How?": "so" },
      verdict: { kind: "approved", rev: "h1", at: AT },
    },
    "commit:c1": {
      marks: [],
      marked: {},
      answers: {},
      seen: { rev: "c1", at: AT },
    },
  };
  // The key it was given goes with every ask, with no cookie behind it
  const src = api(server.key);
  expect(await src.reviewed(name)).toEqual(want);
  expect(reviewed(store, "")).toEqual(want);
  expect([...storage.keys()].sort()).toEqual([
    "treefy:marks:other:branch:x",
    "treefy:settings",
  ]);
  // Once: read again, here or on a new page, nothing is sent
  asked.length = 0;
  expect(await src.reviewed(name)).toEqual(want);
  expect(await api(server.key).reviewed(name)).toEqual(want);
  expect(asked).toEqual([
    `GET /api/marks?project=${name}`,
    `GET /api/marks?project=${name}`,
  ]);
  // And a change goes to the file
  expect(
    await src.saveReview(name, { entry: "branch:x", unmark: ["m1"] })
  ).toMatchObject({ "branch:x": { marks: ["m2"] } });
  expect(reviewed(store, "")["branch:x"]?.marks).toEqual(["m2"]);
  expect(keys).toEqual(new Set([`Bearer ${server.key}`]));
  globalThis.fetch = real;
});

test("a snapshot page keeps your review in this browser, each part under the key it always had", async () => {
  storage.clear();
  const src = snapshot({ projects: {} } as unknown as Snapshot);
  await src.saveReview("p", {
    entry: "branch:x",
    mark: { m1: { rev: "h1", at: AT } },
    answers: { "Why?": "so" },
    verdict: { kind: "changes", rev: "h1", at: AT },
  });
  await src.saveReview("p", {
    entry: "commit:c1",
    seen: { rev: "c1", at: LATER },
  });
  expect(
    Object.fromEntries(
      [...storage].map(([k, v]) => [k, JSON.parse(v) as unknown])
    )
  ).toEqual({
    "treefy:marks:p:branch:x": ["m1"],
    "treefy:marked:p:branch:x": { m1: { rev: "h1", at: AT } },
    "treefy:answers:p:branch:x": { "Why?": "so" },
    "treefy:verdicts:p": {
      "branch:x": { kind: "changes", rev: "h1", at: AT },
    },
    "treefy:seen-at:p": { "commit:c1": { rev: "c1", at: LATER } },
  });
  expect(await src.reviewed("p")).toEqual({
    "branch:x": {
      marks: ["m1"],
      marked: { m1: { rev: "h1", at: AT } },
      answers: { "Why?": "so" },
      verdict: { kind: "changes", rev: "h1", at: AT },
    },
    "commit:c1": {
      marks: [],
      marked: {},
      answers: {},
      seen: { rev: "c1", at: LATER },
    },
  });
});

test("a copy this page holds isn't sent again: the same object read again, and as a change is told only what came out another is given", async () => {
  const dir = repo({ "a.ts": "a\n" });
  process.env.XDG_CONFIG_HOME = scratch();
  const server = await serve({
    root: dir,
    port: 0,
    dist: `${write(scratch(), { "dist/index.html": "<p>treefy</p>" })}/dist`,
    warm: false,
  });
  servers.push(server);
  const real = globalThis.fetch;
  const got: { url: string; status: number; body: number }[] = [];
  globalThis.fetch = async (
    url: string | URL | Request,
    init?: RequestInit
  ) => {
    const r = await real(`http://127.0.0.1:${server.port}${String(url)}`, init);
    const body = await r.clone().arrayBuffer();
    got.push({
      url: String(url),
      status: r.status,
      body: body.byteLength,
    });
    return r;
  };
  onTestFinished(() => void (globalThis.fetch = real));
  const name = basename(dir);
  const [one, two] = [api(server.key), api(server.key)];
  const news: string[] = [];
  const heads = (p: { head: { dirty: boolean } }) =>
    void news.push(`dirty: ${p.head.dirty}`);
  const first = await one.project(name);
  await two.project(name);
  got.length = 0;
  // Read again: the copy it holds, not one like it, and nothing sent
  expect(await one.project(name, heads)).toBe(first);
  await vi.waitFor(() => expect(got).toHaveLength(2));
  expect(got.map((x) => [x.status, x.body])).toEqual([
    [204, 0],
    [204, 0],
  ]);
  // Told of a change that changed nothing of it
  got.length = 0;
  await one.project(name, heads, true);
  expect(got.map((x) => x.status)).toEqual([204]);
  expect(news).toEqual([]);
  // One that did: each page is given it once, the one that asks late too
  write(dir, { "a.ts": "b\n" });
  got.length = 0;
  await one.project(name, heads, true);
  await two.project(name, heads, true);
  expect(news).toEqual(["dirty: true", "dirty: true"]);
  expect(got.map((x) => x.status)).toEqual([200, 200]);
});

test("a review given from the server's copy, whose newer one can't be read, says so", async () => {
  const real = globalThis.fetch;
  onTestFinished(() => void (globalThis.fetch = real));
  globalThis.fetch = async (url: string | URL | Request) =>
    String(url).includes("&after=")
      ? Response.json({ error: "git: index.lock is held" }, { status: 500 })
      : Response.json({ files: [] }, { headers: { "x-treefy-kept": "t1" } });
  const fresh = vi.fn<(r: unknown) => void>();
  const failed = vi.fn<(why: unknown) => void>();
  expect(await api().review("repo", "branch:a", fresh, false, failed)).toEqual({
    files: [],
  });
  await vi.waitFor(() =>
    expect(failed).toHaveBeenCalledWith(new Error("git: index.lock is held"))
  );
  expect(fresh).not.toHaveBeenCalled();
});

test("a search asked again drops the one before: its signal aborts the request, and so the server's git", async () => {
  const dir = repo({ "a.ts": "x\n" });
  process.env.XDG_CONFIG_HOME = scratch();
  const server = await serve({
    root: dir,
    port: 0,
    dist: `${write(scratch(), { "dist/index.html": "<p>treefy</p>" })}/dist`,
    warm: false,
  });
  servers.push(server);
  const real = globalThis.fetch;
  const signals: (AbortSignal | null | undefined)[] = [];
  globalThis.fetch = (url: string | URL | Request, init?: RequestInit) => (
    signals.push(init?.signal),
    real(`http://127.0.0.1:${server.port}${String(url)}`, init)
  );
  try {
    const src = api(server.key);
    expect(await src.grep!(basename(dir), { pattern: "x" })).toEqual({
      hits: [{ path: "a.ts", line: 1, text: "x" }],
      cut: false,
    });
    const gone = new AbortController();
    gone.abort();
    await expect(
      src.grep!(basename(dir), { pattern: "x" }, undefined, gone.signal)
    ).rejects.toThrow(/abort/i);
    expect(signals.at(-1)).toBe(gone.signal);
  } finally {
    globalThis.fetch = real;
  }
});

describe("listen: what the server tells of changes, one stream for every window, as a browser opens six connections to it at most", () => {
  /** The streams opened, each as the page's EventSource. */
  let streams: {
    closed: boolean;
    onopen(): void;
    onmessage(m: object): void;
  }[];
  /** A window of the app on a run: what it was told, and its document, for the browser to freeze it. */
  const open = (key: string) => {
    const page = new EventTarget();
    (globalThis as { document?: unknown }).document = page;
    const told: unknown[][] = [];
    api(key).listen!((project, marks) => told.push([project, marks]));
    return {
      told,
      freeze: () => page.dispatchEvent(new Event("freeze")),
      resume: () => page.dispatchEvent(new Event("resume")),
    };
  };
  const live = () => streams.filter((s) => !s.closed);
  const say = (told: object) =>
    live()[0]!.onmessage({ data: JSON.stringify(told) });
  const until = (n: number) => expect.poll(() => streams.length).toBe(n);
  /** Long enough for a stream or a message that shouldn't be to show. */
  const settled = () => new Promise((done) => setTimeout(done, 50));
  beforeEach(() => {
    streams = [];
    (globalThis as { EventSource?: unknown }).EventSource = class {
      closed = false;
      constructor() {
        streams.push(this as never);
      }
      close() {
        this.closed = true;
      }
    };
  });

  afterAll(() => {
    delete (globalThis as { document?: unknown }).document;
    delete (globalThis as { EventSource?: unknown }).EventSource;
  });

  test("three windows share one, each told of each change once; a run of its own, one more", async () => {
    const windows = [open("k1"), open("k1"), open("k1")];
    await until(1);
    live()[0]!.onopen();
    say({ project: "tea", marks: true });
    say({ project: "jam" });
    for (const w of windows) {
      await expect
        .poll(() => w.told)
        .toEqual([
          ["tea", true],
          ["jam", undefined],
        ]);
    }
    // A window left open from before the app was started again holds nothing back
    open("k2");
    await until(2);
    expect(live()).toHaveLength(2);
  });

  test("the window that has it frozen, the next opens its own, and all read again; one frozen as it waits takes no turn", async () => {
    const [first, waiting, last] = [open("k3"), open("k3"), open("k3")];
    await until(1);
    live()[0]!.onopen();
    await settled();
    waiting.freeze();
    first.freeze();
    await until(2);
    expect(live()).toHaveLength(1);
    expect(last.told).toEqual([]);
    live()[0]!.onopen();
    expect(last.told).toEqual([[undefined, undefined]]);
    say({ project: "tea" });
    expect(last.told.at(-1)).toEqual(["tea", undefined]);
    // Back from it, a window reads again what it missed, and waits its turn again
    first.told.length = 0;
    first.resume();
    expect(first.told).toEqual([[undefined, undefined]]);
    await settled();
    expect(live()).toHaveLength(1);
    last.freeze();
    await until(3);
    expect(live()).toHaveLength(1);
  });

  test("a stream the browser opens again after it dropped has every window read again", async () => {
    const [a, b] = [open("k4"), open("k4")];
    await until(1);
    live()[0]!.onopen();
    await settled();
    expect([a.told, b.told]).toEqual([[], []]);
    live()[0]!.onopen();
    for (const w of [a, b]) {
      await expect.poll(() => w.told).toEqual([[undefined, undefined]]);
    }
  });
});

test("api: an image's address names its project, path and side, and the run's key when the page holds it, as an <img> sends no header", () => {
  expect(
    api("k&1").image!("tea timer", "art/cup #1.png", {
      entry: "branch:wt/x",
      side: "base",
    })
  ).toBe(
    "/api/image?project=tea%20timer&path=art%2Fcup%20%231.png&entry=branch%3Awt%2Fx&side=base&key=k%261"
  );
  expect(api().image!("tea", "a.svg")).toBe(
    "/api/image?project=tea&path=a.svg"
  );
});

test("the run's key: the link's, kept in this tab's session storage, which is this origin's and so this port's alone, for a reload; none without either", () => {
  const tab = new Map<string, string>();
  const session = {
    getItem: (k: string) => tab.get(k) ?? null,
    setItem: (k: string, v: string) => void tab.set(k, v),
  } as Storage;
  const url = (q = "") => new URL(`http://127.0.0.1:8733/${q}`);
  expect(runKey(url(), () => session)).toBeUndefined();
  expect(runKey(url("?key=k1&project=a"), () => session)).toBe("k1");
  // A reload, the key gone from the address
  expect(runKey(url(), () => session)).toBe("k1");
  // A new run's link, in the same tab
  expect(runKey(url("?key=k2"), () => session)).toBe("k2");
  expect(runKey(url(), () => session)).toBe("k2");
  // Storage refused: the link's alone
  const refused = () => {
    throw new Error("SecurityError");
  };
  expect([runKey(url("?key=k3"), refused), runKey(url(), refused)]).toEqual([
    "k3",
    undefined,
  ]);
});

test("api: resolving a note asks the server to change only that, under its lock; a snapshot page does the same in this browser", async () => {
  const dir = repo({ "a.ts": "a\n" });
  process.env.XDG_CONFIG_HOME = scratch();
  const server = await serve({
    root: dir,
    port: 0,
    dist: `${write(scratch(), { "dist/index.html": "<p>treefy</p>" })}/dist`,
    warm: false,
  });
  servers.push(server);
  const real = globalThis.fetch;
  globalThis.fetch = (url: string | URL | Request, init?: RequestInit) =>
    real(`http://127.0.0.1:${server.port}${String(url)}`, init);
  const note = {
    id: "n1",
    session: "s1",
    at: {},
    text: "Why?",
    created: AT,
  };
  try {
    const src = api(server.key);
    const name = basename(dir);
    await src.saveNote(name, note);
    resolveNote(`${dir}/.git/treefy`, "n1", "Because.");
    expect(await src.resolve(name, "n1", false)).toEqual({
      ...note,
      reply: "Because.",
    });
    expect(await src.resolve(name, "n1", true, "Applied.")).toEqual({
      ...note,
      reply: "Because.",
      resolved: expect.any(String),
    });
  } finally {
    globalThis.fetch = real;
  }
  storage.clear();
  const page = snapshot({ projects: {} } as unknown as Snapshot);
  await page.saveNote("p", note);
  expect(await page.resolve("p", "n1", true, "Applied.")).toEqual({
    ...note,
    reply: "Applied.",
    resolved: expect.any(String),
  });
  expect(await page.resolve("p", "n1", false, "Applied.")).toEqual(note);
  expect(await page.notes("p", "s1")).toEqual([note]);
});

test("snapshot: a note keeps where in the app it was written, and each of its places where it was added, resolved or not", async () => {
  storage.clear();
  const page = snapshot({ projects: {} } as unknown as Snapshot);
  const note = {
    id: "n2",
    session: "s1",
    entry: "branch:wt/steep-alarm",
    at: {
      file: "src/brew.ts",
      lines: [4, 9] as [number, number],
      from: {
        view: "review" as const,
        entry: "branch:wt/steep-alarm",
        doc: "docs/brew.md",
        node: "0.1",
        label: "Review › Pour › brew.ts 4–9",
      },
    },
    text: "Why four?",
    created: AT,
    from: {
      view: "tour" as const,
      tour: "The app",
      step: 3,
      label: "Tour › The app › step 4",
    },
  };
  await page.saveNote("p", note);
  expect(await page.notes("p", "s1")).toEqual([note]);
  expect(await page.resolve("p", "n2", true)).toEqual({
    ...note,
    resolved: expect.any(String),
  });
});

test("api: the work as tasks, two names made one task, and an action on a PR of another repo of the workspace, each by its route", async () => {
  const real = globalThis.fetch;
  const asked: [string, string, unknown][] = [];
  globalThis.fetch = async (
    url: string | URL | Request,
    init?: RequestInit
  ) => (
    asked.push([
      init?.method ?? "GET",
      String(url),
      init?.body && JSON.parse(String(init.body)),
    ]),
    Response.json({ lines: [], links: {} })
  );
  try {
    const src = api();
    expect(await src.tasks!("tea")).toEqual({ lines: [], links: {} });
    await src.act!("tea", "review", { number: 7 }, "apps/web");
    await src.act!("tea", "review", { number: 7 }, "");
  } finally {
    globalThis.fetch = real;
  }
  expect(asked).toEqual([
    ["GET", "/api/tasks?project=tea", undefined],
    ["POST", "/api/prs/review?project=tea&repo=apps%2Fweb", { number: 7 }],
    ["POST", "/api/prs/review?project=tea", { number: 7 }],
  ]);
});
