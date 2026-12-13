import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, statSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import {
  basename,
  dirname,
  isAbsolute,
  join,
  relative,
  resolve,
  sep,
} from "node:path";
import { createInterface } from "node:readline";
import { parseArgs } from "node:util";

import {
  blocks,
  catalog,
  diff,
  doubtsIn,
  idOf,
  isTree,
  parse,
  review,
  targetOf,
  tidy,
  titleOf,
  treeDoc,
  treesIn,
} from "@treefy/core";
import { io } from "@treefy/local/shared/io";
import {
  active,
  doubts,
  home,
  notes,
  resolveNote,
  sessionList,
  sessions,
} from "@treefy/local/shared/notes";

import { freed, ours, stopApp } from "./aside";
import { body, quiet, unanswered } from "./body";
import pkg from "./package.json";
import { TOOLS } from "./tools";
import type { ToolInput } from "./tools";
import {
  docs,
  linkedAt,
  linkOf,
  notesText,
  readyOf,
  reviewText,
  targetIn,
  tool,
  topOf,
  tourOf,
  doubtOf,
  dropOf,
} from "./verbs";

const [command, ...args] = process.argv.slice(2);
const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf-8", maxBuffer: Infinity });

/** A --port value: 8733 when none, else a whole number up to 65535 (0 picks a free one). */
const portOf = (value?: string) => {
  const port = value === undefined ? 8733 : Number(value);
  if (!(Number.isInteger(port) && port >= 0 && port <= 65_535)) {
    throw new Error(`--port ${value}: a port is a number from 0 to 65535`);
  }
  return port;
};

/** The trees a file holds, tidied: each fenced block that holds one, as CommonMark cuts them, or the whole file when it has no fence. */
const trees = (path: string) => {
  const text = existsSync(path)
    ? readFileSync(path, "utf-8")
    : git("show", path); // a path, or <rev>:<path>
  const fenced = blocks(text).flatMap((block) =>
    block.code === undefined ? [] : [block.code]
  );
  return (fenced.length ? fenced : [text])
    .filter(isTree)
    .map((block) => tidy(parse(block)));
};

/**
 * A diff block for each tree that changed, in the order of the version after: trees both versions hold
 * are left out, the rest pair up by their root line, then in order; what is left was added or removed.
 */
function compare(before: string[], after: string[]) {
  const left = before.filter((tree) => !after.includes(tree));
  const right = after.filter((tree) => !before.includes(tree));
  const root = (tree: string) =>
    tree.split("\n").find((line) => !line.startsWith("Legend:"));
  const pairs = right.map((tree): [string | undefined, string] => {
    const i = left.findIndex((old) => root(old) === root(tree));
    return [i === -1 ? undefined : left.splice(i, 1)[0], tree];
  });
  for (const pair of pairs) {
    pair[0] ??= left.shift();
  }
  return [...pairs, ...left.map((old) => [old, ""])]
    .map(([a, b]) => diff(parse(a ?? ""), parse(b ?? "")))
    .join("\n");
}

/**
 * The files changed since the branch left <base>, as a tree in a <pre> block: the lines each adds and removes,
 * its name linking to its first hunk on the diff page at <url> (GitHub anchors a file at diff-<sha256 of its path>).
 */
