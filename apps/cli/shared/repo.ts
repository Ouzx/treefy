import { execFile, execFileSync, spawnSync } from "node:child_process";
import type { ExecFileException } from "node:child_process";
import { existsSync, lstatSync, realpathSync } from "node:fs";
import { dirname, isAbsolute, join, relative, resolve } from "node:path";

import {
  CONTINUED,
  each,
  headBranch,
  nodeIn,
  plural,
  submodules,
  targetOf,
  uncommitted,
} from "@treefy/core";
import type { Bodies, Review, Target } from "@treefy/core";
import { CONFIG, io, isIn } from "@treefy/local/shared/io";
import { linkedRepos } from "@treefy/local/shared/links";
import { home, named } from "@treefy/local/shared/notes";

// What the verbs share: the repo around a folder, and the change a word names in it

export const git = (...args: string[]) =>
  execFileSync("git", [...CONFIG, ...args], {
    encoding: "utf-8",
    maxBuffer: Infinity,
  });

/**
 * Drops the repo git names to what it runs, a hook, an alias or rebase --exec. In a worktree it names it by its whole path, and git
 * would then read every other repo treefy asks of, a submodule or another worktree, as that one; the folder treefy runs in says it.
 */
export function leaveHook() {
  for (const k of ["GIT_DIR", "GIT_INDEX_FILE", "GIT_WORK_TREE"]) {
    delete process.env[k];
  }
}

/** The repo's top folder around a folder; what git says of none, in one line. */
export function topOf(dir: string) {
  const ran = spawnSync("git", ["-C", dir, "rev-parse", "--show-toplevel"], {
    encoding: "utf-8",
  });
  const said = ran.stderr ?? "";
  if (ran.status === 0) {
    process.stderr.write(said);
    return ran.stdout.trim();
  }
  throw new Error(
    /not a git repository|cannot change to/.test(said)
      ? `no git repo at ${resolve(dir)}`
      : said.trim() || String(ran.error)
  );
}

/** The branch a folder has checked out, if any. */
export const branchAt = (dir: string) =>
  headBranch(io, dir).catch(() => undefined);

/** The Claude session that runs this, when one does: a task's line keeps it, so the notes on it find the agent that wrote the change. */
export const sessionHere = () => process.env.CLAUDE_CODE_SESSION_ID;

/** A path, or its nearest folder that is there. */
export function there(path: string) {
  let at = resolve(path);
  while (!lstatSync(at, { throwIfNoEntry: false })) {
    at = dirname(at);
  }
  return at;
}

/**
 * Whether a path to write is inside the repo at `root` by its real path, as io's `inside` reads: the path or its nearest folder
 * that is there, links resolved, so a link the repo commits can't lead a write out of it; a link that leads nowhere is outside.
 */
export function inRepo(root: string, path: string) {
  try {
    return isIn(realpathSync(root), realpathSync(there(path)));
  } catch {
    return false;
  }
}

/**
 * A path from the repo's top, as git writes one. git gives the top by its real path, so a path typed through a link to the repo, or to
 * a folder around it, is read by where its folder really is; the file keeps its own name, as git names a link it holds by the link's.
 */
export function fromTop(top: string, path: string) {
  const from = (p: string) => relative(top, p).replaceAll("\\", "/");
  const typed = from(path);
  if (!(typed.startsWith("../") || isAbsolute(typed))) {
    return typed;
  }
  const at = there(dirname(resolve(path)));
  try {
    return from(join(realpathSync(at), relative(at, resolve(path))));
  } catch {
    return typed;
  }
}

/** Where the repo at `top` is in the workspace at `root`, by its path there, a worktree of one as the repo it's of; "" for its own. */
export async function pathIn(root: string, top: string) {
  const folder = async (dir: string) =>
    (
      await io
        .git([
          "-C",
          dir,
          "rev-parse",
          "--path-format=absolute",
          "--git-common-dir",
        ])
        .catch(() => "")
    ).trim();
  const mine = await folder(top);
  for (const [dir, prefix] of await submodules(io, root)) {
    if ((await folder(dir)) === mine) {
      return prefix.slice(0, -1);
    }
  }
  return "";
}

/**
 * A file, a doc's or code's, from its path as a command takes it: from the folder it runs in, else from the repo's top, else, as a flag
 * or a tour names it, from the workspace's. One that is nowhere is where it was typed. `top` is the repo's around the folder.
 */
