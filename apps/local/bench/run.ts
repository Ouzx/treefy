import { execFileSync, spawn } from "node:child_process";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { basename, join, resolve } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { parseArgs } from "node:util";
import { gzipSync } from "node:zlib";

import { costs, hidden, opened, pressed, scrolled, timed } from "./page";
import { workspace } from "./workspace";
import type { Workspace } from "./workspace";

/**
 * What treefy costs, on a made-up workspace of 5 repos and 100 PRs (workspace.ts), for this checkout or another one's code:
 *
 *   bun bench/run.ts <folder> [--app <checkout>] [--runs N] [--only count|time] [--out <file.json>] [size|start|asks|live|cli|page ...]
 *   bun bench/run.ts --compare <before.json> <after.json>
 *
 * The folder holds the workspace, made the first time. Each figure is the median of its runs. Times are taken with the real git and
 * a stand-in gh that takes 0.3 s; processes are counted apart, as a git that writes each call down costs a little itself.
 */
const { values, positionals } = parseArgs({
  args: process.argv.slice(2),
  allowPositionals: true,
  options: {
    app: { type: "string" },
    runs: { type: "string", default: "3" },
    out: { type: "string" },
    compare: { type: "boolean" },
    only: { type: "string" },
  },
});

/** Every figure of a run, by its name: "<part>: <what>, <unit>". */
type Figures = Record<string, number>;
const figures: Record<string, number[]> = {};
/** The passes of a part: one that counts processes, then the ones that time, or only one kind of them. */
const passes = (runs: number) => [
  ...(values.only === "time" ? [] : [true]),
  ...(values.only === "count" ? [] : Array.from({ length: runs }, () => false)),
];
const note = (name: string, value: number) => {
  (figures[name] ??= []).push(value);
};
const median = (list: readonly number[]) =>
  [...list].sort((a, b) => a - b)[Math.floor(list.length / 2)] ?? Number.NaN;
const shown = (n: number | undefined) =>
  n === undefined ? "–" : n >= 100 ? String(Math.round(n)) : n.toFixed(1);

const table = (rows: string[][]) => {
  const wide = rows[0]!.map((_, i) =>
    Math.max(...rows.map((r) => r[i]!.length))
  );
  return rows
    .map((r) =>
      r
        .map((x, i) => (i ? x.padStart(wide[i]!) : x.padEnd(wide[i]!)))
        .join("  ")
    )
    .join("\n");
};

/** A process's own CPU time and its ended children's, in ms (/proc/<pid>/stat), its memory in MB, and the folders it watches. */
function usage(pid: number) {
  const stat = readFileSync(`/proc/${pid}/stat`, "utf-8");
  const f = stat
    .slice(stat.lastIndexOf(")") + 2)
    .split(" ")
    .map(Number);
  const status = readFileSync(`/proc/${pid}/status`, "utf-8");
  const fds = `/proc/${pid}/fdinfo`;
  return {
    own: (f[11]! + f[12]!) * 10,
    children: (f[13]! + f[14]!) * 10,
    rss: Number(/VmRSS:\s+(\d+)/.exec(status)![1]) / 1024,
    watches: readdirSync(fds)
      .map((d) => {
        try {
          return readFileSync(join(fds, d), "utf-8").split("inotify wd:")
            .length;
        } catch {
          return 1;
        }
      })
      .reduce((n, x) => n + x - 1, 0),
  };
}

