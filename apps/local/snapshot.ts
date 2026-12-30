import { existsSync, readFileSync, realpathSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { basename, join, relative } from "node:path";
import { parseArgs } from "node:util";

import { doubtsIn, each, nodes, parse, review, submodules } from "@treefy/core";
import type { Anchor, Io, Review, Span } from "@treefy/core";

import cli from "../cli/package.json";
import { fileKey } from "./app/types";
import type { Commit, Note, Snapshot, Tour } from "./app/types";
import { basesOf, gh, graphIn, prGraph } from "./modules/prs/prs";
import { file, log, project } from "./shared/data";
import { inside, io } from "./shared/io";
import {
  doubts,
  home,
  notes,
  prereview,
  sessions,
  tour,
  tourIn,
} from "./shared/notes";
import { tasksSaid } from "./shared/tasks";

/** The paths the code references in spans name. */
const named = (list: Span[]): string[] =>
  list.flatMap((s) =>
    "spans" in s
      ? named(s.spans)
      : (s.kind === "code" || s.kind === "coderef") && s.path
        ? [s.path]
        : []
  );

/** A tree's lines as spans: each node's, and its notes'. */
const lines = (tree: string) =>
  nodes(parse(tree)).flatMap(([, n]) => [
    n.spans,
    ...n.notes.map((x) => x.spans),
  ]);

/**
 * An `Io` for which only what git tracks is there, and `holds`, whether it tracks a file: a page is made to be published, so a file git
 * ignores, one not added yet, or what a tracked link leads to that is either, is no part of it, whoever asks. What a repo inside holds
 * goes by that repo's own index, one that is no submodule's by none; a file you told git not to look at (skip-worktree,
 * assume-unchanged) may say what no diff shows, so it isn't there either.
 */
function trackedOnly(given: Io) {
  const lists = new Map<string, Promise<Set<string>>>();
  const list = async (root: string) => {
    const dirs = [root, ...(await submodules(given, root)).map(([d]) => d)];
    const found = await Promise.all(
      dirs.map(async (dir) => {
        const top = realpathSync(dir);
        const out = await given.git(["-C", dir, "ls-files", "-v", "-z"]);
        // Each led by git's letter for it: H as the index has it, M in conflict
        return out
          .split("\0")
          .filter((l) => /^[HM] /.test(l))
          .map((l) => join(top, l.slice(2)));
      })
    );
    return new Set(found.flat());
  };
  const holds = async (root: string, path: string) => {
    const real = await inside(root, path);
    if (!real) {
      return false;
    }
    if (!lists.has(root)) {
      lists.set(root, list(root));
    }
    return (await lists.get(root)!).has(real);
  };
  const only: Io = {
    ...given,
    git: async (args) =>
      // What git would name of the files it doesn't track: a listing of them alone is empty
      args.includes("--others")
        ? ""
        : given.git(
            args.flatMap((a) =>
              a === "--untracked"
                ? []
                : a.startsWith("--untracked-files=")
                  ? ["--untracked-files=no"]
                  : a === "-co"
                    ? ["-c"]
                    : [a]
            )
          ),
    read: async (root, path) =>
      (await holds(root, path)) ? given.read(root, path) : undefined,
  };
  return { only, holds };
}

/** One repo, as a page holds it: the project, a review of each entry with its tour, pre-review and doubts, the files those read, the flows and the files they name, the flows' logs, and its PRs. */
async function gather(
  given: Io,
  root: string,
  { commits = 12, withNotes = false }: Held
): Promise<Snapshot["projects"][string]> {
  const { only: io, holds } = trackedOnly(given);
  // The branches only origin has left out: a page holds no review of them, so it names none (ADR-121)
  const p = { ...(await project(io, root, commits)), remote: undefined };
  const { root: top, store } = await home(io, root);
  // Its tours' places from its own top: the CLI writes them from the home's
  const path = relative(top, root).replaceAll("\\", "/");
  const reviews: Record<string, Review> = {};
  const tours: Record<string, Tour> = {};
  const prereviews: Record<string, Tour> = {};
  const files: Record<string, string> = {};
  const logs: Record<string, Commit[]> = {};
  const keep = (key: string, text: string | undefined) => {
    if (text !== undefined) {
      files[key] = text;
    }
  };
  /**
   * Whether every place is of this repo and on what the page holds of a change, `r`: the store is the outermost repo's around it, whose
   * other repos' branches may have the same names. Of a repo inside another, one with no place may be about any of them.
   */
  const holdsAll = async (places: readonly Anchor[], r: Review) => {
    const of = new Set([
      ...r.files.flatMap((f) => [f.path, f.from]),
      ...r.docs.flatMap((d) => [d.path, d.from]),
    ]);
    const on = await Promise.all(
      places
        .flatMap((a) =>
          a.file || a.doc
            ? [a.file, a.doc].flatMap((x) => (x ? [x] : []))
            : path
              ? [undefined]
              : []
        )
        .map(async (x) => {
          if (x === undefined || (path && !x.startsWith(`${path}/`))) {
            return false;
          }
          const own = path ? x.slice(path.length + 1) : x;
          return of.has(own) || (await holds(root, own));
        })
    );
    return on.every(Boolean);
  };
  /** A tour as a page holds it: the steps it can show; once one is left out, no words on the whole of it, and with none, no tour. */
  const ofPage = async (t: Tour, r: Review): Promise<Tour | undefined> => {
    const on = await Promise.all(t.steps.map((s) => holdsAll([s.at], r)));
    const steps = t.steps.filter((_, i) => on[i]);
    if (!steps.length) {
      return undefined;
    }
    const { intro: _, ...rest } = t;
    return tourIn(
      steps.length === t.steps.length ? t : { ...rest, title: "", steps },
      path
    );
  };
  for (const { id, target } of p.entries) {
    // From where its open PR in each repo merges into, as the app reviews it; nothing waits on screen, so gh gets a minute
    const bases =
      target.kind === "branch"
        ? await basesOf(io, root, target.name, gh, 60_000)
        : {};
    const r = (reviews[id] = await review(io, root, {
      ...target,
      ...(Object.keys(bases).length && { bases }),
    }));
    for (const [put, t] of [
      [tours, tour(store, id)],
      [prereviews, prereview(store, id)],
    ] as const) {
      const its = t && (await ofPage(t, r));
      if (its) {
        put[id] = its;
      }
    }
    for (const f of r.files.filter((f) => !f.binary)) {
      keep(
        fileKey(f.path, { entry: id, side: "head" }),
        await file(io, root, f.path, { review: r, side: "head" })
      );
      keep(
        fileKey(f.from ?? f.path, { entry: id, side: "base" }),
        await file(io, root, f.from ?? f.path, { review: r, side: "base" })
      );
    }
  }
  // The flows as the working tree holds them, and the files their code references name, those git tracks
  for (const path of new Set(
    p.catalog.flows.flatMap((f) => [f.path, ...lines(f.tree).flatMap(named)])
  )) {
    if (await holds(root, path)) {
      keep(fileKey(path), await file(io, root, path));
    }
  }
  for (const f of p.catalog.flows) {
    logs[f.path] = await log(io, root, f.path);
  }
  // The doubts its reviews hold, and none other: a page carries no words of a change it doesn't hold. None of a repo inside another: a
  // doubt names its file from its own repo's top, and doesn't say which
  const all = path ? [] : doubts(store);
  const held = new Set(
    Object.values(reviews).flatMap((r) =>
      doubtsIn(r.files, all).map((x) => x.doubt.id)
    )
  );
  // The PRs where they can be read, those of each repo inside too; a page holds none rather than failing for them
  const inner = await submodules(io, root);
  const [prs, inside] = await Promise.all([
    prGraph(io, root).catch(() => undefined),
    each(inner, 6, async ([dir, prefix]) => {
      const g = await prGraph(io, dir).catch(() => undefined);
      return g?.prs.length ? [graphIn(prefix.slice(0, -1), g)] : [];
    }).then((all) => all.flat()),
  ]);
  const branches = new Set([
    ...p.entries.flatMap((e) =>
      e.target.kind === "branch" ? [e.target.name] : []
    ),
    ...[prs, ...inside].flatMap(
      (g) => g?.prs.flatMap((x) => (x.number ? [x.head] : [])) ?? []
    ),
  ]);
  const said: Note[] = [];
  for (const n of withNotes
    ? sessions(store).flatMap((x) => notes(store, x.id))
    : []) {
    const r = n.entry && reviews[n.entry];
    if (r && (await holdsAll([n.at, ...(n.refs ?? [])], r))) {
      said.push(shownNote(n, path));
    }
  }
  return {
    project: p,
    reviews,
    files,
    logs,
    tours,
    prereviews,
    doubts: all.filter((d) => held.has(d.id)),
    prs,
    ...(inside.length && { inside }),
    // Work is named by its branch alone, which another repo around this one may have too
    ...(!path && tasksOf(store, branches)),
    ...(withNotes && { notes: said }),
  };
}

/** What the agents say of the branches a page holds, and no other's; nor which session of whose said it. */
function tasksOf(store: string, held: ReadonlySet<string>) {
  const { lines, links, order, titles } = tasksSaid(store);
  const some = <T>(all: Readonly<Record<string, T>> = {}) =>
    Object.fromEntries(Object.entries(all).filter(([b]) => held.has(b)));
  const its = lines.flatMap(({ session: _, ...l }) =>
    held.has(l.entry.slice("branch:".length))
      ? [{ ...l, after: l.after.filter((b) => held.has(b)) }]
      : []
  );
  return its.length
    ? {
        tasks: {
          lines: its,
          links: Object.fromEntries(
            Object.entries(some(links)).filter(([, task]) => held.has(task))
          ),
          ...(order && { order: order.filter((b) => held.has(b)) }),
          ...(titles && { titles: some(titles) }),
        },
      }
    : {};
}

/** A note as a page shows it: its places from the repo's own top, no image, as those are files of this machine's, nor where in the app it was written. */
function shownNote(
  { images: _, from: __, edited: ___, ...n }: Note,
  path: string
): Note {
  const [at, ...refs] = tourIn(
    {
      entry: "",
      title: "",
      steps: [n.at, ...(n.refs ?? [])].map(({ from: _, ...a }) => ({
        title: "",
        text: "",
        at: a,
      })),
      written: "",
    },
    path
  ).steps.map((s) => s.at);
  return { ...n, at: at ?? {}, ...(refs.length && { refs }) };
}

/** What a page holds beside a repo's changes: how many of its newest commits, and its review sessions' notes, which are left out unless asked for. */
interface Held {
  commits?: number;
  withNotes?: boolean;
}

/**
 * The data as JSON a script can hold: no absolute path of this machine (a repo's root is ~/<its name>, this machine's home and temp
 * folders ~, as is any other as Linux and macOS name them), and no < or U+FFFD, written as escapes, so nothing in it can close the
 * script and a bad decode can't pass for it.
 */
function json(data: Snapshot, roots: string[]) {
  let out = JSON.stringify(data);
  const inJson = (s: string) => JSON.stringify(s).slice(1, -1);
  for (const root of [...roots].sort((a, b) => b.length - a.length)) {
    out = out.replaceAll(inJson(root), () => inJson(`~/${basename(root)}`));
  }
  const real = (p: string) => {
    try {
      return realpathSync(p);
    } catch {
      return p;
    }
  };
  const mine = [homedir(), tmpdir(), real(tmpdir())]
    .map((p) => p.replace(/[\\/]+$/, ""))
    .filter((p) => p.length > 1)
    .sort((a, b) => b.length - a.length);
  for (const p of mine) {
    for (const sep of ["/", "\\"]) {
      out = out.replaceAll(inJson(`${p}${sep}`), () => "~/");
    }
  }
  // Any other, as Linux and macOS name them, a line's first word too, after JSON's \n
  return out
    .replaceAll(
      /(?:(?<![\w.~/-])|(?<=\\[nrt]))\/(?:home\/[^/"\\\s]+|Users\/[^/"\\\s]+|tmp|private\/tmp|(?:private\/)?var\/folders\/[^/"\\\s]+\/[^/"\\\s]+(?:\/[TC])?)\//g,
      "~/"
    )
    .replaceAll("<", "\\u003c")
    .replaceAll("�", "\\ufffd");
}

/**
 * The build's page with its own scripts and stylesheets inlined, and the data in a script before the app's. The page is the one Vite
 * writes (vite.config.ts), so its tags are read as Vite writes them: a script with a src and nothing in it, a stylesheet's link.
 */
function page(dist: string, data: string) {
  const local = (url: string) => !/^([a-z][a-z\d+.-]*:|\/\/)/i.test(url);
  const read = (url: string) => readFileSync(join(dist, url), "utf-8");
  const html = readFileSync(join(dist, "index.html"), "utf-8");
  // Stylesheets first, so no text a script holds is read as a tag
  const styled = html.replaceAll(/<link\b[^>]*>/gi, (tag) => {
    const href = /\shref="([^"]*)"/.exec(tag)?.[1];
    return /\srel="stylesheet"/.test(tag) && href && local(href)
      ? `<style>${read(href).replaceAll(/<\/style/gi, "<\\/style")}</style>`
      : tag;
  });
  const first = styled.search(/<script\b/i);
  return (
    first < 0
      ? styled
      : `${styled.slice(0, first)}<script>window.TREEFY_SNAPSHOT = ${data}</script>${styled.slice(first)}`
  ).replaceAll(
    /<script\b([^>]*?)\s+src="([^"]*)"([^>]*)><\/script>/gi,
    (tag, before: string, src: string, after: string) =>
      local(src)
        ? // A NUL as an escape: a page's parser reads one as another character, so the code is another and its policy's hash (/try) refuses it
          `<script${before}${after}>${read(src)
            .replaceAll(/<(\/script|!--)/gi, "\\x3C$1")
            .replaceAll("\0", String.raw`\x00`)}</script>`
        : tag
  );
}