export async function pathAt(dir: string, path: string, top = topOf(dir)) {
  const typed = resolve(dir, path);
  if (existsSync(typed) || existsSync(resolve(top, path))) {
    return existsSync(typed) ? typed : resolve(top, path);
  }
  const inner = await pathIn((await home(io, dir)).root, top);
  const own = resolve(top, path.slice(inner.length + 1));
  return inner && path.startsWith(`${inner}/`) && existsSync(own) ? own : typed;
}

/**
 * Where a new doc goes by its path as a command takes it: from the folder it runs in, or as the workspace names it, which a folder here
 * of that name takes first. One that takes another's place goes from where that one's path was read (`from`: its word, and its file).
 */
export async function newAt(
  dir: string,
  path: string,
  from?: { word: string; path: string }
) {
  const typed = resolve(dir, path);
  const top = topOf(dir);
  if (from) {
    const its = fromTop(top, from.path);
    if (resolve(dir, from.word) === from.path || !from.word.endsWith(its)) {
      return typed;
    }
    // From the top, or the workspace's: what its word has before the path from the top
    const before = from.word.slice(0, -its.length);
    return resolve(
      top,
      path.startsWith(before) ? path.slice(before.length) : path
    );
  }
  const inner = await pathIn((await home(io, dir)).root, top);
  return inner &&
    path.startsWith(`${inner}/`) &&
    !existsSync(resolve(dir, inner))
    ? resolve(top, path.slice(inner.length + 1))
    : typed;
}

/** A node from its name, `<doc>#<label>`: its doc's file, and the label. */
export async function nodeAt(dir: string, word: string) {
  const { doc, node } = nodeIn(word);
  return { path: await pathAt(dir, doc), node };
}

/** A word for what to review: a path to a worktree starts with . or /; any other word is a name. */
export const folder = (word?: string, from = ".") =>
  word && /^[./]/.test(word) ? resolve(from, word).replaceAll("\\", "/") : word;

/** A word for a review, its notes and its tour: a path to a worktree (it starts with . or /), any submodule's included, else a name; after `worktree:` too, a path is from the folder it's said in. */
export const entryWord = (word: string, from = ".") => {
  const path = word.replace(/^worktree:/, "");
  return /^[./]/.test(path) ? `worktree:${folder(path, from)}` : word;
};

/** A worktree a word names by its path or folder, read as treefy run in it reads it: its branch once it has commits of its own. worktree:<path> keeps its uncommitted changes. */
const asRun = async (t: Target, word?: string) =>
  t.kind === "worktree" && word && !word.startsWith("worktree:")
    ? targetOf(io, t.path)
    : t;

/** What a word names in the repo at `top`, a path from the folder `from`: a worktree as treefy run in it reads it. */
export const targetIn = async (top: string, word?: string, from = ".") =>
  asRun(await targetOf(io, top, word && entryWord(word, from)), word);

/** What a review of the branch here, in the repo at `top`, leaves out: the files not committed yet. None where a word named the change. */
export const notRead = async (top: string, target: Target, word?: string) =>
  word || target.kind !== "branch" ? [] : uncommitted(io, top);
/** That in a line, with the command that reads them; none where nothing is left out. */
export const notYet = (left: readonly unknown[], command: string) =>
  left.length
    ? `Not read: ${plural(left.length, "file")} here not committed yet. treefy ${command} worktree:. reads what isn't.\n`
    : "";

/**
 * The home around a folder, its store, the repo's top there, and the change a word names for its notes and tours; with none, the one treefy review reads. A
 * branch or a worktree is any the home has; a commit is the one the checkout around the folder has, so HEAD in a worktree is its own.
 */
export async function changeAt(dir: string, word?: string) {
  const { root, store } = await home(io, dir);
  const top = topOf(dir);
  if (!word) {
    return { root, store, top, target: await targetOf(io, top) };
  }
  const entry = entryWord(word, dir);
  const found = await targetOf(io, root, entry).catch(() => undefined);
  if (found && found.kind !== "commit") {
    return { root, store, top, target: await asRun(found, word) };
  }
  const target = await named(io, top, entry);
  // The home's review reads its own commits: a submodule's it doesn't have, and its own of that name would be another change
  for (const rev of target.kind === "commit"
    ? [target.rev, target.from ?? target.rev]
    : []) {
    const has = await io
      .git(["-C", root, "rev-parse", "-q", "--verify", `${rev}^{commit}`])
      .catch(() => "");
    if (!has.trim()) {
      throw new Error(
        `${word} here is a commit ${root} doesn't have: name its branch`
      );
    }
  }
  return { root, store, top, target };
}