/** treefy app on the workspace, from the code at `app`: its address, and what it used since asked last, once it rests. */
async function serve(app: string, w: Workspace, counting = false) {
  const log = join(w.top, "..", "calls.log");
  writeFileSync(log, "");
  const config = join(w.top, "..", "config");
  mkdirSync(join(config, "treefy"), { recursive: true });
  // Its repos connected too, as repos of their own
  writeFileSync(
    join(config, "treefy", "repos.json"),
    JSON.stringify(["crane", "quay", "buoy", "rope"].map((r) => join(w.top, r)))
  );
  const started = performance.now();
  const run = spawn(
    "bun",
    [join(app, "apps/cli/treefy.ts"), "app", "--no-open", "--port", "0"],
    {
      cwd: w.top,
      env: {
        ...process.env,
        XDG_CONFIG_HOME: config,
        XDG_DATA_HOME: join(config, "data"),
        PATH: [...(counting ? [w.counted] : []), w.gh, process.env.PATH].join(
          ":"
        ),
        TREEFY_BENCH_LOG: log,
      },
      stdio: ["ignore", "pipe", "inherit"],
    }
  );
  // None is left behind when a measure fails
  process.once("exit", () => run.kill());
  const link = await new Promise<string>((done, failed) => {
    run.stdout.on("data", (d: Buffer) => done(d.toString().trim()));
    run.on("exit", (code) => failed(new Error(`treefy app ended: ${code}`)));
  });
  const listening = performance.now() - started;
  const { origin, searchParams } = new URL(link);
  const headers = {
    authorization: `Bearer ${searchParams.get("key")}`,
    "content-type": "application/json",
  };
  const pid = run.pid!;
  let [calls, was] = [0, usage(pid)];
  const lines = () => readFileSync(log, "utf-8").split("\n").filter(Boolean);
  return {
    link,
    pid,
    listening,
    ask: async (path: string, method = "GET") => {
      const t = performance.now();
      const r = await fetch(`${origin}${path}`, { headers, method });
      const body = await r.arrayBuffer();
      if (!r.ok) {
        throw new Error(
          `${path}: ${r.status} ${new TextDecoder().decode(body)}`
        );
      }
      return {
        ms: performance.now() - t,
        kb: body.byteLength / 1024,
        tag: r.headers.get("x-treefy-kept"),
      };
    },
    /** Waits until it and its children use no CPU for `quiet` ms, then what they used since the last time, in ms and calls. */
    rest: async (quiet = 700, most = 90_000) => {
      const from = performance.now();
      let [last, since] = [-1, from];
      while (
        performance.now() - since < quiet &&
        performance.now() - from < most
      ) {
        const u = usage(pid);
        const now = u.own + u.children;
        // A resting server's own housekeeping is a tick now and then
        if (now - last > 10) {
          since = performance.now();
          last = now;
        }
        await sleep(50);
      }
      const now = usage(pid);
      const all = lines();
      const news = all.slice(calls);
      const used = {
        ms: performance.now() - from - quiet,
        own: now.own - was.own,
        children: now.children - was.children,
        git: news.filter((l) => l.startsWith("git ")).length,
        gh: news.filter((l) => l.startsWith("gh ")).length,
      };
      [calls, was] = [all.length, now];
      return used;
    },
    stop: async () => {
      const gone = new Promise((done) => run.once("exit", done));
      run.kill("SIGTERM");
      await gone;
    },
  };
}
const cache = (w: Workspace) => join(w.top, ".git", "treefy", "cache");

/** The server's start, with none of its copies on disk and with all of them: until it listens, answers its project, and rests. */
async function start(app: string, w: Workspace, runs: number) {
  for (const kind of ["cold", "warm"] as const) {
    for (const counting of passes(runs)) {
      if (kind === "cold") {
        rmSync(cache(w), { recursive: true, force: true });
      }
      const s = await serve(app, w, counting);
      const { ms } = await s.ask("/api/project?project=harbor");
      const used = await s.rest();
      if (counting) {
        note(`${kind} start: git processes`, used.git);
        note(`${kind} start: gh processes`, used.gh);
      } else {
        note(`${kind} start: listening, ms`, s.listening);
        note(`${kind} start: the project answered after that, ms`, ms);
        note(`${kind} start: at rest after that, ms`, ms + used.ms);
        note(`${kind} start: CPU, ms`, used.own + used.children);
        note(`${kind} start: memory at rest, MB`, usage(s.pid).rss);
      }
      await s.stop();
    }
  }
}

/** The built page's own files, without its fonts: what it loads at its start, and all of it. */
async function size(app: string) {
  const dist = join(app, "apps/local/dist");
  const html = readFileSync(join(dist, "index.html"), "utf-8");
  for (const [kind, end] of [
    ["JS", ".js"],
    ["CSS", ".css"],
  ] as const) {
    const all = readdirSync(dist).filter((f) => f.endsWith(end));
    for (const [what, files] of [
      ["at the start", all.filter((f) => html.includes(f))],
      ["in all", all],
    ] as const) {
      const bytes = files.map((f) => readFileSync(join(dist, f)));
      const sum = (n: readonly number[]) => n.reduce((a, b) => a + b, 0) / 1024;
      note(`page's ${kind} ${what}, KB`, sum(bytes.map((b) => b.length)));
      note(
        `page's ${kind} ${what}, gzipped, KB`,
        sum(bytes.map((b) => gzipSync(b).length))
      );
    }
  }
}

const of = (project: string, path: string) =>
  `/api/${path}${path.includes("?") ? "&" : "?"}project=${project}`;
