import type { Io } from "../git";
import { nameOf } from "./paths";
import type { Target } from "./types";

/** Git's empty tree, by its id in SHA-1 and in SHA-256: the base of a first commit. */
export const EMPTY = [
  "4b825dc642cb6eb9a060e54bf8d69288fbee4904",
  "6ef19b41225c5369f1c104d45d8d85efa9b057b53b14b4b9b939dd74decc5321",
];
export const isEmpty = (base: string) => EMPTY.includes(base);
/** The empty tree as a repo names it, in its own kind of id. */
export const emptyTree = async (io: Pick<Io, "git">, dir: string) =>
  (await io.git(["-C", dir, "hash-object", "-t", "tree", "/dev/null"])).trim();

export const z = (out: string) => out.split("\0").filter(Boolean);

/**
 * An `Io` that asks git each thing once, for a run that writes nothing in between: a review's parts ask the same of the refs, the
 * worktrees and the merge bases, and the reviews of a change's repos do again.
 */
export function once(io: Io): Io {
  const asked = new Map<string, Promise<string>>();
  return {
    ...io,
    git: (args) => {
      const key = args.join("\0");
      const out = asked.get(key) ?? io.git(args);
      asked.set(key, out);
      return out;
    },
  };
}

/** How many repos, or worktrees, are read side by side. */
export const SIDE = 4;
/** An `Io` that runs at most eight gits at once, the next ones in their turn: what reads repos side by side, and each one's branches, would start as many as they multiply to, more than a laptop has cores. */
export function atMost(io: Io, most = 8): Io {
  const waiting: (() => void)[] = [];
  let on = 0;
  return {
    ...io,
    git: async (args) => {
      if (on < most) {
        on++;
      } else {
        await new Promise<void>((go) => waiting.push(go));
      }
      try {
        return await io.git(args);
      } finally {
        // Its place goes to the one waiting longest
        const next = waiting.shift();
        if (next) {
          next();
        } else {
          on--;
        }
      }
    },
  };
}
/** Runs `fn` on each item, at most `n` at once, the results in the items' order. */
export async function each<T, R>(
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

/** The paths a .gitmodules names, read line by line: one in conflict, which git can't read, names both sides'. */
export const modulesIn = (text = "") =>
  text.split("\n").flatMap((line) => {
    const path = /^\s*path\s*=(.*)$/i.exec(line)?.[1]?.trim();
    return path?.startsWith('"')
      ? [path.slice(1, path.lastIndexOf('"')).replaceAll(/\\(.)/g, "$1")]
      : path
        ? [path]
        : [];
  });
const namedIn = async (io: Pick<Io, "read">, dir: string) =>
  modulesIn(await io.read(dir, ".gitmodules"));

/** Those of the paths named that the repo's index holds as repos of their own, each once, as a conflict holds one several times. */
const gitlinks = async (
  io: Pick<Io, "git">,
  dir: string,
  named: string[],
  ...options: string[]
) => [
  ...new Set(
    z(
      await io.git([
        "-C",
        dir,
        "--literal-pathspecs",
        ...options,
        "ls-files",
        "-s",
        "-z",
        "--",
        ".gitmodules",
        ...named,
      ])
    ).flatMap((l) => {
      const path = l.slice(l.indexOf("\t") + 1);
      return l.startsWith("160000 ") && named.includes(path) ? [path] : [];
    })
  ),
];

/**
 * The repo's submodules checked out, nested ones included: each folder, and its path with a slash. Read from .gitmodules and the
 * index, never by `git submodule status`, which stops at the first it can't read (a repo added with no mapping, a .gitmodules in
 * conflict, a git folder gone) and starts a dozen processes; a repo with no .gitmodules is asked nothing.
 */
export async function submodules(
  io: Pick<Io, "git" | "read">,
  root: string
): Promise<[string, string][]> {
  const out: [string, string][] = [];
  const below = async (prefix: string, links: string[]) => {
    const found = await each(links, 8, async (path) => {
      const dir = `${root}/${prefix}${path}`;
      // With its own .git named, one not checked out, or whose git folder is gone, fails, where git would read the repo around it
      return gitlinks(io, dir, await namedIn(io, dir), "--git-dir=.git").catch(
        () => undefined
      );
    });
    for (const [i, path] of links.entries()) {
      const inner = found[i];
      if (inner) {
        out.push([`${root}/${prefix}${path}`, `${prefix}${path}/`]);
        await below(`${prefix}${path}/`, inner);
      }
    }
  };
  const named = await namedIn(io, root);
  if (named.length) {
    await below("", await gitlinks(io, root, named));
  }
  return out;
}

/** The integration branch's refs: origin's default branch and its local copy; main or master when origin names none, or one that is gone. */
export async function integration(io: Io, dir: string): Promise<string[]> {
  const pair = (n: string) => [`refs/heads/${n}`, `refs/remotes/origin/${n}`];
  /** The refs here among these, each with the one it stands for, in one ask. */
  const here = async (names: string[]) =>
    new Map(
      (
        await io.git([
          "-C",
          dir,
          "for-each-ref",
          "--format=%(refname) %(symref)",
          ...names,
        ])
      )
        .split("\n")
        .map((l) => l.split(" ") as [string, string])
    );
  const usual = [...pair("main"), ...pair("master")];
  const HEAD = "refs/remotes/origin/HEAD";
  let found = await here([HEAD, ...usual]);
  // Git lists no ref that stands for one that is gone
  const remote = found.get(HEAD)?.replace(/^refs\/remotes\/origin\//, "");
  if (remote && !usual.includes(`refs/heads/${remote}`)) {
    found = await here(pair(remote));
  }
  return (remote ? pair(remote) : usual).filter((r) => found.has(r));
}

/**
 * Whether a commit with no base truly has none, so it reads against the empty tree. Rejects where the clone only lacks it, a shallow
 * one or one that fetched no integration branch (`main` false), with the command that fetches it: the whole repo would read as new,
 * each file explained by its own node, and no flag would say so. Once that ran neither holds, so no one is sent round.
 */
export async function rootless(io: Io, dir: string, main = true) {
  const run = (...args: string[]) => io.git(["-C", dir, ...args]);
  const [shallow, origin] = await Promise.all([
    run("rev-parse", "--is-shallow-repository").then(
      (out) => out.trim() === "true"
    ),
    run("for-each-ref", "--count=1", "refs/remotes/origin"),
  ]);
  if (!shallow && (main || !origin)) {
    return;
  }
  const named = origin && !main;
  const steps = [
    ...(origin ? ['git remote set-branches origin "*"'] : []),
    `git fetch${shallow ? " --unshallow" : ""}${origin ? " origin" : ""}`,
    ...(named ? ["git remote set-head origin --auto"] : []),
  ];
  throw new Error(
    `the clone in ${dir} lacks the commit this change started from, so the whole repo would read as new. Run there, then ask again${
      named
        ? ", with origin's default branch in place of --auto where git can't tell it"
        : ""
    }: ${steps.join(" && ")}`
  );
}

/** Where a branch left the integration branch: the newest commit it shares with it, or the empty tree; rejects as `rootless` does. */
export async function baseOf(
  io: Io,
  dir: string,
  head: string,
  refs?: string[]
): Promise<string> {
  const from = refs ?? (await integration(io, dir));
  const base =
    from.length &&
    (await io.git(["-C", dir, "merge-base", head, ...from])).trim();
  if (!base) {
    await rootless(io, dir, from.length > 0);
  }
  return base || emptyTree(io, dir);
}

/** A repo's worktrees: each one's folder, head and branch. */
export async function worktrees(io: Io, dir: string) {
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
  // the folder's core.worktree leads. Run in that folder, --git-dir says "." on every git; --is-inside-git-dir says false on 2.43
  const main = list[0];
  if (main) {
    const [gitDir, top] = (
      await io
        .git(["-C", main.path, "rev-parse", "--git-dir", "--show-toplevel"])
        .catch(() => "")
    )
      .trim()
      .split("\n");
    if (gitDir === "." && top) {
      main.path = top;
    }
  }
  return list;
}

/**
 * The names a repo goes by, which its own links may start with as a path from a workspace around it (`[[shop/docs/pay]]` in shop):
 * its top folder's, and its main worktree's, when the review runs in another worktree.
 */
export async function selfOf(io: Io, root: string) {
  const main = (await worktrees(io, root).catch(() => []))[0]?.path ?? root;
  return [...new Set([nameOf(root), nameOf(main)])];
}

/**
 * What a git command says that looks into the submodules checked out, as status does. Where git stops at one whose git folder is
 * gone, it's run again looking into none: what they hold uncommitted is left out, not the whole answer.
 */
export const lookingIn = (run: (...more: string[]) => Promise<string>) =>
  run().catch(() => run("--ignore-submodules=dirty"));

/** What a worktree changed and hasn't committed, untracked files included, each led by git's two letters for it, in the index and past it. */
export async function statusOf(io: Io, dir: string) {
  return z(
    await lookingIn((...more) =>
      io.git([
        "-C",
        dir,
        "--no-optional-locks",
        "status",
        "--porcelain=v1",
        "-z",
        "--no-renames",
        "--untracked-files=all",
        ...more,
      ])
    )
  ).map((e) => [e.slice(0, 2), e.slice(3)] as const);
}
/** The paths of those. */
export const uncommitted = async (io: Io, dir: string) =>
  (await statusOf(io, dir)).map(([, path]) => path);

/** The files a version holds: a commit's tree, or the working tree's files ('' as `rev`), deleted ones left out. */
export async function filesAt(io: Io, dir: string, rev: string) {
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

/**
 * Files as commits hold them, each asked by its name, `<commit>:<path>`: the ones asked for in one go are read by one git (`Io.texts`),
 * so whoever needs many asks for them all, then waits. Undefined for one that isn't there.
 */
export function texts(io: Io, dir: string) {
  let asked: {
    name: string;
    done: (text: string | undefined) => void;
    failed: (e: unknown) => void;
  }[] = [];
  const read = async (names: string[]) => {
    if (io.texts) {
      return io.texts(dir, names);
    }
    const out: (string | undefined)[] = [];
    for (const name of names) {
      out.push(await io.git(["-C", dir, "show", name]).catch(() => undefined));
    }
    return out;
  };
  return (name: string) =>
    new Promise<string | undefined>((done, failed) => {
      if (!asked.length) {
        // Once whoever asks now has asked for all it needs
        void Promise.resolve().then(() => {
          const all = asked;
          asked = [];
          read(all.map((x) => x.name)).then(
            (out) => {
              for (const [i, x] of all.entries()) {
                x.done(out[i]);
              }
            },
            (e: unknown) => {
              for (const x of all) {
                x.failed(e);
              }
            }
          );
        });
      }
      asked.push({ name, done, failed });
    });
}

/** The branch checked out in a folder, none when detached: its own name, where git's --short says heads/<name> once a tag has it too. */
export const headBranch = async (io: Pick<Io, "git">, dir: string) =>
  (await io.git(["-C", dir, "symbolic-ref", "-q", "HEAD"]))
    .trim()
    .replace(/^refs\/heads\//, "") || undefined;

/** The branch a review is on: a branch's, or the one a worktree has checked out; none for a commit's or a detached worktree's. */
export const branchOf = (io: Io, target: Target) =>
  target.kind === "branch"
    ? Promise.resolve<string | undefined>(target.name)
    : target.kind === "worktree"
      ? headBranch(io, target.path).catch(() => undefined)
      : Promise.resolve(undefined);

/** Where a linked repo is read for a review on a branch: its worktree with that branch checked out, when it has one, else its folder. */
export const linkedDir = async (io: Io, folder: string, branch?: string) =>
  branch
    ? ((await worktrees(io, folder).catch(() => [])).find(
        (w) => w.branch === branch
      )?.path ?? folder)
    : folder;

/** The tree docs a version holds, by path: Markdown files with a branch in them, read and kept when they parse. `rev` '' is the working tree. */
export async function docPaths(
  io: Io,
  dir: string,
  rev: string
): Promise<string[]> {
  const grep = [
    "-C",
    dir,
    "grep",
    // Each submodule's docs are its own review's to find; and with submodule.recurse in your config, git refuses --untracked
    "--no-recurse-submodules",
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