/** The repos linked to the project around a folder, by name: a link whose first folder is one's name resolves there. */
export const linkedAt = async (dir: string) =>
  linkedRepos((await home(io, dir)).store);

/** What gh says where there is no PR to read: the branch has none, or no remote here is one it knows. */
const NONE = /no pull requests found|no git remotes|none of the git remotes/i;

/**
 * A branch's open PR, as gh reads it from GitHub: the branch it merges into, its URL, the commit its head is at there, its body, and what shows its flows (ADR-128): the
 * body, then each comment they continue in; none without gh, GitHub or an open PR of that very branch, as gh takes a branch named
 * `412` for the PR of that number. A repo on GitHub, your company's own too, whose PR gh couldn't read has gh's words given to `unread`,
 * or that it said none: it may have one.
 */
export async function prOf(
  top: string,
  branch: string,
  unread?: (why: string) => void
) {
  const { failed, stdout, stderr } = await new Promise<{
    failed: ExecFileException | null;
    stdout: string;
    stderr: string;
  }>((done) =>
    execFile(
      "gh",
      [
        "pr",
        "view",
        branch,
        "--json",
        "baseRefName,body,comments,headRefName,headRefOid,state,url",
      ],
      { cwd: top, encoding: "utf-8", maxBuffer: Infinity },
      (e, stdout, stderr) => done({ failed: e, stdout, stderr })
    )
  );
  if (failed) {
    const [said] = stderr.trim().split("\n");
    const why =
      said || `nothing, and ended with ${failed.code ?? failed.signal}`;
    if (
      failed.code !== "ENOENT" &&
      !NONE.test(why) &&
      /github\.|\.ghe\.com/.test(git("-C", top, "remote", "-v"))
    ) {
      unread?.(why);
    }
    return undefined;
  }
  const pr = JSON.parse(stdout) as {
    baseRefName: string;
    body: string;
    comments: { body: string }[];
    headRefName: string;
    headRefOid?: string;
    state: string;
    url: string;
  };
  const lf = (x: string) => x.replaceAll("\r\n", "\n");
  return pr.state === "OPEN" && pr.headRefName === branch
    ? {
        base: pr.baseRefName,
        url: pr.url,
        head: pr.headRefOid,
        body: lf(pr.body),
        texts: [
          pr.body,
          ...pr.comments
            .map((c) => c.body)
            .filter((x) => x.startsWith(CONTINUED)),
        ].map(lf),
      }
    : undefined;
}

/** Each repo's open PR for a branch, by the repo's path in the workspace at `root` (`prOf`), GitHub asked of six at once; none with no branch. Why gh couldn't read one goes in `unread`, by the same path. */
export const prsOf = async (
  root: string,
  repos: readonly { path: string }[],
  branch?: string,
  unread?: Map<string, string>
) =>
  new Map(
    await each([...repos], 6, async ({ path }) => {
      const pr = branch
        ? await prOf(join(root, path), branch, (why) => unread?.set(path, why))
        : undefined;
      return [path, pr] as const;
    })
  );

/** The open PRs of the branch a change is of (`of`, its piece of work), each by its repo's path in the review. */
export const prsFor = (
  top: string,
  { repos }: Pick<Review, "repos">,
  of: string
) =>
  prsOf(
    top,
    repos,
    of.startsWith("branch:") ? of.slice("branch:".length) : undefined
  );
/** What those PRs' bodies say, by repo. */
export const bodiesOf = (
  prs: ReadonlyMap<string, { body: string } | undefined>
): Bodies =>
  Object.fromEntries([...prs].flatMap(([p, x]) => (x ? [[p, x.body]] : [])));

/** The repos of a workspace with an open PR of their own, by path, each that PR's URL: their flows are shown there, not in the workspace's (packages/core/src/body.ts#parts). */
export const elsewhereOf = (
  prs: ReadonlyMap<string, { url: string } | undefined>
) =>
  Object.fromEntries(
    [...prs].flatMap(([path, pr]) => (path && pr ? [[path, pr.url]] : []))
  );
