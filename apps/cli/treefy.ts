import { execFileSync, spawn } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { basename, dirname, relative, resolve } from "node:path";
import { parseArgs } from "node:util";

import {
  blocks,
  catalog,
  diff,
  docsNaming,
  idOf,
  isTree,
  label,
  nodes,
  parse,
  review,
  targetOf,
  tidy,
} from "@treefy/core";
import type { Review } from "@treefy/core";
import { io } from "@treefy/local/io";
import {
  active,
  home,
  listing,
  named,
  notes,
  resolveNote,
  saveTour,
  sessionList,
  sessions,
  tour,
  tourFor,
  tourText,
} from "@treefy/local/notes";

import { body, flagged, flows, header, quiet, unanswered } from "./body";

const [command, ...args] = process.argv.slice(2);
const git = (...args: string[]) =>
  execFileSync("git", args, { encoding: "utf-8", maxBuffer: Infinity });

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

/** The tree docs here, each with its title; given files, only the docs whose nodes name one, each with those nodes and the references that name them. */
async function docs(paths: string[]) {
  const top = git("rev-parse", "--show-toplevel").trim();
  const found = await docsNaming(
    io,
    top,
    paths.map((p) => relative(top, resolve(p)))
  );
  return found
    .flatMap((d) => [
      `${d.path}: ${d.title}`,
      ...d.nodes.map((n) => `- ${n.label} (${n.refs.join(", ")})`),
    ])
    .map((l) => `${l}\n`)
    .join("");
}

/** A review as Markdown: each flow's tree diff and changed sections, the flags, and the code changes with the nodes that explain them. */
function text(r: Review, since: string) {
  const t = r.target;
  const what =
    t.kind === "branch"
      ? `the branch ${t.name}`
      : t.kind === "worktree"
        ? `the uncommitted changes in ${t.path}`
        : `the commit ${t.rev}`;
  const out = [
    `Review of ${what}, since ${since}`,
    "",
    ...flows(r, "##"),
    ...flagged(r),
    "## Code",
    "",
  ];
  const names = new Map(
    r.docs.map((d) => [
      d.path,
      new Map(nodes(parse(d.tree)).map(([id, n]) => [id, label(n)])),
    ])
  );
  for (const f of r.files) {
    out.push(`- ${f.path} (${f.status}${f.from ? ` from ${f.from}` : ""})`);
    const units = f.hunks.length
      ? f.hunks.map((h, i) => [i, header(h)] as const)
      : ([[-1, f.binary ? "binary" : "no lines"]] as const);
    for (const [i, head] of units) {
      const links = r.links
        .filter((l) => l.file === f.path && l.hunk === i)
        .map(
          (l) =>
            `${l.doc} › ${names.get(l.doc)?.get(l.node) ?? l.node} (${l.ref})`
        );
      out.push(`  - ${head}${links.length ? ` → ${links.join("; ")}` : ""}`);
    }
  }
  return `${out.join("\n")}\n`;
}

/** Opens a URL in the browser, in the background; with no opener there, the URL printed is enough. */
function browse(url: string) {
  const [cmd, ...rest] =
    process.platform === "darwin"
      ? ["open"]
      : process.platform === "win32"
        ? ["cmd", "/c", "start", ""]
        : ["xdg-open"];
  spawn(cmd!, [...rest, url], { stdio: "ignore", detached: true })
    .on("error", () => {})
    .unref();
}

/** `treefy review`'s modes; any other word names what to review. */
const mode = (arg: string) => arg === "--json" || arg === "--body";

/** A word for notes and tours: a path to a worktree (it starts with . or /), any submodule's included, else a name. */
const entryWord = (word: string) =>
  /^[./]/.test(word) ? `worktree:${resolve(word)}` : word;

