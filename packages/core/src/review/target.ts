import { garbled, patch } from "../git";
import type { FileChange, Hunk, Io } from "../git";
import { DIFF, LIVE } from "./diff-options";
import { ALONE, pointer } from "./needless";
import {
  baseOf,
  each,
  emptyTree,
  headBranch,
  integration,
  isEmpty,
  lookingIn,
  modulesIn,
  rootless,
  SIDE,
  submodules,
  worktrees,
  z,
} from "./repo";
import type { Target } from "./types";

/** A target as one word: `branch:<name>`, `worktree:<path>`, `commit:<rev>`, or `commit:<from>..<rev>` for a range. */
export const idOf = (t: Target) =>
  t.kind === "branch"
    ? `branch:${t.name}`
    : t.kind === "worktree"
      ? `worktree:${t.path}`
      : `commit:${t.from ? `${t.from}..` : ""}${t.rev}`;

/** An untracked file over this size is listed with no lines, and so is each past this many untracked files: neither is read. */
const BIG = 2 ** 20;
const MANY = 300;
const NOWHERE = `${ALONE}: its files are in no review`;

/** A file's blob id as it is, no filter run: one the repo's config names would run a command. */
async function blobOf(io: Io, dir: string, path: string) {
  const blob = (
    await io
      .git(["-C", dir, "hash-object", "--no-filters", "--", path])
      .catch(() => "")
  ).trim();
  return blob ? { blob } : {};
}

/**
 * The blob ids of many files, by path, as `blobOf` has one's: git reads them some at a time, and as it stops at the first it can't read
 * (gone since it was listed, or closed to you), those asked with it are asked again by halves.
 */
async function blobsOf(
  io: Io,
  dir: string,
  paths: string[]
): Promise<[string, string][]> {
  const some = Array.from({ length: Math.ceil(paths.length / 200) }, (_, i) =>
    paths.slice(i * 200, (i + 1) * 200)
  );
  const ask = async (list: string[]): Promise<[string, string][]> => {
    const ids = await io
      .git(["-C", dir, "hash-object", "--no-filters", "--", ...list])
      .then((out) => out.trim().split("\n"))
      .catch(() => undefined);
    if (ids) {
      return list.map((path, i) => [path, ids[i]!]);
    }
    const half = list.length >> 1;
    return half
      ? [...(await ask(list.slice(0, half))), ...(await ask(list.slice(half)))]
      : [];
  };
  return (await each(some, 8, ask)).flat();
}

/** Lines that are all added, as git writes a new file's. */
const added = (lines: string[], newline: boolean): Hunk[] => [
  {
    old: 0,
    oldLines: 0,
    new: 1,
    newLines: lines.length,
    context: "",
    lines: [
      ...lines.map((l) => `+${l}`),
      ...(newline ? [] : ["\\ No newline at end of file"]),
    ],
  },
];
/** A link git doesn't track yet, as git will add it: where it leads is its one line, whatever is there. */
const linkTo = (path: string, to: string): FileChange => ({
  path,
  status: "added",
  hunks: added(to.split("\n"), false),
});

/**
 * A repo inside a folder that git doesn't track yet, as git will add it: the commit it's at is its one line, and none of its files. One
 * with no commit git won't take. Its own git folder is named, as git would read the repo around it where that one can't be read.
 */
async function repoAt(io: Io, dir: string, path: string): Promise<FileChange> {
  const head = (
    await io
      .git([
        "-C",
        `${dir}/${path}`,
        "--git-dir=.git",
        "rev-parse",
        "-q",
        "--verify",
        "HEAD",
      ])
      .catch(() => "")
  ).trim();
  return {
    path,
    status: "added",
    hunks: head ? added([`Subproject commit ${head}`], true) : [],
    unread: head ? NOWHERE : `${ALONE}, with no commit: git won't add it`,
  };
}