function files(base: string, url: string) {
  const changes = (...opts: string[]) =>
    git(
      "-c",
      "core.quotePath=false",
      "diff-tree",
      "-r",
      "--merge-base",
      ...opts,
      base,
      "HEAD"
    );
  const first = new Map<string, string>(); // where each file's first hunk starts: R<new line>, or L<old line> if it only removes
  let path = "";
  for (const line of changes("-p", "-U0").split("\n")) {
    const file = /^(?:---|\+\+\+) ("?)[ab]\/(.*?)\1\t?$/.exec(line); // Git quotes a path that holds " or \\
    const hunk = /^@@ -(\d+)(?:,\d+)? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (file) {
      path = file[1] ? JSON.parse(`"${file[2]}"`) : file[2]!;
    } else if (hunk && !first.has(path)) {
      first.set(path, hunk[3] === "0" ? `L${hunk[1]}` : `R${hunk[2]}`);
    }
  }
  const list = changes("--numstat", "-z")
    .split("\0")
    .filter(Boolean)
    .map((entry) => {
      const [, add, del, path] = /^(\S+)\t(\S+)\t(.*)$/s.exec(
        entry
      ) as unknown as [string, string, string, string]; // binary files count as - -
      return { add, del, path };
    });
  const sum = (key: "add" | "del") =>
    list.reduce((n, f) => n + (Number(f[key]) || 0), 0);
  // Each directory, then its files; Tidy draws the rails and lines up the dots
  const rows: { text: string; path?: string }[] = [
    { text: `Changed files ... +${sum("add")} −${sum("del")}` },
  ];
  for (const [dir, group] of Map.groupBy(list, (f) => dirname(f.path))) {
    if (dir !== ".") {
      rows.push({ text: `├── ${dir}` });
    }
    for (const { add, del, path } of group) {
      rows.push({
        text: `${dir === "." ? "" : "    "}├── ${basename(path)} ... ${add === "-" ? "binary" : `+${add} −${del}`}`,
        path,
      });
    }
  }
  const html = (s: string) =>
    s
      .replaceAll("&", "&amp;")
      .replaceAll("<", "&lt;")
      .replaceAll(">", "&gt;")
      .replaceAll('"', "&quot;");
  const lines = tidy(parse(rows.map((r) => r.text).join("\n")))
    .trimEnd()
    .split("\n")
    .map((line, i) => {
      const path = rows[i]!.path;
      if (!path) {
        return html(line);
      }
      const name = html(basename(path));
      const anchor = `diff-${createHash("sha256").update(path).digest("hex")}${first.get(path) ?? ""}`;
      return html(line).replace(
        `── ${name}`,
        () => `── <a href="${html(url)}#${anchor}">${name}</a>`
      );
    });
  return `<pre>\n${lines.join("\n")}\n</pre>\n`;
}

/** Puts the tree under a PR body's `## Changed files` heading, so the lines that close the body stay last. */
function into(body: string, tree: string) {
  const text = readFileSync(body, "utf-8");
  const out = text.replace(
    /^## Changed files$/m,
    (heading) => `${heading}\n\n${tree.trimEnd()}`
  );
  if (out === text) {
    throw new Error(`${body} has no "## Changed files" heading`);
  }
  writeFileSync(body, out);
}

/** The unanswered flags treefy check lists, at most. */
const SHOWN = 40;

/** treefy's folder in your config: the keys of the runs going, and repos.json, the repos connected before (apps/local/server.ts#serve). */
const configOf = () =>
  join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "treefy");

/** Asks the treefy app on a port, by the key its run keeps in the file only you can read: a GET, or a POST of JSON with a body. */
const askApp = (port: number, path: string, body?: object) =>
  fetch(`http://127.0.0.1:${port}/api/${path}`, {
    headers: {
      authorization: `Bearer ${readFileSync(join(configOf(), "keys", String(port)), "utf-8")}`,
      ...(body && { "content-type": "application/json" }),
    },
    ...(body && { body: JSON.stringify(body), method: "POST" }),
  });

/**
 * The app on a port, as treefy app shows it: the one already serving it takes the repo (none outside one) and, when `show`, shows
 * it at the route; else this process serves it. Its address with the run's key, and the port it is on.
 */
async function appAt(
  port: number,
  root: string | undefined,
  show: boolean,
  route?: string
) {
  // A treefy app already on that port takes this repo and shows it: one server, however often it's started
  const running = port ? await handOver(port, root, show, route) : undefined;
  if (running) {
    return { url: running, port };
  }
  const { ensureBuild, serve } = await import("@treefy/local/server");
  await ensureBuild();
  // Outside a repo, the repos connected before, which the server adds; with none, the app asks for one. The app opens through a
  // page only you can read, as a browser's command line is there for others on this machine to read: in a Chromium-family
  // browser's window of its own, else a tab (apps/local/modules/app/open.ts)
  const run = await serve({ port, root });
  // Ended by a signal, it takes its key files with it, else the next launch would hand its repo to whoever listens there then
  for (const sig of ["SIGINT", "SIGTERM", "SIGHUP"] as const) {
    process.once(sig, () => (run.stop(true), process.exit()));
  }
  if (show) {
    // The repo it started in is served first, under its folder's name
    run.open(route && root ? basename(root) : undefined, route);
  }
  return { url: `${run.url}?key=${run.key}`, port: run.port };
}