const ASKS: [string, string][] = [
  ["project", of("harbor", "project")],
  ["review, a small branch", of("harbor", "review?entry=branch:wt/crane-17")],
  ["review, 150 files", of("harbor", "review?entry=branch:wt/task-15")],
  ["review, a commit", of("harbor", "review?entry=commit:HEAD")],
  ["PRs of the repo", of("crane", "prs?again=1")],
  ["PRs of every repo", of("harbor", "prs?inside=1")],
  ["lanes", of("crane", "lanes")],
  ["about", of("harbor", "about")],
  ["tasks", of("harbor", "tasks")],
  ["marks", of("harbor", "marks")],
  ["sessions", of("harbor", "sessions")],
  ["files", of("crane", "files")],
  ["a 20,000-line file", of("crane", "file?path=src/ledger.ts")],
  ["blame, 120 lines", of("crane", "blame?path=src/part3/mod3.ts")],
  ["log of a file", of("crane", "log?path=src/part3/mod3.ts")],
  ["search in files", of("crane", "grep?pattern=keeps&word=1")],
  ["definitions", of("crane", "defs?name=step3x2")],
  ["a sync of every repo", of("harbor", "sync?again=1")],
];

/** Each request: its answer's time, then what the server did for it until it rests. */
async function asks(app: string, w: Workspace, runs: number) {
  for (const counting of passes(1)) {
    const s = await serve(app, w, counting);
    await s.ask("/api/project?project=harbor");
    // What it reads ahead first, on another version's workspace all of it
    await s.rest(2500, 400_000);
    for (const [name, path] of ASKS) {
      // The first ask makes a copy where there is none
      const method = path.includes("/sync") ? "POST" : "GET";
      await s.ask(path, method);
      await s.rest(300);
      for (let i = 0; i < (counting ? 1 : runs); i++) {
        const { ms, kb } = await s.ask(path, method);
        const used = await s.rest(300);
        if (counting) {
          note(`${name}: git and gh processes`, used.git + used.gh);
        } else {
          note(`${name}: answered, ms`, ms);
          note(`${name}: CPU, ms`, used.own + used.children);
          note(`${name}: size, KB`, kb);
        }
      }
    }
    if (!counting) {
      // Every change opened, twice over: what stays in memory
      for (let i = 0; i < 2; i++) {
        const { entries } = JSON.parse(
          execFileSync(
            "curl",
            [
              "-s",
              "-H",
              `Authorization: Bearer ${new URL(s.link).searchParams.get("key")}`,
              `${new URL(s.link).origin}/api/project?project=harbor`,
            ],
            { encoding: "utf-8", maxBuffer: Infinity }
          )
        ) as { entries: { id: string }[] };
        for (const e of entries) {
          await s.ask(of("harbor", `review?entry=${encodeURIComponent(e.id)}`));
        }
        await s.rest();
      }
      note(
        "server: memory once every change was read twice, MB",
        usage(s.pid).rss
      );
    }
    await s.stop();
  }
}

/** treefy's verbs, each run where an agent runs it: in a worktree of a submodule. */
async function cli(app: string, w: Workspace, runs: number) {
  const treefy = join(app, "apps/cli/treefy.ts");
  const log = join(w.top, "..", "calls.log");
  const at = w.trees["crane:wt/crane-17"]!;
  const verbs: [string, string[]][] = [
    ["--version", ["--version"]],
    ["docs <file>", ["docs", "src/part3/mod3.ts"]],
    ["review", ["review"]],
    ["check /dev/null", ["check", "/dev/null"]],
    ["ready", ["ready"]],
    ["next", ["next"]],
    ["order", ["order"]],
    ["task", ["task"]],
    ["notes --json", ["notes", "--json"]],
  ];
  for (const [name, args] of verbs) {
    for (const counting of passes(runs)) {
      writeFileSync(log, "");
      const t = performance.now();
      try {
        execFileSync("bun", [treefy, ...args], {
          cwd: at,
          env: {
            ...process.env,
            PATH: [
              ...(counting ? [w.counted] : []),
              w.gh,
              process.env.PATH,
            ].join(":"),
            TREEFY_BENCH_LOG: log,
          },
          maxBuffer: Infinity,
          stdio: ["ignore", "pipe", "pipe"],
        });
      } catch (e) {
        // Flags left are an exit 1
        if ((e as { status?: number }).status !== 1) {
          throw e;
        }
      }
      if (counting) {
        note(
          `treefy ${name}: git and gh processes`,
          readFileSync(log, "utf-8").split("\n").filter(Boolean).length
        );
      } else {
        note(`treefy ${name}: ms`, performance.now() - t);
      }
    }
  }
}