/** Says of each repo inside that no .gitmodules names, so no review reads it, that its files aren't here: a submodule's are in its own part. */
async function lonely(
  io: Io,
  dir: string,
  head: string,
  changes: FileChange[]
): Promise<FileChange[]> {
  const repos = changes.filter((f) => f.status !== "deleted" && pointer(f));
  if (repos.length) {
    const named = modulesIn(
      await (head
        ? io.git(["-C", dir, "show", `${head}:.gitmodules`]).catch(() => "")
        : io.read(dir, ".gitmodules"))
    );
    for (const f of repos.filter((x) => !named.includes(x.path))) {
      f.unread = NOWHERE;
    }
  }
  return changes;
}

/** A file git doesn't track yet, as an added file: its lines, unless it is over 1 MB; that one and a binary by their blob id. */
export async function untracked(
  io: Io,
  dir: string,
  path: string
): Promise<FileChange> {
  const to = await io.link?.(dir, path);
  if (to !== undefined) {
    return linkTo(path, to);
  }
  const big = ((await io.size?.(dir, path)) ?? 0) > BIG;
  const read = big ? "" : await io.read(dir, path);
  if (read === undefined) {
    // git diffs a link as its target's path, never following it (hash-object would read a link to /dev/zero forever)
    const blob = /^index 0+\.\.([0-9a-f]+)/m.exec(
      await io
        .git([
          "-C",
          dir,
          "diff",
          "--no-index",
          "--no-color",
          "--no-ext-diff",
          "--no-textconv",
          "--full-index",
          "--",
          "/dev/null",
          path,
        ])
        .catch(() => "")
    )?.[1];
    return { path, status: "added", ...(blob && { blob }), hunks: [] };
  }
  const text = read;
  if (big || text.length > BIG) {
    return {
      path,
      status: "added",
      ...(await blobOf(io, dir, path)),
      hunks: [],
      unread: "over 1 MB",
    };
  }
  if (text.includes("\0")) {
    return {
      path,
      status: "added",
      binary: true,
      ...(await blobOf(io, dir, path)),
      hunks: [],
    };
  }
  const lines = text.split("\n");
  const newline = text.endsWith("\n");
  if (newline || !text) {
    lines.pop();
  }
  if (!lines.length) {
    return { path, status: "added", hunks: [] };
  }
  return { path, status: "added", hunks: added(lines, newline) };
}

/**
 * One repo's part of a review: its folder, its path in the review, what it compares and what changed; for a branch main moved
 * past, main's tip, whose tree docs the branch left alone are read as main holds them, as a merge would leave them.
 */
export interface Part {
  dir: string;
  prefix: string;
  base: string;
  head: string;
  tip?: string;
  changes: FileChange[];
}

/**
 * What git's diff says changed, by `how` (DIFF, or a worktree's LIVE). A file it calls binary for an attribute alone (`-diff`, `binary`),
 * which the change itself may have given it, has its lines: git is asked about those with no .gitattributes read, so by their bytes, then
 * for the lines of the ones that are text. One that isn't stays as it is, never read out; so do all for a git before 2.41, which can't be asked so.
 */
async function compared(io: Io, dir: string, how: string[], revs: string[]) {
  const ask = (before: string[], after: string[] = [], paths: string[] = []) =>
    io.git([
      "-C",
      dir,
      ...before,
      ...how,
      ...after,
      ...revs,
      ...(paths.length ? ["--", ...paths] : []),
    ]);
  const changes = patch(
    await (how === LIVE ? lookingIn((...more) => ask([], more)) : ask([]))
  );
  const both = (list: FileChange[]) =>
    list.flatMap((f) => (f.from ? [f.from, f.path] : [f.path]));
  const shut = changes.filter((f) => f.binary);
  if (!shut.length) {
    return changes;
  }
  const bare = `--attr-source=${await emptyTree(io, dir)}`;
  const some = Array.from({ length: Math.ceil(shut.length / 200) }, (_, i) =>
    shut.slice(i * 200, (i + 1) * 200)
  );
  const read = await each(some, 4, async (list) => {
    const text = patch(
      await ask([bare, "--literal-pathspecs"], [], both(list)).catch(() => "")
    ).filter((f) => !f.binary);
    return text.length
      ? patch(await ask(["--literal-pathspecs"], ["--text"], both(text)))
      : [];
  });
  const lines = new Map(read.flat().map((f) => [f.path, f]));
  return changes.map((f) => lines.get(f.path) ?? f);
}

