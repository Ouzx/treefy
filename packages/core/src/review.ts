import { docDiff, label, treeDoc } from "./doc";
import type { DocDiff, TreeDoc } from "./doc";
import { blocks } from "./fences";
import { patch } from "./git";
import type { FileChange, Hunk, Io, Status } from "./git";
import { attached, reach, repoOf, resolveLink, rootDoc, rootOf } from "./links";
import { parse } from "./parse";
import type { Diff, Node } from "./parse";
import { spans, textOf } from "./spans";
import type { Span } from "./spans";
import { symbolLines } from "./symbols";
import { mustRead, nodes } from "./view";

/**
 * What to review: a branch's commits since it left its base (in the repo and each submodule that has it), a worktree's uncommitted
 * changes, or one commit; with `from`, the commits after `from` up to `rev`, as one change. A branch's `bases` name, per repo
 * ('' for the top, else the submodule's path as the review names it), the branch its PR merges into.
 */
export type Target =
  | { kind: "branch"; name: string; bases?: Record<string, string> }
  | { kind: "worktree"; path: string }
  | { kind: "commit"; rev: string; from?: string };

/** A repo a review compared: its folder relative to the one reviewed ('' for it), its base commit, and its head ('' for the working tree). */
export interface Repo {
  path: string;
  base: string;
  head: string;
}

/** A node that opens another tree doc in place: its id, the doc's path, and after `#` the label of the one node it opens. */
export interface Attach {
  node: string;
  doc: string;
  at?: string;
}

/** A tree doc the change touched, or one whose nodes explain a hunk of it: its path, how it changed, its title, its tree and section diffs, and what its nodes attach. */
export interface DocChange extends DocDiff {
  path: string;
  from?: string;
  status: Status | "unchanged";
  title: string;
  attach: Attach[];
}

/**
 * A hunk (its index in its file's hunks; -1 for a file with none) and a node that explains it (its id in the doc's diff tree), by the
 * reference that ties them. A link by symbol says where the symbol is: its first and last line, in the file after the change ('+')
 * or before it ('-'), so a view can go to that part of a long hunk.
 */
export interface Link {
  file: string;
  hunk: number;
  doc: string;
  node: string;
  ref: string;
  by: "symbol" | "path";
  lines?: { side: Diff; first: number; last: number };
}

/** What a machine can tell before anyone reads; `text` says it in a line. */
export type Flag =
  | { kind: "unexplained"; file: string; hunks: number[]; text: string }
  | { kind: "unbacked"; doc: string; node: string; text: string }
  | { kind: "stale"; doc: string; node: string; ref: string; text: string }
  | { kind: "orphan"; doc: string; heading: string; text: string }
  | { kind: "unreachable"; doc: string; text: string }
  | {
      kind: "overlap";
      doc: string;
      worktree: string;
      branch?: string;
      text: string;
    };

/** One review: the tree docs a change touches, its code changes, the links between them, and the flags. */
export interface Review {
  target: Target;
  repos: Repo[];
  docs: DocChange[];
  files: FileChange[];
  links: Link[];
  flags: Flag[];
}

/** Something to review here: a branch (across the repo and its submodules) or a worktree with uncommitted changes, and the tree docs it changes. */
export interface Variant {
  id: string;
  target: Target;
  label: string;
  repos: string[];
  docs: string[];
}

/** A tree doc: its tree as the working tree holds it (or the variant that adds it), what its nodes attach, and the variants that change it. */
export interface Flow {
  path: string;
  title: string;
  tree: string;
  attach: Attach[];
  variants: string[];
  /** Its root, its own repo's root doc or the nearest one's around it, can't reach it. */
  loose?: true;
}

/** What there is to review here: the tree shown first, each repo's root doc, the variants, and every flow. */
export interface Catalog {
  root?: string;
  roots?: string[];
  variants: Variant[];
  flows: Flow[];
}

/** Git's empty tree: the base of a first commit. */
const EMPTY = "4b825dc642cb6eb9a060e54bf8d69288fbee4904";
/** The hunks GitHub shows on a PR's files: git's defaults, whatever the user's config says, and hunks a line apart joined into one. */
const OPTIONS = [
  "--no-color",
  "--no-ext-diff",
  "--no-textconv",
  "--submodule=short",
  "--diff-algorithm=myers",
  "--indent-heuristic",
  "--unified=3",
  "--inter-hunk-context=1",
  "--full-index",
  "-M",
  "--src-prefix=a/",
  "--dst-prefix=b/",
];
const DIFF = ["-c", "core.quotePath=false", "diff", ...OPTIONS];
/**
 * A worktree against a commit: diff-index, as git diff would refresh the worktree's index, under its lock, while an agent may be
 * committing there. The app's server diffs one file of a worktree with it too, so its hunks are the review's.
 */
export const LIVE = [
  "--no-optional-locks",
  "-c",
  "core.quotePath=false",
  "diff-index",
  "-p",
  ...OPTIONS,
];
const z = (out: string) => out.split("\0").filter(Boolean);

/** A target as one word: `branch:<name>`, `worktree:<path>`, `commit:<rev>`, or `commit:<from>..<rev>` for a range. */
export const idOf = (t: Target) =>
  t.kind === "branch"
    ? `branch:${t.name}`
    : t.kind === "worktree"
      ? `worktree:${t.path}`
      : `commit:${t.from ? `${t.from}..` : ""}${t.rev}`;

/** The repo's initialized submodules, nested ones included: each folder, and its path with a slash. */
async function submodules(io: Io, root: string): Promise<[string, string][]> {
  const out = await io.git(["-C", root, "submodule", "status", "--recursive"]);
  return out.split("\n").flatMap((l): [string, string][] => {
    const m = /^[ +U][0-9a-f]+ (.+?)(?: \(.*\))?$/.exec(l);
    return m ? [[`${root}/${m[1]}`, `${m[1]}/`]] : [];
  });
}