/**
 * The file a word names, as a path from here, from this repo's top or from its home's: that home (a submodule's or a worktree's
 * workspace) and the app's route to the file. None outside a repo, or when there is no such file.
 */
async function fileOf(word: string) {
  // A file that is there as given belongs to the repo it sits in, wherever we are; a name is looked for from this repo's top or home
  const given = resolve(word);
  const root = await home(
    io,
    statSync(given, { throwIfNoEntry: false })?.isFile() ? dirname(given) : "."
  ).then(
    (h) => h.root,
    () => undefined
  );
  if (!root) {
    return undefined;
  }
  const at = [
    () => given,
    () => resolve(topOf("."), word),
    () => resolve(root, word),
  ]
    .map((p) => {
      try {
        return p();
      } catch {
        return "";
      }
    })
    .find((p) => p && statSync(p, { throwIfNoEntry: false })?.isFile());
  const path = at && relative(root, at).split(sep).join("/");
  if (!path || path.startsWith("../") || isAbsolute(path)) {
    return undefined;
  }
  // A tree doc on its page in Docs, any other file in Files
  const doc =
    /\.md$/i.test(path) && treeDoc(readFileSync(at, "utf-8")) !== undefined;
  return {
    root,
    route: `${doc ? "docs?doc=" : "files?file="}${encodeURIComponent(path)}`,
  };
}

/**
 * The change a tree's name points at: `review`, the one treefy review reads here, or `review <branch | worktree | commit>`, as it
 * reads that word. Its home and the app's route to its review; none for any other name, or a word that names no change.
 */
async function changeOf(name: string) {
  const word = /^review(?:\s+(\S+))?$/.exec(name);
  const root =
    word &&
    (await home(io, ".").then(
      (h) => h.root,
      () => undefined
    ));
  const target =
    root && (await targetIn(topOf("."), word[1]).catch(() => undefined));
  return target
    ? {
        root,
        route: `review?entry=${encodeURIComponent(idOf(target))}`,
      }
    : undefined;
}

/**
 * Hands a repo to the treefy app already serving a port, by the key that run keeps for it, or with none only asks it to show its app:
 * that run's address with its key once it answered (and showed the app, when asked); none when nothing answers there with that key,
 * as after a run that's gone.
 */
async function handOver(
  port: number,
  root: string | undefined,
  show: boolean,
  route?: string
) {
  const url = `http://127.0.0.1:${port}/`;
  // Its key is only as good as who holds the port: another account's listener after a run that was killed gets nothing sent
  if (!ours(port)) {
    return undefined;
  }
  try {
    const key = readFileSync(join(configOf(), "keys", String(port)), "utf-8");
    const ask = (path: string, body?: object) => askApp(port, path, body);
    // Another version steps aside for this one, so a launch after an update shows the version installed: asked to, from 0.7.0 on;
    // one from before, which can't be asked, stopped, when it's yours and a treefy app (aside.ts)
    // Nothing answering throws, and this starts its own; one from before 0.7.0 answers with no version
    const said = await ask("version");
    // One from before has no such route (0.6.0 answers 400, as a route naming no project); a key it refuses (401, a stale key
    // file beside another config's server) says nothing of its version, and it's left alone
    const theirs = said.ok
      ? ((await said.json()) as { version: string }).version
      : undefined;
    const older = said.status === 400 || said.status === 404;
    if ((said.ok || older) && theirs !== pkg.version) {
      if (
        theirs
          ? (await ask("quit", {})).ok && (await freed(port))
          : await stopApp(port)
      ) {
        return undefined;
      }
      console.error(
        `treefy: treefy app ${theirs ?? "of an older version"} serves port ${port} and couldn't be stopped: it opens instead of ${pkg.version}. Stop it, then start treefy app again.`
      );
    }
    const took = await ask(
      "projects",
      root === undefined ? undefined : { path: root }
    );
    if (!took.ok) {
      return undefined;
    }
    if (show) {
      await ask(
        "open",
        root === undefined
          ? {}
          : { project: ((await took.json()) as { name: string }).name, route }
      );
    }
    return `${url}?key=${key}`;
  } catch {
    return undefined;
  }
}