const BRANCH = "entry=branch%3Awt%2Fcrane-17";
const BIG = "entry=branch%3Awt%2Ftask-15";
/** The views, each by its route and what shows it is drawn. */
const VIEWS: [string, string, string][] = [
  ["overview", "#overview", ".ix-main"],
  ["review", `#review?${BRANCH}`, ".chgpane .chg .cl"],
  ["review of 150 files", `#review?${BIG}`, ".chgpane .chg .cl"],
  ["diff", `#diff?${BRANCH}`, ".chgpane .chg .cl"],
  ["diff of 150 files", `#diff?${BIG}`, ".chgpane .chg .cl"],
  ["wizard", `#wizard?${BRANCH}&step=0`, ".chg .cl"],
  ["files", "#files?file=crane%2Fsrc%2Fpart3%2Fmod3.ts", "[data-vi]"],
  ["files, 20,000 lines", "#files?file=crane%2Fsrc%2Fledger.ts", "[data-vi]"],
  ["docs", "#docs", ".atlas-stage [role=img] g g"],
  ["prs", "#prs", ".atlas-stage [role=img] g g"],
];

/**
 * The page at rest for a minute, then an agent at work beside it, a file saved now and then: what the server and the page do for
 * each, with Overview, Review and Diff open, then with the tab in the background; and last a minute with the bell on, whose reads
 * come every 20 seconds.
 */
async function live(app: string, w: Workspace, runs: number) {
  const file = join(w.trees["crane:wt/crane-17"]!, "src/part3/mod3.ts");
  const kept = readFileSync(file, "utf-8");
  for (const counting of passes(1)) {
    const s = await serve(app, w, counting);
    const { browser, page } = await opened(s.link);
    let { busy } = await costs(page);
    /** What a stretch of time cost, or each act in it: processes when they're counted, else the server's and the page's CPU. */
    const cost = async (name: string, times: number, act: () => unknown) => {
      const was = await busy();
      const used = (await act()) as Awaited<ReturnType<typeof s.rest>>;
      if (counting) {
        note(`${name}: git and gh processes`, (used.git + used.gh) * times);
      } else {
        note(
          `${name}: server CPU, ms`,
          Math.max(0, used.own + used.children) * times
        );
        note(`${name}: page's main thread, ms`, ((await busy()) - was) * times);
      }
    };
    const minute = (name: string) =>
      cost(name, 1.5, async () => (await sleep(40_000), s.rest(100)));
    const saved = async (name: string) => {
      for (let i = 0; i < (counting ? 1 : runs); i++) {
        await cost(`a file saved, ${name}`, 1, async () => {
          appendFileSync(file, `// ${name} ${i}\n`);
          await sleep(500);
          return s.rest(4000);
        });
      }
    };
    for (const [name, hash, ready] of VIEWS.filter(([n]) =>
      ["overview", "review", "diff"].includes(n)
    )) {
      await timed(page, hash, ready);
      // The start's own work, and what it reads ahead, is start's to measure
      await s.rest(5000, 400_000);
      if (name === "overview") {
        await minute("a minute at rest");
        if (!counting) {
          note("at rest: folders watched", usage(s.pid).watches);
          note("at rest: server's memory, MB", usage(s.pid).rss);
        }
      }
      await saved(`${name} open`);
    }
    await hidden(page, true);
    await saved("the tab in the background");
    await browser.close();
    await s.rest(2500);
    const rung = await opened(s.link, true);
    ({ busy } = await costs(rung.page));
    await timed(rung.page, VIEWS[0]![1], VIEWS[0]![2]);
    await s.rest(5000, 400_000);
    await minute("a minute with the bell on");
    writeFileSync(file, kept);
    await rung.browser.close();
    await s.stop();
  }
}