/** The integration branch's refs: origin's default branch and its local copy; main or master when origin names none, or one that is gone. */
export async function integration(io: Io, dir: string): Promise<string[]> {
  const run = (...args: string[]) => io.git(["-C", dir, ...args]);
  const remote = (await run("symbolic-ref", "-q", "refs/remotes/origin/HEAD"))
    .trim()
    .replace(/^refs\/remotes\/origin\//, "");
  const found = async (names: string[]) =>
    (
      await Promise.all(
        names
          .flatMap((n) => [`refs/heads/${n}`, `refs/remotes/origin/${n}`])
          .map(async (r) =>
            (await run("rev-parse", "-q", "--verify", r)).trim() ? [r] : []
          )
      )
    ).flat();
  const refs = remote ? await found([remote]) : [];
  return refs.length ? refs : found(["main", "master"]);
}

/** Where a branch left the integration branch: the newest commit it shares with it, or the empty tree. */
async function baseOf(
  io: Io,
  dir: string,
  head: string,
  refs?: string[]
): Promise<string> {
  const from = refs ?? (await integration(io, dir));
  return (
    (from.length &&
      (await io.git(["-C", dir, "merge-base", head, ...from])).trim()) ||
    EMPTY
  );
}

/** A repo's worktrees: each one's folder, head and branch. */
async function worktrees(io: Io, dir: string) {
  const out = await io.git(["-C", dir, "worktree", "list", "--porcelain"]);
  const list = out.split("\n\n").flatMap((entry) => {
    const path = /^worktree (.+)$/m.exec(entry)?.[1];
    if (!path || /^(bare|prunable)\b/m.test(entry)) {
      return [];
    }
    const branch = /^branch refs\/heads\/(.+)$/m.exec(entry)?.[1];
    return [
      {
        path,
        head: /^HEAD (\w+)$/m.exec(entry)?.[1] ?? "",
        ...(branch && { branch }),
      },
    ];
  });
  // A submodule whose git folder is absorbed (.git/modules/<name>) lists that folder as its main worktree: its checkout is where
  // the folder's core.worktree leads
  const main = list[0];
  if (main) {
    const [inside, top] = (
      await io
        .git([
          "-C",
          main.path,
          "rev-parse",
          "--is-inside-git-dir",
          "--show-toplevel",
        ])
        .catch(() => "")
    )
      .trim()
      .split("\n");
    if (inside === "true" && top) {
      main.path = top;
    }
  }
  return list;
}

/**
 * The names a repo goes by, which its own links may start with as a path from a workspace around it (`[[shop/docs/pay]]` in shop):
 * its top folder's, and its main worktree's, when the review runs in another worktree.
 */
async function selfOf(io: Io, root: string) {
  const main = (await worktrees(io, root).catch(() => []))[0]?.path ?? root;
  return [...new Set([nameOf(root), nameOf(main)])];
}

/** The paths a worktree changed and hasn't committed, untracked files included; read without writing its index. */
async function uncommitted(io: Io, dir: string) {
  return z(
    await io.git([
      "-C",
      dir,
      "--no-optional-locks",
      "status",
      "--porcelain=v1",
      "-z",
      "--no-renames",
      "--untracked-files=all",
    ])
  ).map((e) => e.slice(3));
}

/** An untracked file over this size is listed with no lines, and so is each past this many untracked files: neither is read. */
const BIG = 2 ** 20;
const MANY = 300;

/** A file git doesn't track yet, as an added file: its lines, unless it is over 1 MB; that one and a binary by their blob id. */
async function untracked(
  io: Io,
  dir: string,
  path: string
): Promise<FileChange> {
  const id = async () => {
    // As the file is, no filter run: one the repo's config names would run a command
    const blob = (
      await io
        .git(["-C", dir, "hash-object", "--no-filters", "--", path])
        .catch(() => "")
    ).trim();
    return blob ? { blob } : {};
  };
  const big = ((await io.size?.(dir, path)) ?? 0) > BIG;
  const text = big ? "" : ((await io.read(dir, path)) ?? "");
  if (big || text.length > BIG) {
    return {
      path,
      status: "added",
      ...(await id()),
      hunks: [],
      unread: "over 1 MB",
    };
  }
  if (text.includes("\0")) {
    return { path, status: "added", binary: true, ...(await id()), hunks: [] };
  }
  const lines = text.split("\n");
  const newline = text.endsWith("\n");
  if (newline || !text) {
    lines.pop();
  }
  if (!lines.length) {
    return { path, status: "added", hunks: [] };
  }
  const end = newline ? [] : ["\\ No newline at end of file"];
  return {
    path,
    status: "added",
    hunks: [
      {
        old: 0,
        oldLines: 0,
        new: 1,
        newLines: lines.length,
        context: "",
        lines: [...lines.map((l) => `+${l}`), ...end],
      },
    ],
  };
}

/**
 * One repo's part of a review: its folder, its path in the review, what it compares and what changed; for a branch main moved
 * past, main's tip, whose tree docs the branch left alone are read as main holds them, as a merge would leave them.
 */
interface Part {
  dir: string;
  prefix: string;
  base: string;
  head: string;
  tip?: string;
  changes: FileChange[];
}

/** The branch a PR merges into, as its ref: origin's copy, else the local one; none when neither is here. */
async function prBase(
  io: Io,
  dir: string,
  name: string
): Promise<string[] | undefined> {
  for (const r of [`refs/remotes/origin/${name}`, `refs/heads/${name}`]) {
    if ((await io.git(["-C", dir, "rev-parse", "-q", "--verify", r])).trim()) {
      return [r];
    }
  }
  return undefined;
}

async function parts(io: Io, root: string, target: Target): Promise<Part[]> {
  const run = (dir: string, ...args: string[]) => io.git(["-C", dir, ...args]);
  if (target.kind === "worktree") {
    const dir = target.path;
    // A repo with no commit yet has no HEAD: its files are all added, against the empty tree
    const base =
      (await run(dir, "rev-parse", "-q", "--verify", "HEAD")).trim() || EMPTY;
    const changes = patch(await run(dir, ...LIVE, base));
    const loose = z(
      await run(dir, "ls-files", "-z", "--others", "--exclude-standard")
    );
    for (const [i, path] of loose.entries()) {
      changes.push(
        i < MANY
          ? await untracked(io, dir, path)
          : {
              path,
              status: "added",
              hunks: [],
              unread: `past the first ${MANY} untracked files`,
            }
      );
    }
    // Its repo is the one that shares its git folder: the top repo or a submodule
    const common = (d: string) =>
      run(d, "rev-parse", "--path-format=absolute", "--git-common-dir").then(
        (x) => x.trim()
      );
    const mine = await common(dir);
    const repos: [string, string][] = [
      [root, ""],
      ...(await submodules(io, root)),
    ];
    const prefix =
      (
        await Promise.all(
          repos.map(async ([d, pre]) =>
            (await common(d).catch(() => "")) === mine ? pre : undefined
          )
        )
      ).find((x) => x !== undefined) ?? "";
    return [
      {
        dir,
        prefix,
        base,
        head: "",
        changes: changes.sort((a, b) => (a.path < b.path ? -1 : 1)),
      },
    ];
  }
  if (target.kind === "commit") {
    const head = (
      await run(root, "rev-parse", "--verify", `${target.rev}^{commit}`)
    ).trim();
    // A range from where its ends meet, as a stacked PR's own commits are, whatever its base got since
    const from =
      target.from &&
      (
        await run(root, "rev-parse", "--verify", `${target.from}^{commit}`)
      ).trim();
    const base = from
      ? (await run(root, "merge-base", from, head)).trim() || from
      : (await run(root, "rev-parse", "-q", "--verify", `${head}^`)).trim() ||
        EMPTY;
    return [
      {
        dir: root,
        prefix: "",
        base,
        head,
        changes: patch(await run(root, ...DIFF, base, head)),
      },
    ];
  }
  const out: Part[] = [];
  for (const [dir, prefix] of [[root, ""], ...(await submodules(io, root))] as [
    string,
    string,
  ][]) {
    const head = (
      await run(dir, "rev-parse", "-q", "--verify", `refs/heads/${target.name}`)
    ).trim();
    if (!head) {
      continue;
    }
    const want = target.bases?.[prefix.slice(0, -1)];
    const refs =
      (want && (await prBase(io, dir, want))) || (await integration(io, dir));
    const base = await baseOf(io, dir, head, refs);
    // Main's tip (or the PR's base's), the first of its refs that moved past the base: never a local main behind it
    let tip: string | undefined;
    for (const r of base === EMPTY ? [] : refs) {
      if (Number(await run(dir, "rev-list", "--count", `${base}..${r}`)) > 0) {
        tip = (await run(dir, "rev-parse", r)).trim();
        break;
      }
    }
    out.push({
      dir,
      prefix,
      base,
      head,
      ...(tip && { tip }),
      changes: patch(await run(dir, ...DIFF, base, head)),
    });
  }
  if (!out.length) {
    throw new Error(`no branch ${target.name}`);
  }
  return out;
}

/** A code reference or a wikilink on a node, and the versions it is on: '+' after the change, '-' before it. */
type Ref = {
  text: string;
  path?: string;
  line?: number;
  symbol?: string;
  doc?: string;
  node?: string;
  sides: Diff[];
};

/** The references in a list of spans. */
const refsIn = (list: Span[], sides: Diff[]): Ref[] =>
  list.flatMap((s): Ref[] => {
    if ("spans" in s) {
      return refsIn(s.spans, sides);
    }
    if (s.kind === "wikilink") {
      return [
        { text: s.text, doc: s.doc, ...(s.node && { node: s.node }), sides },
      ];
    }
    if ((s.kind === "code" || s.kind === "coderef") && s.path) {
      return [
        {
          text: s.text,
          path: s.path,
          ...(s.line && { line: s.line }),
          ...(s.symbol && { symbol: s.symbol }),
          sides,
        },
      ];
    }
    return [];
  });

/** The references in a section's words, outside its fenced blocks. */
const refsOf = (body: string, sides: Diff[]) =>
  blocks(body).flatMap((b) =>
    b.code === undefined
      ? b.source.split("\n").flatMap((line) => refsIn(spans(line), sides))
      : []
  );

const SIDES = (d?: Diff): Diff[] => (d ? [d] : ["+", "-"]);

/** A doc's diff tree, walked: its nodes, by id, and each node's references. */
function walk(doc: DocChange) {
  const all = nodes(parse(doc.tree));
  const refs = new Map<string, Ref[]>();
  for (const [id, n] of all) {
    refs.set(id, [
      ...refsIn(n.spans, SIDES(n.diff)),
      ...n.notes.flatMap((x) => refsIn(x.spans, SIDES(x.diff ?? n.diff))),
    ]);
  }
  for (const s of doc.sections) {
    if (!s.node) {
      continue;
    }
    const version = (skip: string) =>
      s.lines
        .filter((l) => l[0] !== skip)
        .map((l) => l.slice(1))
        .join("\n");
    refs
      .get(s.node)!
      .push(...refsOf(version("-"), ["+"]), ...refsOf(version("+"), ["-"]));
  }
  return { doc, all, byId: new Map(all), refs };
}

const name = (n: Node) => label(n) || textOf(n.spans);
export const isTest = (path: string) =>
  /(^|[/.])(tests?|__tests__|__snapshots__|spec)\//i.test(path) ||
  /[._-](test|spec)\.[^/]+$/i.test(path) ||
  /(^|\/)test_[^/]*$/i.test(path);
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;

/** A path's folders and file, with `.` and `..` read. */
const normal = (path: string) =>
  path
    .split("/")
    .reduce<string[]>(
      (out, part) =>
        part === ".."
          ? out.slice(0, -1)
          : part === "." || !part
            ? out
            : [...out, part],
      []
    )
    .join("/");

/** A path's last part: a file's name. */
const nameOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
/** Each version's files by their name, made once a short reference asks, so each is checked against the files of its name alone. */
const byName = new WeakMap<Set<string>, Map<string, string[]>>();

/** The files a reference may name: the path from the repo's top, else from the doc's folder, else every file whose path ends with it. */
function resolve(files: Set<string>, doc: string, path: string): string[] {
  const p = normal(path);
  if (files.has(p)) {
    return [p];
  }
  const near = normal(`${doc.slice(0, doc.lastIndexOf("/") + 1)}${path}`);
  if (files.has(near)) {
    return [near];
  }
  let names = byName.get(files);
  if (!names) {
    names = new Map();
    for (const f of files) {
      const list = names.get(nameOf(f));
      if (list) {
        list.push(f);
      } else {
        names.set(nameOf(f), [f]);
      }
    }
    byName.set(files, names);
  }
  return (names.get(nameOf(p)) ?? []).filter((f) => f.endsWith(`/${p}`));
}

/** The line numbers a hunk adds ('+', in the file after) and removes ('-', in the file before). */
function touched(h: Hunk): Record<Diff, number[]> {
  const out: Record<Diff, number[]> = { "+": [], "-": [] };
  let [o, n] = [h.old, h.new];
  for (const l of h.lines) {
    if (l[0] === "+") {
      out["+"].push(n++);
    } else if (l[0] === "-") {
      out["-"].push(o++);
    } else if (l[0] === " ") {
      (o++, n++);
    }
  }
  return out;
}

/** The files a version holds: a commit's tree, or the working tree's files ('' as `rev`), deleted ones left out. */
async function filesAt(io: Io, dir: string, rev: string) {
  const run = (...args: string[]) => io.git(["-C", dir, ...args]);
  if (rev) {
    return new Set(z(await run("ls-tree", "-r", "-z", "--name-only", rev)));
  }
  const [all, gone] = await Promise.all([
    run("ls-files", "-z", "-co", "--exclude-standard"),
    run("ls-files", "-z", "--deleted"),
  ]);
  const deleted = new Set(z(gone));
  return new Set(z(all).filter((f) => !deleted.has(f)));
}

/** One repo's part, loaded: its files at either version, the files each version holds, its tree docs read, and its code changes. */
async function load(io: Io, p: Part) {
  const run = (...args: string[]) => io.git(["-C", p.dir, ...args]);
  const cache = new Map<string, Promise<string | undefined>>();
  const at = (rev: string, path: string) => {
    const key = `${rev}:${path}`;
    if (!cache.has(key)) {
      cache.set(
        key,
        rev ? run("show", key).catch(() => undefined) : io.read(p.dir, path)
      );
    }
    return cache.get(key)!;
  };
  const left = p.tip ?? p.head;
  const [after, before, found] = await Promise.all([
    filesAt(io, p.dir, p.head),
    p.base === EMPTY ? new Set<string>() : filesAt(io, p.dir, p.base),
    docPaths(io, p.dir, left),
  ]);
  const files: Record<Diff, Set<string>> = { "+": after, "-": before };

  // The tree docs the change touched, then the rest, unchanged
  const docs: DocChange[] = [];
  const make = (
    path: string,
    from: string | undefined,
    status: DocChange["status"],
    a?: TreeDoc,
    b?: TreeDoc
  ) =>
    docs.push({
      path,
      ...(from && { from }),
      status,
      title: (b ?? a)!.title,
      ...docDiff(a, b),
      attach: [],
    });
  for (const f of p.changes) {
    if (!/\.md$/i.test(f.path) && !/\.md$/i.test(f.from ?? "")) {
      continue;
    }
    const a =
      f.status === "added"
        ? undefined
        : treeDoc((await at(p.base, f.from ?? f.path)) ?? "");
    const b =
      f.status === "deleted"
        ? undefined
        : treeDoc((await at(p.head, f.path)) ?? "");
    if (a || b) {
      make(f.path, f.from, f.status, a, b);
    }
  }
  const changed = new Set(docs.map((d) => d.path));
  // A doc the change renamed is read at its new path alone: never again at its old one, which main's tip may still hold
  const moved = new Set(docs.flatMap((d) => d.from ?? []));
  for (const path of found) {
    const d =
      changed.has(path) || moved.has(path)
        ? undefined
        : treeDoc((await at(left, path)) ?? "");
    if (d) {
      make(path, undefined, "unchanged", d, d);
    }
  }
  return {
    io,
    p,
    at,
    files,
    docs: docs.map(walk),
    code: p.changes.filter((f) => !changed.has(f.path)),
    out: (path: string) => `${p.prefix}${path}`,
  };
}
type Loaded = Awaited<ReturnType<typeof load>>;

/** Each hunk to the nodes whose symbol it changes, else to the nodes that name its whole file or a line in it. */
async function linksOf({
  p,
  at,
  files,
  docs,
  code,
  out,
}: Loaded): Promise<Link[]> {
  const links: Link[] = [];
  // A reference's file, found once per version and path: a short path is checked against every file
  const found = new Map<string, string[]>();
  const named = (side: Diff, doc: string, path: string) => {
    const key = `${side}${doc}\0${path}`;
    if (!found.has(key)) {
      found.set(key, resolve(files[side], doc, path));
    }
    return found.get(key)!;
  };
  const symbols = new Map<string, Promise<[number, number] | undefined>>();
  const range = (side: Diff, path: string, symbol: string) => {
    const key = `${side}${path}#${symbol}`;
    if (!symbols.has(key)) {
      symbols.set(
        key,
        at(side === "+" ? p.head : p.base, path).then((text) =>
          text === undefined ? undefined : symbolLines(text, symbol)
        )
      );
    }
    return symbols.get(key)!;
  };
  // Each reference that names one file, found once, by its side and that file, in the order the docs give them (`n`): a file's
  // hunks walk only the references that name it
  const byFile = new Map<
    string,
    { n: number; doc: DocChange; id: string; r: Ref; side: Diff }[]
  >();
  let n = 0;
  for (const { doc, all, refs } of docs) {
    for (const [id] of all) {
      for (const r of refs.get(id)!) {
        if (!r.path) {
          continue;
        }
        for (const side of r.sides) {
          // Before the change, a renamed doc's references are read from its old folder
          const hit = named(
            side,
            side === "-" ? (doc.from ?? doc.path) : doc.path,
            r.path
          );
          if (hit.length === 1) {
            const key = `${side}${hit[0]}`;
            byFile.set(key, byFile.get(key) ?? []);
            byFile.get(key)!.push({ n: n++, doc, id, r, side });
          }
        }
      }
    }
  }
  for (const f of code) {
    const paths: Record<Diff, string | undefined> = {
      "+": f.status === "deleted" ? undefined : f.path,
      "-": f.status === "added" ? undefined : (f.from ?? f.path),
    };
    const units = f.hunks.length
      ? f.hunks.map((h, i) => [i, touched(h)] as const)
      : ([[-1, undefined]] as const);
    const mine = (["+", "-"] as const)
      .flatMap((side) =>
        paths[side] ? (byFile.get(`${side}${paths[side]}`) ?? []) : []
      )
      .sort((a, b) => a.n - b.n);
    for (const [hunk, lines] of units) {
      const bySymbol: Link[] = [];
      const byPath: Link[] = [];
      for (const { doc, id, r, side } of mine) {
        const link: Link = {
          file: out(f.path),
          hunk,
          doc: out(doc.path),
          node: id,
          ref: r.text,
          by: "path",
        };
        if (!r.symbol || !lines) {
          byPath.push(link);
        } else {
          const span = await range(side, paths[side]!, r.symbol);
          if (span && lines[side].some((l) => l >= span[0] && l <= span[1])) {
            bySymbol.push({
              ...link,
              by: "symbol",
              lines: { side, first: span[0], last: span[1] },
            });
          }
        }
      }
      const seen = new Set<string>();
      for (const l of bySymbol.length ? bySymbol : byPath) {
        const key = `${l.doc}#${l.node}`;
        if (!seen.has(key)) {
          (seen.add(key), links.push(l));
        }
      }
    }
  }
  return links;
}

/** A submodule's pointer: each line its change adds or removes is a `Subproject commit`. */
const pointer = (f: FileChange) =>
  f.hunks.length > 0 &&
  f.hunks.every((h) =>
    h.lines.every((l) => !/^[-+]/.test(l) || /^[-+]Subproject commit /.test(l))
  );

/** Code changes no node explains: code only, not tests, Markdown, a submodule's pointer or `.gitmodules`. */
function unexplained({ code, out }: Loaded, links: Link[]): Flag[] {
  return code.flatMap((f): Flag[] => {
    if (
      /\.md$/i.test(f.path) ||
      isTest(f.path) ||
      f.path === ".gitmodules" ||
      pointer(f)
    ) {
      return [];
    }
    const linked = new Set(
      links.filter((l) => l.file === out(f.path)).map((l) => l.hunk)
    );
    const loose = f.hunks.length
      ? f.hunks.map((_, i) => i).filter((i) => !linked.has(i))
      : linked.has(-1)
        ? []
        : [-1];
    if (!loose.length) {
      return [];
    }
    const what = f.hunks.length
      ? `${plural(loose.length, "hunk")} no node explains`
      : "no node explains the change";
    return [
      {
        kind: "unexplained",
        file: out(f.path),
        hunks: loose.filter((i) => i >= 0),
        text: `${out(f.path)}: ${what}`,
      },
    ];
  });
}

/** The ids of the nodes above one, nearest first. */
const up = (id: string) =>
  id
    .split(".")
    .slice(0, -1)
    .map((_, i, parts) => parts.slice(0, i + 1).join("."))
    .reverse();

/**
 * Nodes reworded: in each run of changed siblings, the removed nodes paired in order with the added ones that took their place.
 * Under a reworded parent the removed children sit under its old words and the added ones under its new words, so those pair too.
 */
function twins(all: [string, Node][]) {
  const out = new Map<string, string>();
  const byId = new Map(all);
  const kids = (id: string) =>
    byId.get(id)!.children.map((c, i): [string, Node] => [`${id}.${i}`, c]);
  const pair = (removed: [string, Node][], added: [string, Node][]) =>
    removed.forEach(([id], i) => {
      const twin = added[i]?.[0];
      if (twin) {
        (out.set(id, twin), out.set(twin, id));
      }
    });
  const runs = (list: [string, Node][]) => {
    let run: [string, Node][] = [];
    for (const kid of [...list, undefined]) {
      if (kid?.[1].diff) {
        run.push(kid);
      } else {
        (pair(
          run.filter(([, n]) => n.diff === "-"),
          run.filter(([, n]) => n.diff === "+")
        ),
          (run = []));
      }
    }
  };
  runs(all.filter(([id]) => !id.includes(".")));
  for (const [id, n] of all) {
    runs(kids(id));
    const twin = n.diff === "-" && out.get(id);
    const loose = (list: [string, Node][], d: Diff) =>
      list.filter(([k, c]) => c.diff === d && !out.has(k));
    if (twin) {
      pair(loose(kids(id), "-"), loose(kids(twin), "+"));
    }
  }
  return out;
}

/**
 * Node changes with no code behind them: no link to the node or below it, nor, where nothing below it names code, to the
 * nearest node above that does. Navigation, a node that names no code and attaches other trees, needs none. A node reworded
 * is one change, said on its new words. Once for a new branch of nodes: below a flagged node, nothing more is.
 */
function unbacked({ docs, out }: Loaded, links: Link[]): Flag[] {
  const flags: Flag[] = [];
  for (const { doc, all, byId, refs } of docs) {
    if (doc.status === "unchanged") {
      continue;
    }
    const linked = new Set(
      links.filter((l) => l.doc === out(doc.path)).map((l) => l.node)
    );
    const code = (id: string) => refs.get(id)!.some((r) => r.path);
    const below = (id: string) =>
      all.filter(([x]) => x === id || x.startsWith(`${id}.`)).map(([x]) => x);
    // Navigation, a node that names no code and attaches other trees (it or a node below it), needs none behind it
    const nav = (id: string) =>
      !below(id).some(code) &&
      below(id).some((x) => attached(byId.get(x)!).length > 0);
    const backed = (id: string) =>
      nav(id) ||
      below(id).some((x) => linked.has(x)) ||
      (!below(id).some(code) && linked.has(up(id).find(code) ?? ""));
    const twin = twins(all);
    const quiet = new Set<string>();
    for (const [id, n] of all) {
      const section = doc.sections.some((s) => s.node === id && s.change);
      if (!n.diff && !n.notes.some((x) => x.diff) && !section) {
        continue;
      }
      if (backed(id) || (twin.has(id) && backed(twin.get(id)!))) {
        continue;
      }
      quiet.add(id);
      if (quiet.has(up(id)[0] ?? "") || (n.diff === "-" && twin.has(id))) {
        continue;
      }
      const word = twin.has(id)
        ? "changed"
        : n.diff === "+"
          ? "added"
          : n.diff === "-"
            ? "removed"
            : "changed";
      flags.push({
        kind: "unbacked",
        doc: out(doc.path),
        node: id,
        text: `${out(doc.path)} › ${name(byId.get(id)!)}: ${word}, with no code change behind it`,
      });
    }
  }
  return flags;
}

/** References that name nothing there: a file, symbol, line, tree doc or node; in the docs the change touched, or naming a file or doc it touched. */
async function stale(
  { p, at, files, docs, out }: Loaded,
  ws: Workspace,
  far: Far
): Promise<Flag[]> {
  const touched = new Set(
    p.changes.flatMap((f) => [f.path, ...(f.from ? [f.from] : [])])
  );
  const changed = new Set(
    docs
      .filter((d) => d.doc.status !== "unchanged")
      .flatMap((d) => [
        out(d.doc.path),
        ...(d.doc.from ? [out(d.doc.from)] : []),
      ])
  );
  /** Why a reference names nothing in a version, '+' after the change or '-' before it. */
  const why = async (
    r: Ref,
    from: string,
    side: Diff = "+"
  ): Promise<string | undefined> => {
    if (r.doc !== undefined) {
      // A doc here, its own name as its first folder too, else one in the repo linked by the link's first folder
      const here = resolveLink(ws[side].paths, r.doc, p.prefix, ws[side].self);
      const to =
        here === undefined ? await far(r.doc) : ws[side].shelf.get(here);
      if (!to) {
        return `no tree doc ${r.doc}`;
      }
      if (
        r.node &&
        !to.all.some(([, n]) => label(n) === r.node!.replaceAll(/\s+/g, " "))
      ) {
        return `no ${r.node} in ${to.path}`;
      }
      return undefined;
    }
    const hit = resolve(files[side], from, r.path!);
    if (!hit.length) {
      return "no such file";
    }
    if (hit.length > 1) {
      return `${hit.length} files match`;
    }
    const text =
      r.symbol || r.line
        ? await at(side === "+" ? p.head : p.base, hit[0]!)
        : "";
    if (r.symbol && text !== undefined && !symbolLines(text, r.symbol)) {
      return `no ${r.symbol} in ${out(hit[0]!)}`;
    }
    const count = text
      ? text.split("\n").length - (text.endsWith("\n") ? 1 : 0)
      : 0;
    if (r.line && r.line > count) {
      return `${out(hit[0]!)} has ${plural(count, "line")}`;
    }
    return undefined;
  };
  /** In a doc the change left alone, only what the change touched: a file, or a tree doc it links to. */
  const mine = (r: Ref, doc: string) =>
    r.path
      ? resolve(files["-"], doc, r.path).some((f) => touched.has(f))
      : changed.has(
          resolveLink(ws["-"].paths, r.doc!, p.prefix, ws["-"].self) ?? ""
        );
  const flags: Flag[] = [];
  for (const { doc, all, byId, refs } of docs) {
    if (doc.status === "deleted") {
      continue;
    }
    for (const [id] of all) {
      for (const r of refs.get(id)!) {
        if (
          !r.sides.includes("+") ||
          (doc.status === "unchanged" && !mine(r, doc.path))
        ) {
          continue;
        }
        const reason = await why(r, doc.path);
        // In a doc the change left alone (read from main's tip, it may name what main added since), only what the change broke
        if (
          reason &&
          !(doc.status === "unchanged" && (await why(r, doc.path, "-")))
        ) {
          flags.push({
            kind: "stale",
            doc: out(doc.path),
            node: id,
            ref: r.text,
            text: `${out(doc.path)} › ${name(byId.get(id)!)}: ${r.text}: ${reason}`,
          });
        }
      }
    }
  }
  return flags;
}

/** Sections that name no node, in the docs the change touched. */
const orphans = ({ docs, out }: Loaded): Flag[] =>
  docs.flatMap(({ doc }) =>
    doc.status === "unchanged" || doc.status === "deleted"
      ? []
      : doc.sections.flatMap((s): Flag[] =>
          s.node || s.change === "-"
            ? []
            : [
                {
                  kind: "orphan",
                  doc: out(doc.path),
                  heading: s.heading,
                  text: `${out(doc.path)}: the section "${s.heading}" names no node`,
                },
              ]
        )
  );

/** What another worktree changes: on its branch since its base, and not committed yet. None for one git can't read (a branch with no commits yet). */
async function changesOf(
  io: Io,
  w: { path: string; head: string; branch?: string },
  committed = true
) {
  try {
    const out = new Set(await uncommitted(io, w.path));
    if (committed && w.branch && w.head) {
      for (const f of z(
        await io.git([
          "-C",
          w.path,
          "diff",
          "--name-only",
          "-z",
          await baseOf(io, w.path, w.head),
          w.head,
        ])
      )) {
        out.add(f);
      }
    }
    return out;
  } catch {
    return new Set<string>();
  }
}

/**
 * Tree docs the change touches that another worktree changes too. A worktree whose head holds the change's own head (its branch,
 * or one stacked on it) is not another; for one whose head ours holds, only what it hasn't committed counts.
 */
async function overlaps(
  { io, p, docs, out }: Loaded,
  mine: string | undefined
): Promise<Flag[]> {
  const ours = docs
    .filter((d) => d.doc.status !== "unchanged")
    .map((d) => d.doc.path);
  if (!ours.length) {
    return [];
  }
  /** The newest commit both heads hold. */
  const shared = async (head: string) =>
    p.head && head
      ? (
          await io
            .git(["-C", p.dir, "merge-base", p.head, head])
            .catch(() => "")
        ).trim()
      : "";
  const flags: Flag[] = [];
  for (const w of await worktrees(io, p.dir)) {
    const both = await shared(w.head);
    if (w.path === mine || (both && both === p.head)) {
      continue;
    }
    // Under ours (our branch is stacked on theirs): their commits are ours, only what they haven't committed is theirs
    const theirs = await changesOf(io, w, !(both && both === w.head));
    for (const path of ours.filter((x) => theirs.has(x))) {
      const text = `${out(path)}: also changed in the worktree ${w.path}${w.branch ? ` (${w.branch})` : ""}`;
      flags.push({
        kind: "overlap",
        doc: out(path),
        worktree: w.path,
        ...(w.branch && { branch: w.branch }),
        text,
      });
    }
  }
  return flags;
}

/** A tree doc in one version of the workspace: its path, its repo's path with a slash, and the nodes that version has. */
type Shelved = { path: string; prefix: string; all: [string, Node][] };

/** What a doc's nodes attach, among these tree docs; `self` the names the repo itself goes by (`selfOf`). */
const attachOf = (
  d: Shelved,
  paths: string[],
  self: readonly string[]
): Attach[] =>
  d.all.flatMap(([id, n]) =>
    attached(n).flatMap((s): Attach[] => {
      const to = resolveLink(paths, s.doc, d.prefix, self);
      return to ? [{ node: id, doc: to, ...(s.node && { at: s.node }) }] : [];
    })
  );

/**
 * The tree docs of one version of the workspace: what each doc's nodes attach, the tree a view shows first (`rootOf`), and each
 * repo's root doc by convention (`rootDoc`). A doc's root is its own repo's, else the nearest one's around it that has one; it
 * reaches the doc or cuts it off. Without a root doc in its repo or around it, nothing checks a doc's reach.
 */
function shelve(docs: Shelved[], self: readonly string[]) {
  const paths = docs.map((d) => d.path);
  const shelf = new Map(docs.map((d) => [d.path, d]));
  const graph = new Map(
    docs.map((d) => [d.path, { attach: attachOf(d, paths, self) }])
  );
  const edges = new Map(
    [...graph].map(([d, x]) => [d, x.attach.map((a) => a.doc)])
  );
  const roots = new Map<string, string>();
  for (const pre of new Set(docs.map((d) => d.prefix))) {
    const own = rootDoc(
      docs.filter((d) => d.prefix === pre).map((d) => d.path.slice(pre.length))
    );
    if (own) {
      roots.set(pre, `${pre}${own}`);
    }
  }
  const reached = new Map([...roots.values()].map((r) => [r, reach(r, edges)]));
  const rootFor = (path: string) => {
    const pre = shelf.get(path)?.prefix ?? "";
    return [...roots]
      .filter(([p]) => pre.startsWith(p))
      .sort(([a], [b]) => b.length - a.length)[0]?.[1];
  };
  return {
    paths,
    shelf,
    graph,
    self,
    root: rootOf(edges),
    roots: [...roots.values()].sort(),
    rootFor,
    /** Whether a doc's root reaches it; false when it has none. */
    reaches: (path: string) => {
      const r = rootFor(path);
      return !!r && reached.get(r)!.has(path);
    },
  };
}
type Workspace = Record<Diff, ReturnType<typeof shelve>>;

/** A version of a doc's diff tree: the nodes and notes that are not the other version's alone. */
const version = (all: [string, Node][], skip: Diff): [string, Node][] =>
  all
    .filter(([, n]) => n.diff !== skip)
    .map(([id, n]) => [
      id,
      { ...n, notes: n.notes.filter((x) => x.diff !== skip) },
    ]);

/** The tree docs these repos' working trees hold: each one's repo folder, its path with a slash, the doc's path in the repo, and the doc. */
async function working(io: Io, repos: [string, string][]) {
  const out: { dir: string; prefix: string; path: string; doc: TreeDoc }[] = [];
  for (const [dir, prefix] of repos) {
    for (const path of await docPaths(io, dir, "")) {
      const doc = treeDoc((await io.read(dir, path)) ?? "");
      if (doc) {
        out.push({ dir, prefix, path, doc });
      }
    }
  }
  return out;
}

/** The tree docs of the repos a review leaves out, as their working trees hold them, so links across repos resolve. */
async function around(
  io: Io,
  root: string,
  inside: Part[]
): Promise<Shelved[]> {
  const repos: [string, string][] = [
    [root, ""],
    ...(await submodules(io, root)),
  ];
  return (
    await working(
      io,
      repos.filter(([, pre]) => !inside.some((p) => p.prefix === pre))
    )
  ).map((w) => ({
    path: `${w.prefix}${w.path}`,
    prefix: w.prefix,
    all: nodes(parse(w.doc.tree)),
  }));
}

/**
 * The tree doc a link names in a repo linked to the project (`treefy link`), by its first folder (`repoOf`): the rest of its path
 * among that repo's tree docs, as its working tree holds them, read once a link asks. In a branch's review, that repo's worktree
 * on the branch, when it has one; else its linked folder. None when no repo is linked by that name, the name is one the repo
 * reviewed goes by (`self`), or the folder can't be read. Its path starts with the name, as the link does.
 */
function linkedDocs(
  io: Io,
  linked: Readonly<Record<string, string>>,
  target: Target,
  self: readonly string[]
) {
  const read = new Map<string, Promise<Shelved[]>>();
  const on = branchOf(io, target);
  const dirOf = async (folder: string) => linkedDir(io, folder, await on);
  return async (link: string): Promise<Shelved | undefined> => {
    const to = repoOf(link);
    if (!to || self.includes(to.repo) || !Object.hasOwn(linked, to.repo)) {
      return undefined;
    }
    const prefix = `${to.repo}/`;
    if (!read.has(to.repo)) {
      read.set(
        to.repo,
        dirOf(linked[to.repo]!)
          .then((dir) => working(io, [[dir, prefix]]))
          .then(
            (all) =>
              all.map((w) => ({
                path: `${prefix}${w.path}`,
                prefix,
                all: nodes(parse(w.doc.tree)),
              })),
            () => []
          )
      );
    }
    const docs = await read.get(to.repo)!;
    const at = resolveLink(
      docs.map((d) => d.path.slice(prefix.length)),
      to.rest
    );
    return at === undefined
      ? undefined
      : docs.find((d) => d.path === `${prefix}${at}`);
  };
}
type Far = ReturnType<typeof linkedDocs>;

/** The branch a review is on: a branch's, or the one a worktree has checked out; none for a commit's or a detached worktree's. */
export const branchOf = (io: Io, target: Target) =>
  target.kind === "branch"
    ? Promise.resolve<string | undefined>(target.name)
    : target.kind === "worktree"
      ? io
          .git(["-C", target.path, "symbolic-ref", "--short", "-q", "HEAD"])
          .then(
            (out) => out.trim() || undefined,
            () => undefined
          )
      : Promise.resolve(undefined);

/** Where a linked repo is read for a review on a branch: its worktree with that branch checked out, when it has one, else its folder. */
export const linkedDir = async (io: Io, folder: string, branch?: string) =>
  branch
    ? ((await worktrees(io, folder).catch(() => [])).find(
        (w) => w.branch === branch
      )?.path ?? folder)
    : folder;

/** A doc its root can't reach after the change: one it touched, or one its root reached before; none without a root. */
function cutOff(ws: Workspace, path: string, touched: boolean): Flag[] {
  const root = ws["+"].rootFor(path);
  return root && !ws["+"].reaches(path) && (touched || ws["-"].reaches(path))
    ? [
        {
          kind: "unreachable",
          doc: path,
          text: `${path}: the root tree, ${root}, can't reach it`,
        },
      ]
    : [];
}

/** Tree docs their root doc can't reach after the change: the ones it touched, and the ones it cut off. */
const unreachable = ({ docs, out }: Loaded, ws: Workspace): Flag[] =>
  docs.flatMap(({ doc }) =>
    doc.status === "deleted"
      ? []
      : cutOff(ws, out(doc.path), doc.status !== "unchanged")
  );

/** One repo's review: its tree docs and code changes, the links between them, and the flags. */
async function one(
  c: Loaded,
  ws: Workspace,
  mine: string | undefined,
  far: Far
) {
  const links = await linksOf(c);
  const flags = [
    ...unexplained(c, links),
    ...unbacked(c, links),
    ...(await stale(c, ws, far)),
    ...orphans(c),
    ...unreachable(c, ws),
    ...(await overlaps(c, mine)),
  ];
  const kept = c.docs.filter(
    ({ doc }) =>
      doc.status !== "unchanged" || links.some((l) => l.doc === c.out(doc.path))
  );
  return {
    docs: kept.map(({ doc, byId }) => {
      const path = c.out(doc.path);
      // Each node's links in its own version: a removed node's as they were, the rest as they are now
      const before =
        doc.status === "added"
          ? []
          : (ws["-"].graph.get(c.out(doc.from ?? doc.path))?.attach ?? []);
      const attach = [
        ...(ws["+"].graph.get(path)?.attach ?? []),
        ...before.filter((a) => byId.get(a.node)!.diff === "-"),
      ];
      const order = [...byId.keys()];
      attach.sort((a, b) => order.indexOf(a.node) - order.indexOf(b.node));
      return {
        ...doc,
        path,
        ...(doc.from && { from: c.out(doc.from) }),
        attach,
      };
    }),
    files: c.code.map((f) => ({
      ...f,
      path: c.out(f.path),
      ...(f.from && { from: c.out(f.from) }),
    })),
    links,
    flags,
  };
}

/** The tree docs a version holds, by path: Markdown files with a branch in them, read and kept when they parse. `rev` '' is the working tree. */
async function docPaths(io: Io, dir: string, rev: string): Promise<string[]> {
  const grep = [
    "-C",
    dir,
    "grep",
    "--color=never",
    "-l",
    "-I",
    "-z",
    "-e",
    "├──",
    "-e",
    "└──",
    ...(rev ? [rev] : ["--untracked"]),
    "--",
    "*.md",
  ];
  return z(await io.git(grep)).map((x) => (rev ? x.slice(rev.length + 1) : x));
}

/** Where a doc hangs in the root tree: the root's title, the label of each node that attaches the next tree, the doc's title. */
export function crumbs(
  docs: ReadonlyMap<string, { title: string; tree: string; attach: Attach[] }>,
  root: string | undefined,
  doc: string
): string[] {
  const title = (p: string) => docs.get(p)?.title ?? p;
  const from = new Map<string, Attach & { by: string }>();
  const seen = new Set(root && docs.has(root) ? [root] : []);
  for (const queue = [...seen]; queue.length;) {
    const p = queue.shift()!;
    for (const a of docs.get(p)?.attach ?? []) {
      if (!seen.has(a.doc)) {
        (seen.add(a.doc), from.set(a.doc, { ...a, by: p }), queue.push(a.doc));
      }
    }
  }
  if (!root || !seen.has(doc)) {
    return [title(doc)];
  }
  const path: string[] = [];
  for (let a = from.get(doc); a; a = from.get(a.by)) {
    const n = nodes(parse(docs.get(a.by)!.tree)).find(
      ([id]) => id === a!.node
    )?.[1];
    path.unshift(n ? label(n) : a.node);
  }
  return doc === root ? [title(root)] : [title(root), ...path, title(doc)];
}

/**
 * Reviews a target in the repo at `root`: the tree docs it touches, its code changes, the links between them, and the flags. `linked`
 * is the repos linked to the project (`treefy link`), each one's folder by its name: a link whose first folder names one resolves there,
 * in a branch's review in its worktree on that branch when it has one (`linkedDocs`). One whose first folder is a name the repo
 * itself goes by resolves in it (`selfOf`).
 */
export async function review(
  io: Io,
  root: string,
  target: Target,
  linked: Readonly<Record<string, string>> = {}
): Promise<Review> {
  const list = await parts(io, root, target);
  const loaded = await Promise.all(list.map((p) => load(io, p)));
  const others = await around(io, root, list);
  const side = (v: Diff): Shelved[] => [
    ...loaded.flatMap((c) =>
      c.docs
        .filter(({ doc }) => doc.status !== (v === "+" ? "deleted" : "added"))
        .map(({ doc, all }) => ({
          path: c.out(v === "-" ? (doc.from ?? doc.path) : doc.path),
          prefix: c.p.prefix,
          all: version(all, v === "+" ? "-" : "+"),
        }))
    ),
    ...others,
  ];
  const self = await selfOf(io, root);
  const ws: Workspace = {
    "+": shelve(side("+"), self),
    "-": shelve(side("-"), self),
  };
  const far = linkedDocs(io, linked, target, self);
  const mine = target.kind === "worktree" ? target.path : undefined;
  const out: Review = {
    target,
    repos: [],
    docs: [],
    files: [],
    links: [],
    flags: [],
  };
  for (const c of loaded) {
    const p = c.p;
    const own =
      target.kind === "branch"
        ? (await worktrees(io, p.dir)).find((w) => w.branch === target.name)
            ?.path
        : mine;
    const r = await one(c, ws, own, far);
    out.repos.push({ path: p.prefix.slice(0, -1), base: p.base, head: p.head });
    out.docs.push(...r.docs);
    out.files.push(...r.files);
    out.links.push(...r.links);
    out.flags.push(...r.flags);
  }
  // A doc of a repo the review left out, which its root reached before the change and can't after it
  for (const { path } of others) {
    out.flags.push(...cutOff(ws, path, false));
  }
  const order: Flag["kind"][] = [
    "unexplained",
    "unbacked",
    "stale",
    "orphan",
    "unreachable",
    "overlap",
  ];
  out.flags.sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  return out;
}

/** The tree docs among changed paths: as the version holds them, else as its base did (a doc deleted). */
async function titles(
  io: Io,
  dir: string,
  rev: string,
  base: string,
  paths: string[]
) {
  const read = (r: string, path: string) =>
    r
      ? io.git(["-C", dir, "show", `${r}:${path}`]).catch(() => undefined)
      : io.read(dir, path);
  const out = new Map<string, TreeDoc>();
  for (const path of paths.filter((x) => /\.md$/i.test(x))) {
    const doc =
      treeDoc((await read(rev, path)) ?? "") ??
      treeDoc((await read(base, path)) ?? "");
    if (doc) {
      out.set(path, doc);
    }
  }
  return out;
}

/** Runs `fn` on each item, at most `n` at once, the results in the items' order. */
async function each<T, R>(
  items: T[],
  n: number,
  fn: (item: T) => Promise<R>
): Promise<R[]> {
  const out: R[] = [];
  let next = 0;
  const work = async () => {
    while (next < items.length) {
      const i = next++;
      out[i] = await fn(items[i]!);
    }
  };
  await Promise.all(Array.from({ length: Math.min(n, items.length) }, work));
  return out;
}

/** What there is to review here: each branch with changes since its base, across the repo and its submodules; each worktree with uncommitted changes; and every flow, with the variants that change it. */
export async function catalog(io: Io, root: string): Promise<Catalog> {
  const repos: [string, string][] = [
    [root, ""],
    ...(await submodules(io, root)),
  ];
  const named = new Map<
    string,
    { repos: string[]; docs: Map<string, TreeDoc> }
  >();
  const dirty: (Variant & { titles: Map<string, TreeDoc> })[] = [];
  for (const [dir, prefix] of repos) {
    const run = (...args: string[]) => io.git(["-C", dir, ...args]);
    const heads = (
      await run(
        "for-each-ref",
        "--format=%(objectname) %(refname)",
        "refs/heads"
      )
    )
      .split("\n")
      .filter(Boolean);
    const refs = await integration(io, dir);
    const found = await each(heads, 8, async (line) => {
      const [head, ref] = [
        line.slice(0, line.indexOf(" ")),
        line.slice(line.indexOf(" ") + 1),
      ];
      const base = await baseOf(io, dir, head, refs);
      const paths = z(await run("diff", "--name-only", "-z", base, head));
      return {
        name: ref.slice("refs/heads/".length),
        paths,
        docs: await titles(io, dir, head, base, paths),
      };
    });
    for (const { name, paths, docs } of found) {
      if (!paths.length) {
        continue;
      }
      const entry = named.get(name) ?? {
        repos: [] as string[],
        docs: new Map<string, TreeDoc>(),
      };
      entry.repos.push(prefix.slice(0, -1));
      for (const [path, doc] of docs) {
        entry.docs.set(`${prefix}${path}`, doc);
      }
      named.set(name, entry);
    }
    for (const w of await worktrees(io, dir)) {
      const paths = await uncommitted(io, w.path).catch(() => []);
      if (!paths.length) {
        continue;
      }
      const docs = await titles(io, w.path, "", "HEAD", paths);
      const target: Target = { kind: "worktree", path: w.path };
      const label = `${w.branch ?? w.path.slice(w.path.lastIndexOf("/") + 1)} · uncommitted`;
      dirty.push({
        id: idOf(target),
        target,
        label,
        repos: [prefix.slice(0, -1)],
        docs: [...docs.keys()].map((d) => `${prefix}${d}`),
        titles: new Map([...docs].map(([d, doc]) => [`${prefix}${d}`, doc])),
      });
    }
  }
  const variants: Variant[] = [...named]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, e]) => {
      const target: Target = { kind: "branch", name };
      return {
        id: idOf(target),
        target,
        label: name,
        repos: e.repos,
        docs: [...e.docs.keys()],
      };
    });
  variants.push(...dirty.map(({ titles: _, ...v }) => v));

  // Every flow the working trees hold, then the ones only a variant has; the root and the attaching links as the working trees hold them
  const here = (await working(io, repos)).map((w) => ({
    shelved: {
      path: `${w.prefix}${w.path}`,
      prefix: w.prefix,
      all: nodes(parse(w.doc.tree)),
    },
    doc: w.doc,
  }));
  const ws = shelve(
    here.map((h) => h.shelved),
    await selfOf(io, root)
  );
  const flows = new Map<string, Flow>(
    here.map(({ shelved: { path }, doc }) => [
      path,
      {
        path,
        title: doc.title,
        tree: doc.tree,
        attach: ws.graph.get(path)!.attach,
        variants: [],
        ...(ws.rootFor(path) && !ws.reaches(path) && { loose: true as const }),
      },
    ])
  );
  const elsewhere = (path: string) =>
    [...named.values()].map((e) => e.docs.get(path)).find(Boolean) ??
    dirty.map((d) => d.titles.get(path)).find(Boolean);
  for (const v of variants) {
    for (const path of v.docs) {
      if (!flows.has(path)) {
        const doc = elsewhere(path)!;
        const prefix =
          repos
            .map(([, pre]) => pre)
            .filter((pre) => path.startsWith(pre))
            .sort((a, b) => b.length - a.length)[0] ?? "";
        const attach = attachOf(
          { path, prefix, all: nodes(parse(doc.tree)) },
          [...ws.paths, path],
          ws.self
        );
        flows.set(path, {
          path,
          title: doc.title,
          tree: doc.tree,
          attach,
          variants: [],
        });
      }
      flows.get(path)!.variants.push(v.id);
    }
  }
  return {
    ...(ws.root && { root: ws.root }),
    ...(ws.roots.length > 0 && { roots: ws.roots }),
    variants,
    flows: [...flows.values()].sort((a, b) => (a.path < b.path ? -1 : 1)),
  };
}