/** `treefy review`'s modes; any other word names what to review. */
const mode = (arg: string) => arg === "--json" || arg === "--body";

/** treefy mcp: an MCP server over stdio, one JSON-RPC message a line, answered in order. */
async function mcp() {
  const send = (m: object) =>
    process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", ...m })}\n`);
  for await (const line of createInterface({ input: process.stdin })) {
    let m: {
      id?: number | string | null;
      method?: string;
      params?: {
        protocolVersion?: string;
        name?: string;
        arguments?: Partial<ToolInput>;
      };
    };
    try {
      m = JSON.parse(line);
    } catch {
      send({ id: null, error: { code: -32_700, message: "not JSON" } });
      continue;
    }
    // A notification wants no answer
    if (m.id === undefined) {
      continue;
    }
    const { id, method, params } = m;
    if (method === "initialize") {
      send({
        id,
        result: {
          protocolVersion: params?.protocolVersion ?? "2025-06-18",
          capabilities: { tools: {} },
          serverInfo: { name: "treefy", version: pkg.version },
        },
      });
    } else if (method === "ping") {
      send({ id, result: {} });
    } else if (method === "tools/list") {
      send({ id, result: { tools: TOOLS } });
    } else if (method === "tools/call") {
      // A tool's failure is its answer, for the model to read; the protocol's errors are for the protocol
      const answer = await tool(
        params?.name ?? "",
        params?.arguments ?? {}
      ).then(
        (text) => ({ content: [{ type: "text", text }] }),
        (e: unknown) => ({
          content: [
            { type: "text", text: e instanceof Error ? e.message : String(e) },
          ],
          isError: true,
        })
      );
      send({ id, result: answer });
    } else {
      send({ id, error: { code: -32_601, message: `no method ${method}` } });
    }
  }
}