try {
  if (command === "diff" && args.length === 2) {
    process.stdout.write(compare(trees(args[0]!), trees(args[1]!)));
  } else if (command === "files" && (args.length === 2 || args.length === 3)) {
    const tree = files(args[0]!, args[1]!);
    if (args[2]) {
      into(args[2], tree);
    } else {
      process.stdout.write(tree);
    }
  } else if (command === "docs") {
    process.stdout.write(await docs(args));
  } else if (command === "review" && args.filter((a) => !mode(a)).length <= 1) {
    const root = git("rev-parse", "--show-toplevel").trim();
    const word = args.find((a) => !mode(a));
    // A path to a worktree starts with . or /; any other word is a name
    const folder = word && /^[./]/.test(word) ? resolve(word) : word;
    const r = await review(io, root, await targetOf(io, root, folder));
    if (args.includes("--json")) {
      process.stdout.write(
        `${JSON.stringify({ ...r, ...(await catalog(io, root)) }, null, 2)}\n`
      );
    } else if (args.includes("--body")) {
      process.stdout.write(body(r));
    } else {
      process.stdout.write(
        text(r, git("rev-parse", "--short", r.repos[0]!.base).trim())
      );
    }
  } else if (command === "check" && args.length === 1) {
    const root = git("rev-parse", "--show-toplevel").trim();
    const open = unanswered(
      await review(io, root, await targetOf(io, root)),
      readFileSync(args[0]!, "utf-8")
    );
    if (open.length) {
      throw new Error(
        `${args[0]} leaves these flags unanswered; answer each as "- <flag> → <answer>":\n${open.map((f) => `- ${quiet(f.text)}`).join("\n")}`
      );
    }
  } else if (command === "web") {
    const { values } = parseArgs({
      args,
      options: {
        port: { type: "string" },
        "no-open": { type: "boolean" },
        "no-ui": { type: "boolean" },
      },
    });
    const { ensureBuild, serve } = await import("@treefy/local/server");
    // The API alone, for the desktop app, which draws its own UI: no build of the web UI
    if (!values["no-ui"]) {
      await ensureBuild();
    }
    // The outermost repo around here: a submodule's or a worktree's workspace, whose store the agents' notes and tours share
    const { url } = await serve({
      root: (await home(io, ".")).root,
      port: values.port === undefined ? undefined : Number(values.port),
      ui: !values["no-ui"],
    });
    process.stdout.write(`${url}\n`);
    if (!values["no-open"]) {
      browse(url);
    }
  } else if (command === "notes") {
    const { values, positionals } = parseArgs({
      args,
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
    } else {
      // The session the app shows, unless another is named: the agent reads where the person left off
      const id = values.session ?? active(store);
      const list = sessions(store).filter((x) => values.all || x.id === id);
      const open = list.flatMap((x) =>
        notes(store, x.id).filter((n) => !n.resolved)
      );
      if (values.json) {
        process.stdout.write(`${JSON.stringify(open, null, 2)}\n`);
      } else {
        process.stdout.write(
          list.length
            ? listing(store, list)
            : "No review session yet: leave notes in treefy web.\n"
        );
      }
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
    const { root, store } = await home(io, ".");
    const word = positionals[0];
    const target = word
      ? await named(io, root, entryWord(word))
      : await targetOf(io, git("rev-parse", "--show-toplevel").trim());
    if (values.write) {
      saveTour(
        store,
        await tourFor(io, root, target, readFileSync(values.write, "utf-8"))
      );
    } else {
      const saved = tour(store, idOf(target));
      if (!saved) {
        throw new Error(
          `no tour for ${idOf(target)}: write one with treefy tour --write <tour.md>`
        );
      }
      process.stdout.write(tourText(saved));
    }
  } else {
    console.error(
      [
        "usage: treefy diff <before> <after>",
        "       treefy files <base> <url> [<body.md>]",
        "       treefy docs [<path>...]",
        "       treefy review [<branch> | <worktree> | <commit>] [--json | --body]",
        "       treefy check <body.md>",
        "       treefy web [--port N] [--no-open] [--no-ui]   (serves the outermost repo around here: a submodule's workspace)",
        "       treefy notes [--session <id> | --all] [--json]   (the review session open in treefy web)",
        "       treefy notes --sessions",
        "       treefy notes --resolve <id> [--reply <text>]",
        "       treefy tour [<branch> | <worktree> | <commit>] [--write <tour.md>]",
      ].join("\n")
    );
    process.exit(2);
  }
} catch (e) {
  console.error(`treefy: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
}