/** A tree doc, and its nodes that name given files: each node's label and the references that name them. */
export interface Naming {
  path: string;
  title: string;
  /** Each node that names a given file, its references that do, and whether it's must-read (`mustRead`). */
  nodes: { id: string; label: string; refs: string[]; must?: true }[];
}

/**
 * The tree docs the working trees hold, across the repo and its submodules. Given files (paths from the top), only the docs whose
 * nodes name one, each with those nodes and the references that name them, on a node's line, its notes or its section, as the review reads them.
 */
export async function docsNaming(
  io: Io,
  root: string,
  paths: string[]
): Promise<Naming[]> {
  const repos: [string, string][] = [
    [root, ""],
    ...(await submodules(io, root)),
  ];
  const wanted = new Set(paths);
  const files = new Map<string, Promise<Set<string>>>();
  const out: Naming[] = [];
  for (const { dir, prefix, path, doc } of await working(io, repos)) {
    const { all, refs } = walk({
      path,
      status: "unchanged",
      title: doc.title,
      ...docDiff(doc, doc),
      attach: [],
    });
    if (!files.has(dir)) {
      files.set(dir, filesAt(io, dir, ""));
    }
    const here = await files.get(dir)!;
    // A reference's file, as the review reads it; one that can't name a wanted file isn't checked against every file
    const names = (ref: string) => {
      const p = normal(ref);
      const near = normal(`${path.slice(0, path.lastIndexOf("/") + 1)}${ref}`);
      const exact = here.has(p) ? p : here.has(near) ? near : undefined;
      if (exact) {
        return wanted.has(`${prefix}${exact}`);
      }
      if (
        ![...wanted].some((w) => w.startsWith(prefix) && w.endsWith(`/${p}`))
      ) {
        return false;
      }
      const hit = resolve(here, path, ref);
      return hit.length === 1 && wanted.has(`${prefix}${hit[0]}`);
    };
    const must = mustRead(parse(doc.tree));
    const nodes_ = wanted.size
      ? all.flatMap(([id, n]) => {
          const named = [
            ...new Set(
              refs
                .get(id)!
                .filter((r) => r.path !== undefined && names(r.path))
                .map((r) => r.text)
            ),
          ];
          return named.length
            ? [
                {
                  id,
                  label: name(n),
                  refs: named,
                  ...(must.has(id) && { must: true as const }),
                },
              ]
            : [];
        })
      : [];
    if (!paths.length || nodes_.length) {
      out.push({ path: `${prefix}${path}`, title: doc.title, nodes: nodes_ });
    }
  }
  return out;
}

