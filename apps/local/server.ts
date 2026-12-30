import { execFile } from "node:child_process";
import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { createServer } from "node:http";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { homedir } from "node:os";
import { basename, dirname, join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";

import cli from "../cli/package.json";
import { build, fresh, sources } from "./build";
import { appRoutes } from "./modules/app/app.routes";
import { asset, built, embedded } from "./modules/app/assets";
import { openFile, openPage, showApp } from "./modules/app/open";
import { backgroundRoutes } from "./modules/background/background.routes";
import { codeRoutes } from "./modules/code/code.routes";
import { drawRoutes } from "./modules/draw/draw.routes";
import { filesRoutes } from "./modules/files/files.routes";
import { linkedRoutes } from "./modules/linked/linked.routes";
import { liveRoutes } from "./modules/live/live.routes";
import { marksRoutes } from "./modules/marks/marks.routes";
import { notesRoutes } from "./modules/notes/notes.routes";
import { overviewRoutes } from "./modules/overview/overview.routes";
import { gh as ghCli } from "./modules/prs/prs";
import type { Gh } from "./modules/prs/prs";
import { prsRoutes } from "./modules/prs/prs.routes";
import { recordRoutes } from "./modules/record/record.routes";
import { pickFolder } from "./modules/repos/pick";
import { repoAt } from "./modules/repos/repo";
import type { Repo, Served } from "./modules/repos/repo";
import { reposRoutes } from "./modules/repos/repos.routes";
import { fetchRemote } from "./modules/repos/sync";
import { reviewRoutes } from "./modules/review/review.routes";
import { tasksRoutes } from "./modules/tasks/tasks.routes";
import { timeRoutes } from "./modules/time/time.routes";
import { pruneOld } from "./shared/clean";
import { safe } from "./shared/data";
import { fail, hashOf, message } from "./shared/http";
import { io } from "./shared/io";
import { got, home, writable } from "./shared/notes";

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
 * What the page may load and run: the build's own files, from this server alone, and no script written in the page, so words of a
 * repo's or a PR's that got into it as HTML would still run nothing. Styles on the elements are how the app draws, and the icons in
 * its stylesheets are data. No page of anyone's may frame it.
 */
const POLICY = [
  "default-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' data:",
  "object-src 'none'",
  "base-uri 'none'",
  "form-action 'none'",
  "frame-ancestors 'none'",
].join("; ");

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
  fetch = fetchRemote,
  pick = pickFolder,
  show,
  front,
  launch = openFile,
  visit = openPage,
  warm = true,
  version = cli.version,
  quit = () => process.exit(0),
}: {
  root?: string;
  port?: number;
  dev?: boolean;
  dist?: string;
  gh?: Gh;
  /** Fetches a repo's remote, as the app asks it to (modules/repos/sync.ts#fetchRemote); a test gives its own, so none goes out. */
  fetch?: (top: string) => Promise<boolean>;
  pick?: () => Promise<string | undefined>;
  show?: (page: string) => void;
  /** Told as a window of the app comes in front, and as none is any more (modules/app/share.ts). */
  front?: (on: boolean) => void;
  /** Opens a file in the OS's default app (open.ts#openFile); a test gives its own, so none opens for real. */
  launch?: (path: string) => void;
  /** Opens a web page in the OS's default browser, and says whether it did (open.ts#openPage); a test gives its own here too. */
  visit?: (url: string) => Promise<boolean>;
  warm?: boolean;
  /** The version of treefy it is, @treefy/cli's: a second treefy app of another one asks it to step aside. */
  version?: string;
  /** Ends it, once it has stopped: asked to by POST /api/quit; this process's end, but in a test. */
  quit?: () => void;
}) {
  if (!dev && !built(dist)) {
    throw new Error(`no build in ${dist}: run \`pnpm build\` in apps/local/`);
  }

  // Each store's folder of copies for this version, the other versions' removed the first time; none in a store a newer treefy wrote
  const cleared = new Set<string>();
  const cacheOf = async (store: string) => {
    writable(store);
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
  const repos = new Map<string, Repo>();
  // Once it listens: a port another launch took in the meantime ends this one, which then reads nothing ahead
  let listens = () => {};
  let reading = new Promise<void>((done) => (listens = done));
  // The stores pruned in this run
  const pruned = new Set<string>();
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
    const repo = repoAt(top, name, {
      gh,
      fetch,
      cacheOf,
      tell,
      prsAt: (at) => [...repos.values()].find((r) => r.top === at)?.prs,
    });
    repos.set(name, repo);
    if (warm) {
      // One repo after another, unless it's gone by its turn; its store pruned once a run, after it: what treefy clean lists, last
      // written over 30 days ago
      reading = reading
        .then(async () => {
          if (repos.get(name) !== repo) {
            return;
          }
          await repo.ahead();
          const { root, store } = await home(io, top);
          if (!pruned.has(store)) {
            pruned.add(store);
            await pruneOld(store, root);
          }
        })
        .catch(() => {});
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

  /** The window in front, by the name it gave itself: one at most, so another's word takes its place, a crashed one's too. */
  let inFront: string | undefined;
  // What every route is handed: the repos and the run's own state, which each route file reads as it needs
  const served: Served = {
    repos,
    started,
    add,
    list,
    listed,
    listeners,
    drawn,
    cloning,
    searching,
    gh,
    pick,
    launch,
    visit,
    version,
    open,
    front: (page, on) => {
      // From one window of the app to another, the one you left may speak last
      if (on || !inFront || inFront === page) {
        inFront = on ? page : undefined;
        front?.(on);
      }
    },
    // With no page left, none is in front, a crashed one either; one whose stream only broke off is again, as it's back
    heard: (on) => front?.(on && inFront !== undefined),
    end,
  };

  async function api(req: Request, url: URL): Promise<Response> {
    const q = (key: string) => url.searchParams.get(key) ?? "";
    // Every action JSON only: another site's page can't send that without asking first, which this server never answers
    if (
      (req.method === "POST" || req.method === "PUT") &&
      !/^application\/json\s*(;|$)/i.test(req.headers.get("content-type") ?? "")
    ) {
      return fail(415, "send it as application/json");
    }
    const ask = { req, url, q };
    for (const routes of [
      reposRoutes,
      appRoutes,
      liveRoutes,
      drawRoutes,
      recordRoutes,
      timeRoutes,
      backgroundRoutes,
    ]) {
      const answer = await routes(ask, served);
      if (answer) {
        return answer;
      }
    }
    // Every other route is one repo's, by its name
    const repo = repos.get(q("project"));
    if (!repo) {
      return q("project")
        ? fail(404, `no project ${q("project")}`)
        : fail(400, "project is required");
    }
    const path = q("path");
    if (
      (url.pathname === "/api/file" ||
        url.pathname === "/api/image" ||
        url.pathname === "/api/log") &&
      !safe(path)
    ) {
      return fail(400, `not a path in the repo: ${path}`);
    }
    for (const routes of [
      reviewRoutes,
      filesRoutes,
      codeRoutes,
      notesRoutes,
      marksRoutes,
      prsRoutes,
      tasksRoutes,
      linkedRoutes,
      overviewRoutes,
    ]) {
      const answer = await routes(ask, repo, served);
      if (answer) {
        if (req.method !== "GET") {
          repo.wrote();
        }
        return answer;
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
    if (!named) {
      // A window on its way has a full share from here, until it says whether it's in front
      front?.(true);
      if (!inFront) {
        front?.(false);
      }
    }
    const [body, ext] = named
      ? [named, path.slice(path.lastIndexOf(".") + 1)]
      : [await asset(dist, "index.html"), "html"];
    return new Response(body, {
      headers: {
        "content-type": TYPES[ext] ?? "application/octet-stream",
        "content-security-policy": POLICY,
        // The build names a file by a hash of what it holds: once read, the browser keeps it, and its code compiled
        "cache-control":
          named && /-[\w-]{8}\.\w+$/.test(path)
            ? "max-age=31536000, immutable"
            : "no-cache",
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
  listens();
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
      r.close();
    }
    // None is read ahead from now on
    repos.clear();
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