try {
  if (command === "--version" && !args.length) {
    process.stdout.write(`${pkg.version}\n`);
  } else if (command === "diff" && args.length === 2) {
    process.stdout.write(compare(trees(args[0]!), trees(args[1]!)));
  } else if (command === "files" && (args.length === 2 || args.length === 3)) {
    const tree = files(args[0]!, args[1]!);
    if (args[2]) {
      into(args[2], tree);
    } else {
      process.stdout.write(tree);
    }
  } else if (command === "docs") {
    const top = topOf(".");
    process.stdout.write(
      await docs(
        top,
        args.map((p) => relative(top, resolve(p)).replaceAll("\\", "/"))
      )
    );
  } else if (command === "review" && args.filter((a) => !mode(a)).length <= 1) {
    const word = args.find((a) => !mode(a));
    const root = topOf(".");
    const of = async () =>
      review(io, root, await targetIn(root, word), await linkedAt(root));
    if (args.includes("--json")) {
      process.stdout.write(
        `${JSON.stringify({ ...(await of()), ...(await catalog(io, root)) }, null, 2)}\n`
      );
    } else if (args.includes("--body")) {
      const r = await of();
      const { store } = await home(io, root);
      process.stdout.write(body(r, doubtsIn(r.files, doubts(store))));
    } else {
      process.stdout.write(await reviewText(".", word));
    }
  } else if (command === "ready" && args.length <= 1) {
    const { entry, left } = await readyOf(".", args[0]);
    process.stdout.write(
      left.length
        ? `${[`Left in ${entry}:`, ...left].join("\n")}\n`
        : `Nothing left in ${entry}: no open flag, its tour and pre-review current, no open note.\n`
    );
    if (left.length) {
      process.exitCode = 1;
    }
  } else if (command === "check" && (args.length === 1 || args.length === 2)) {
    // A word names what the body is for, as review takes one: a stacked PR's commits since its own base, commit:<base>..<head>
    const root = topOf(".");
    const open = unanswered(
      await review(
        io,
        root,
        await targetIn(root, args[1]),
        await linkedAt(root)
      ),
      readFileSync(args[0]!, "utf-8")
    );
    // Forty at most: past that, it's mostly files no node explains in a folder git should ignore, and the agent's stop says so
    if (open.length) {
      const more = open.length - SHOWN;
      throw new Error(
        `${args[0]} leaves these flags unanswered; answer each as "- <flag> → <answer>":\n${open
          .slice(0, SHOWN)
          .map((f) => `- ${quiet(f.text)}`)
          .join("\n")}${
          more > 0
            ? `\n- …and ${more} more; many files no node explains often means a folder .gitignore should leave out`
            : ""
        }`
      );
    }
  } else if (command === "app") {
    const { values } = parseArgs({
      args,
      options: {
        port: { type: "string" },
        "no-open": { type: "boolean" },
        review: { type: "boolean" },
      },
    });
    // The outermost repo around here: a submodule's or a worktree's workspace, whose store the agents' notes and tours share; none
    // outside a repo, as from a menu
    const here = await home(io, ".").then(
      (h) => h.root,
      () => undefined
    );
    const port = portOf(values.port);
    // --review: the app opens at the change treefy review reads here, a branch's own commits, else the uncommitted changes
    const route =
      values.review && here
        ? `review?entry=${encodeURIComponent(idOf(await targetOf(io, topOf("."))))}`
        : undefined;
    process.stdout.write(
      `${(await appAt(port, here, !values["no-open"], route)).url}\n`
    );
  } else if (command === "draw") {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: { port: { type: "string" } },
    });
    if (positionals.length > 1) {
      throw new Error(`too many words: ${positionals.slice(1).join(" ")}`);
    }
    // A file, else what comes in: a reply's Markdown, or a tree on its own
    const text = readFileSync(positionals[0] ?? 0, "utf-8");
    const trees = treesIn(text);
    // A path opens that file in the app: the one given, else the one a lone tree's fence names, or the change it names as review;
    // a file in no repo here, or a name that points at nothing, draws the trees
    const name = trees.length === 1 ? titleOf(trees[0]!) : undefined;
    const at =
      positionals[0] === undefined
        ? name === undefined
          ? undefined
          : ((await changeOf(name)) ?? (await fileOf(name)))
        : await fileOf(positionals[0]);
    if (!(at || trees.length)) {
      throw new Error(
        "no tree in it: a tree's lines start with ├── or └──, fenced or not"
      );
    }
    const port = portOf(values.port);
    if (at) {
      const { url } = await appAt(port, at.root, true, at.route);
      process.stdout.write(`${url}#${at.route}\n`);
    } else {
      // A plain tree: given to the app, served with no repo when none runs, and shown on a page of its own
      const app = await appAt(port, undefined, false);
      const drawn = await askApp(app.port, "draw", { text });
      if (!drawn.ok) {
        throw new Error(((await drawn.json()) as { error: string }).error);
      }
      const { id } = (await drawn.json()) as { id: string };
      await askApp(app.port, "open", { route: `draw?id=${id}` });
      process.stdout.write(`${app.url}#draw?id=${id}\n`);
    }
  } else if (command === "notes") {
    const { values, positionals } = parseArgs({
      // A reply may start with a dash: parseArgs takes only --reply=<value> as one
      args: args.flatMap((x, i) =>
        args[i - 1] === "--reply"
          ? []
          : x === "--reply" && i + 1 < args.length
            ? [`--reply=${args[i + 1]}`]
            : [x]
      ),
      allowPositionals: true,
      options: {
        all: { type: "boolean" },
        json: { type: "boolean" },
        session: { type: "string" },
        sessions: { type: "boolean" },
        resolve: { type: "string" },
        reply: { type: "string" },
      },
    });
    if (positionals.length) {
      throw new Error(`too many words: ${positionals.join(" ")}`);
    }
    const { store } = await home(io, ".");
    if (values.resolve) {
      resolveNote(store, values.resolve, values.reply);
    } else if (values.sessions) {
      process.stdout.write(sessionList(store));
    } else if (values.json) {
      // The session the app shows, unless another is named: the agent reads where the person left off
      const id = values.session ?? active(store);
      const open = sessions(store)
        .filter((x) => values.all || x.id === id)
        .flatMap((x) => notes(store, x.id).filter((n) => !n.resolved));
      process.stdout.write(`${JSON.stringify(open, null, 2)}\n`);
    } else {
      process.stdout.write(await notesText(".", values));
    }
  } else if (command === "tour") {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: { write: { type: "string" } },
    });
    if (positionals.length > 1) {
      throw new Error(`too many words: ${positionals.slice(1).join(" ")}`);
    }
    // A tour written prints nothing, as a command that worked; treefy mcp says it was saved
    const out = await tourOf(
      ".",
      positionals[0],
      values.write === undefined
        ? undefined
        : readFileSync(values.write, "utf-8")
    );
    if (values.write === undefined) {
      process.stdout.write(out);
    }
  } else if (command === "prereview") {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: { write: { type: "string" } },
    });
    if (positionals.length > 1) {
      throw new Error(`too many words: ${positionals.slice(1).join(" ")}`);
    }
    const out = await tourOf(
      ".",
      positionals[0],
      values.write === undefined
        ? undefined
        : readFileSync(values.write, "utf-8"),
      true
    );
    if (values.write === undefined) {
      process.stdout.write(out);
    }
  } else if (command === "doubt") {
    // Only a leading --drop is an option: the words after the place are why, quoted or not, whatever they look like
    const drop =
      args[0] === "--drop" ? args[1] : /^--drop=(.*)$/.exec(args[0] ?? "")?.[1];
    const [place, ...why] = drop === undefined ? args : [];
    process.stdout.write(
      drop
        ? await dropOf(".", drop)
        : await doubtOf(".", place, place && why.join(" "))
    );
  } else if (command === "link") {
    const { values, positionals } = parseArgs({
      args,
      allowPositionals: true,
      options: { remove: { type: "string" } },
    });
    // No words lists them; a name and a path link one; --remove alone unlinks one
    const n = positionals.length;
    if (values.remove === undefined ? n !== 0 && n !== 2 : n !== 0) {
      usage();
    }
    process.stdout.write(
      await linkOf(".", positionals[0], positionals[1], values.remove)
    );
  } else if (command === "mcp" && !args.length) {
    await mcp();
  } else {
    usage();
  }
} catch (e) {
  console.error(`treefy: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
}

/** How to call each command, said when a call fits none of them. */
function usage(): never {
  console.error(
    [
      "usage: treefy --version",
      "       treefy diff <before> <after>",
      "       treefy files <base> <url> [<body.md>]",
      "       treefy docs [<path>...]",
      "       treefy review [<branch> | <worktree> | <commit>] [--json | --body]",
      "       treefy check <body.md> [<branch> | <worktree> | <commit>]   (a stacked PR: commit:<its base>..<its head>)",
      "       treefy ready [<branch> | <worktree> | <commit>]   (what's left before the change is ready to merge: open flags, its PR body's flows, its tour and pre-review, their ✗ calls, its open notes)",
      "       treefy app [--port N] [--no-open] [--review]   (the app, on the outermost repo around here: a submodule's workspace)",
      "       treefy draw [<file>] [--port N]   (a tree on a page of its own in treefy app; a file of a repo, or the file or review a lone tree's fence names, opened in the app)",
      "       treefy notes [--session <id> | --all] [--json]   (the review session open in treefy app)",
      "       treefy notes --sessions",
      "       treefy notes --resolve <id> [--reply <text>]",
      "       treefy tour [<branch> | <worktree> | <commit>] [--write <tour.md>]",
      "       treefy prereview [<branch> | <worktree> | <commit>] [--write <prereview.md>]   (a fresh agent's ✓ ? ✗ on each place)",
      "       treefy doubt [<file>:<first>[-<last>] <why> | --drop <id>]   (where you were unsure; with no words, the change's)",
      "       treefy link [<name> <path> | --remove <name>]   (the repos this project's tree docs link into, each by the first folder of the links into it; kept out of the repo)",
      "       treefy mcp   (an MCP server over stdio: notes, resolve, tour, review, docs, doubt, prereview and link, each on the repo it names)",
    ].join("\n")
  );
  process.exit(2);
}