/**
 * The target a word names, as `treefy review` and the review command take it: `branch:`, `worktree:` or `commit:` and its name;
 * else a branch here or in a submodule, a worktree by its folder (or the end of it), or a commit. With no word: the current branch
 * when it has commits of its own, else the uncommitted changes here.
 */
export async function targetOf(
  io: Io,
  root: string,
  word?: string
): Promise<Target> {
  const run = (...args: string[]) => io.git(["-C", root, ...args]);
  if (!word) {
    const name = (await run("symbolic-ref", "-q", "HEAD"))
      .trim()
      .replace(/^refs\/heads\//, "");
    const head =
      name && (await run("rev-parse", "-q", "--verify", "HEAD")).trim();
    return head && (await baseOf(io, root, head)) !== head
      ? { kind: "branch", name }
      : { kind: "worktree", path: root };
  }
  const [kind, rest] = word.includes(":")
    ? [word.slice(0, word.indexOf(":")), word.slice(word.indexOf(":") + 1)]
    : ["", word];
  if (kind === "branch") {
    return { kind, name: rest };
  }
  if (kind === "worktree") {
    // Only a worktree of this repo or a submodule, one that shares its git folder: a review runs git there, and another repo's own
    // config (a folder a change commits, or one an agent made) can run a command as git reads it. Its own git folder lies in that
    // shared one too (.git/worktrees/<x>, .git/modules/<x>): a folder can name any repo's as its common one from a planted git
    // folder, whose config.worktree git reads once the repo turns on extensions.worktreeConfig
    const path = (
      await io.git(["-C", rest, "rev-parse", "--show-toplevel"])
    ).trim();
    const dirs = (d: string) =>
      io
        .git([
          "-C",
          d,
          "rev-parse",
          "--path-format=absolute",
          "--git-common-dir",
          "--git-dir",
        ])
        .then(
          (x) => x.trim().split("\n"),
          () => ["", ""]
        );
    const ours = await Promise.all(
      [root, ...(await submodules(io, root)).map(([d]) => d)].map(
        async (d) => (await dirs(d))[0]
      )
    );
    const [common = "", own = ""] = await dirs(path);
    if (
      !(common && ours.includes(common)) ||
      !(own === common || own.startsWith(`${common}/`))
    ) {
      throw new Error(`${rest} is no worktree of this repo or its submodules`);
    }
    return { kind, path };
  }
  if (kind === "commit") {
    return rest.includes("..")
      ? {
          kind,
          rev: rest.slice(rest.indexOf("..") + 2),
          from: rest.slice(0, rest.indexOf("..")),
        }
      : { kind, rev: rest };
  }
  for (const dir of [root, ...(await submodules(io, root)).map(([d]) => d)]) {
    if (
      (
        await io.git([
          "-C",
          dir,
          "rev-parse",
          "-q",
          "--verify",
          `refs/heads/${word}`,
        ])
      ).trim()
    ) {
      return { kind: "branch", name: word };
    }
  }
  const tree = (await worktrees(io, root)).find(
    (w) => w.path === word || w.path.endsWith(`/${word}`)
  );
  if (tree) {
    return { kind: "worktree", path: tree.path };
  }
  if ((await run("rev-parse", "-q", "--verify", `${word}^{commit}`)).trim()) {
    return { kind: "commit", rev: word };
  }
  throw new Error(`no branch, worktree or commit named ${word}`);
}