/** The page: how long each view takes to open, the first time and again; what it holds in memory after a long use. */
async function look(app: string, w: Workspace, runs: number) {
  const s = await serve(app, w);
  await s.ask("/api/project?project=harbor");
  await s.rest(2500, 400_000);
  for (let i = 0; i < runs; i++) {
    const from = performance.now();
    const { browser, page, errors } = await opened(s.link);
    await page.locator(".ix-main").first().waitFor();
    note(
      "page: browser started to Overview's rows, ms",
      performance.now() - from
    );
    note(
      "page: address opened to Overview's rows, ms",
      await page.evaluate(() => performance.now())
    );
    const { busy, held } = await costs(page);
    await sleep(3000);
    note("page: main thread used by the start, ms", await busy());
    for (const [name, hash, ready] of VIEWS.slice(1)) {
      note(`page: ${name} opened, ms`, await timed(page, hash, ready));
      await sleep(400);
      await timed(page, "#overview", ".ix-main");
      note(`page: ${name} opened again, ms`, await timed(page, hash, ready));
      await sleep(400);
    }
    // One long card in the way: the 20,000-line file's page of Files, then 150 files' cards
    await timed(page, VIEWS[7]![1], VIEWS[7]![2]);
    note(
      "page: a 20,000-line file scrolled, a slow frame (95th percentile), ms",
      await scrolled(page, VIEWS[7]![2])
    );
    await timed(page, VIEWS[2]![1], VIEWS[2]![2]);
    note(
      "page: 150 files' cards scrolled, a slow frame (95th percentile), ms",
      await scrolled(page, VIEWS[2]![2])
    );
    await timed(page, VIEWS[1]![1], VIEWS[1]![2]);
    await sleep(400);
    note("page: a card folded, ms", await pressed(page, ".chgpane .chg .ch"));
    note("page: a card unfolded, ms", await pressed(page, ".chgpane .chg .ch"));
    await page.keyboard.press("Control+KeyP");
    await page.locator(".palette input").waitFor();
    const typed = performance.now();
    await page.locator(".palette input").pressSequentially("part3/mod");
    await page
      .locator(".palette [role=option]", { hasText: "part3/mod" })
      .first()
      .waitFor();
    note(
      "page: nine letters in the box, listed, ms",
      performance.now() - typed
    );
    await page.keyboard.press("Escape");
    if (i === 0) {
      // On Overview, once the code queued to be colored is: held till then, whatever view shows
      const rested = async () => {
        await timed(page, VIEWS[0]![1], VIEWS[0]![2]);
        await sleep(20_000);
        await held();
        return held();
      };
      const before = await rested();
      note("page: heap after each view, MB", before.heap);
      for (let n = 0; n < 12; n++) {
        for (const [, hash, ready] of VIEWS) {
          await timed(page, hash, ready);
          await sleep(60);
        }
      }
      const after = await rested();
      note("page: heap after twelve rounds of the views, MB", after.heap);
      note("page: nodes after twelve rounds", after.nodes);
      note("page: listeners after twelve rounds", after.listeners);
    }
    if (errors.length) {
      throw new Error(errors.join("\n"));
    }
    await browser.close();
  }
  await s.stop();
}

const PARTS = { size, start, asks, live, cli, page: look } as const;

if (values.compare) {
  const [before, after] = positionals.map(
    (f) => JSON.parse(readFileSync(f, "utf-8")) as Figures
  );
  const names = [...new Set([before, after].flatMap((x) => Object.keys(x!)))];
  console.log(
    table([
      ["", "before", "after", "change"],
      ...names.map((n) => {
        const [a, b] = [before![n], after![n]];
        return [
          n,
          shown(a),
          shown(b),
          a && b !== undefined ? `${Math.round((b / a - 1) * 100)}%` : "",
        ];
      }),
    ])
  );
} else {
  const [folder, ...parts] = positionals;
  if (!folder) {
    throw new Error("name a folder for the workspace");
  }
  const dir = resolve(folder);
  const known = join(dir, "workspace.json");
  if (!existsSync(known)) {
    mkdirSync(dir, { recursive: true });
    writeFileSync(known, JSON.stringify(workspace(dir), null, 2));
  }
  const w = JSON.parse(readFileSync(known, "utf-8")) as Workspace;
  const app = resolve(
    values.app ?? join(import.meta.dirname, "..", "..", "..")
  );
  for (const part of parts.length ? parts : Object.keys(PARTS)) {
    await PARTS[part as keyof typeof PARTS](app, w, Number(values.runs));
  }
  const out: Figures = Object.fromEntries(
    Object.entries(figures).map(([n, list]) => [n, median(list)])
  );
  console.log(
    table([
      [basename(app), "median", "least", "most"],
      ...Object.entries(figures).map(([n, l]) => [
        n,
        shown(median(l)),
        shown(Math.min(...l)),
        shown(Math.max(...l)),
      ]),
    ])
  );
  if (values.out) {
    writeFileSync(values.out, `${JSON.stringify(out, null, 2)}\n`);
  }
}