/** What changed between two commits, each file as a review shows it. */
export const between = (io: Io, dir: string, base: string, head: string) =>
  compared(io, dir, DIFF, [base, head]);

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

/** Each repo's part of a target; a worktree's since its last commit, or since `from`. */
export async function parts(
  io: Io,
  root: string,
  target: Target,
  from = ""
): Promise<Part[]> {
  const run = (dir: string, ...args: string[]) => io.git(["-C", dir, ...args]);
  if (target.kind === "worktree") {
    const dir = target.path;
    // A repo with no commit yet has no HEAD: its files are all added, against the empty tree
    const base =
      from ||
      (await run(dir, "rev-parse", "-q", "--verify", "HEAD")).trim() ||
      (await emptyTree(io, dir));
    const changes = await lonely(
      io,
      dir,
      "",
      await compared(io, dir, LIVE, [base])
    );
    const others = z(
      await run(dir, "ls-files", "-z", "--others", "--exclude-standard")
    );
    // git names a repo inside by its folder, with a slash, and nothing in it
    const loose = others.filter((path) => !path.endsWith("/"));
    const inside = others.filter((path) => path.endsWith("/"));
    // Past the first ones read, each by its size and its blob id, so a change to it is a new mark, as long as it was or not
    const past = loose.slice(MANY);
    const links = await Promise.all(past.map((path) => io.link?.(dir, path)));
    const sizes = await Promise.all(past.map((path) => io.size?.(dir, path)));
    // Only one with a size is a file in the folder: git would read a link to /dev/zero forever
    const blobs = new Map(
      await blobsOf(
        io,
        dir,
        past.filter((_, i) => links[i] === undefined && sizes[i] !== undefined)
      )
    );
    changes.push(
      ...(await each(loose.slice(0, MANY), 8, (path) =>
        untracked(io, dir, path)
      )),
      ...(await each(inside, 8, (path) => repoAt(io, dir, path.slice(0, -1))))
    );
    for (const [i, path] of past.entries()) {
      const [size, blob, to] = [sizes[i], blobs.get(path), links[i]];
      if (to !== undefined) {
        changes.push(linkTo(path, to));
        continue;
      }
      changes.push({
        path,
        status: "added",
        ...(blob && { blob }),
        ...(size !== undefined && { size }),
        hunks: [],
        unread: `past the first ${MANY} untracked files`,
      });
    }
    // The programs among them, as git will add them: where it is told that no file's mode counts, none
    const isNew = new Set(loose);
    const programs = await Promise.all(
      changes.map((f) => isNew.has(f.path) && io.program?.(dir, f.path))
    );
    if (
      programs.some(Boolean) &&
      (
        await run(dir, "config", "--type=bool", "--get", "core.fileMode")
      ).trim() !== "false"
    ) {
      for (const f of changes.filter((_, i) => programs[i])) {
        f.executable = true;
      }
    }
    // git gives no blob for what isn't committed
    for (const f of changes.filter(garbled)) {
      Object.assign(f, await blobOf(io, dir, f.path));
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
    // In the top repo, else in the submodule that has it, whose files' history names its own commits
    const rev = `${target.rev}^{commit}`;
    const at = async (d: string) =>
      (await run(d, "rev-parse", "-q", "--verify", rev)).trim();
    let [dir, prefix, head] = [root, "", await at(root)];
    for (const [d, pre] of head ? [] : await submodules(io, root)) {
      head = await at(d);
      if (head) {
        [dir, prefix] = [d, pre];
        break;
      }
    }
    // In none: git says so
    head ||= (await run(root, "rev-parse", "--verify", rev)).trim();
    // A range from where its ends meet, as a stacked PR's own commits are, whatever its base got since
    const from =
      target.from &&
      (
        await run(dir, "rev-parse", "--verify", `${target.from}^{commit}`)
      ).trim();
    const met = (
      await (from
        ? run(dir, "merge-base", from, head)
        : run(dir, "rev-parse", "-q", "--verify", `${head}^`))
    ).trim();
    if (!met) {
      await rootless(io, dir);
    }
    const base = met || from || (await emptyTree(io, dir));
    return [
      {
        dir,
        prefix,
        base,
        head,
        changes: await lonely(
          io,
          dir,
          head,
          await between(io, dir, base, head)
        ),
      },
    ];
  }
  const repos = [[root, ""], ...(await submodules(io, root))] as [
    string,
    string,
  ][];
  const at = (ref: string) =>
    Promise.all(
      repos.map(async ([dir]) =>
        (await run(dir, "rev-parse", "-q", "--verify", ref)).trim()
      )
    );
  // The branch here, in each repo that has it; else, after a fetch, origin's copy alone, read as it is, nothing checked out (ADR-121):
  // where no repo has it here, and in a repo an open PR comes from it in, though only the others have it here (ADR-142)
  const here = await at(`refs/heads/${target.name}`);
  const none = !here.some(Boolean);
  const away =
    none || target.bases ? await at(`refs/remotes/origin/${target.name}`) : [];
  const heads = here.map(
    (head, i) =>
      head || (none || target.bases?.[repos[i]![1].slice(0, -1)] ? away[i] : "")
  );
  const found = await each([...repos.entries()], SIDE, async ([i, repo]) => {
    const [[dir, prefix], head] = [repo, heads[i]];
    if (!head) {
      return [];
    }
    const want = target.bases?.[prefix.slice(0, -1)];
    const refs =
      (want && (await prBase(io, dir, want))) || (await integration(io, dir));
    const base = await baseOf(io, dir, head, refs);
    // Main's tip (or the PR's base's), the first of its refs that moved past the base: never a local main behind it
    const past = isEmpty(base)
      ? ""
      : await run(
          dir,
          "for-each-ref",
          `--no-merged=${base}`,
          "--format=%(refname) %(objectname)",
          ...refs
        );
    const tips = new Map(
      past.split("\n").map((l) => l.split(" ") as [string, string])
    );
    const tip = refs.flatMap((r) => tips.get(r) ?? [])[0];
    const changes = await lonely(
      io,
      dir,
      head,
      await between(io, dir, base, head)
    );
    return [{ dir, prefix, base, head, ...(tip && { tip }), changes }];
  });
  const out: Part[] = found.flat();
  if (!out.length) {
    throw new Error(`no branch ${target.name}`);
  }
  return out;
}

/** The change in the repo at `dir` as it will be once all there is committed: its branch's own commits, and what isn't committed yet. */
export async function changeHere(io: Io, dir: string): Promise<FileChange[]> {
  const head = (
    await io.git(["-C", dir, "rev-parse", "-q", "--verify", "HEAD"])
  ).trim();
  const here: Target = { kind: "worktree", path: dir };
  const from = head && (await baseOf(io, dir, head));
  return (await parts(io, dir, here, from)).flatMap((p) => p.changes);
}

/**
 * The target a word names, as `treefy review` and the review command take it: `branch:`, `worktree:` or `commit:` and its name;
 * else a branch or a worktree, by its folder (or the end of it), here or in a submodule, or a commit. With no word: the current
 * branch when it has commits of its own, else the uncommitted changes here.
 */
export async function targetOf(
  io: Io,
  root: string,
  word?: string
): Promise<Target> {
  const run = (...args: string[]) => io.git(["-C", root, ...args]);
  if (!word) {
    const name = await headBranch(io, root);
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
  const dirs = [root, ...(await submodules(io, root)).map(([d]) => d)];
  for (const dir of dirs) {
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
  const tree = (await Promise.all(dirs.map((d) => worktrees(io, d))))
    .flat()
    .find((w) => w.path === word || w.path.endsWith(`/${word}`));
  if (tree) {
    return { kind: "worktree", path: tree.path };
  }
  if ((await run("rev-parse", "-q", "--verify", `${word}^{commit}`)).trim()) {
    return { kind: "commit", rev: word };
  }
  throw new Error(`no branch, worktree or commit named ${word}`);
}