/** A snapshot of each repo, with what `held` says beside its changes, as JSON a script can hold: what a page holds, and the app's tour sample. */
export async function snapshotData(
  io: Io,
  roots: string[],
  held: Held = {},
  version?: string
) {
  const data: Snapshot = { ...(version && { version }), projects: {} };
  for (const root of roots) {
    const name = basename(root);
    if (data.projects[name]) {
      throw new Error(`two repos are named ${name}`);
    }
    data.projects[name] = await gather(io, root, held);
  }
  return json(data, roots);
}

/** One page that holds the built app, its page that keeps all in one script, and a snapshot of each repo, with what's asked for beside its changes: it opens with no server. */
export async function snapshot(
  io: Io,
  roots: string[],
  {
    dist = join(import.meta.dirname, "dist", "page"),
    ...held
  }: Held & { dist?: string } = {}
) {
  if (!existsSync(join(dist, "index.html"))) {
    throw new Error(`no build in ${dist}: run \`pnpm build\` in apps/local/`);
  }
  // The version of treefy that made it, which the page's Settings show
  return page(dist, await snapshotData(io, roots, held, cli.version));
}

// bun apps/local/snapshot.ts --out <file.html> [--commits N] [--notes] <repo>...
if (import.meta.main) {
  try {
    const { values, positionals } = parseArgs({
      args: process.argv.slice(2),
      allowPositionals: true,
      options: {
        out: { type: "string" },
        commits: { type: "string" },
        notes: { type: "boolean" },
      },
    });
    if (!values.out || !positionals.length) {
      throw new Error(
        "usage: bun apps/local/snapshot.ts --out <file.html> [--commits N] [--notes] <repo>..."
      );
    }
    const roots = await Promise.all(
      positionals.map(async (dir) =>
        (await io.git(["-C", dir, "rev-parse", "--show-toplevel"])).trim()
      )
    );
    writeFileSync(
      values.out,
      await snapshot(io, roots, {
        commits:
          values.commits === undefined ? undefined : Number(values.commits),
        withNotes: values.notes,
      })
    );
    console.log(values.out);
  } catch (e) {
    console.error(`treefy: ${e instanceof Error ? e.message : e}`);
    process.exit(1);
  }
}
