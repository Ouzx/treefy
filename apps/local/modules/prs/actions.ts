import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  lstatSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";

import {
  headBranch,
  submodules,
  unshown,
  worktrees as listed,
} from "@treefy/core";
import type { Io } from "@treefy/core";

import { MAYBE, VIEWED_AT_ONCE } from "../../app/types";
import type {
  CheckoutPlan,
  CleanPlan,
  Method,
  Pr,
  PrGraph,
  Restacked,
  RestackPlan,
  RestackStep,
} from "../../app/types";
import { safe, worktrees } from "../../shared/data";
import { gitDo } from "../../shared/io";
import { held, METHODS, NoAnswer, shown } from "./prs";
import type { Gh } from "./prs";

/** Why an action on the PRs is refused, with the HTTP status that says so. */
export class Refusal extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const said = (e: unknown) => (e instanceof Error ? e.message : String(e));
/** Refuses an action on a PR in gh's words; one gh never answered may have been done, so it says that, never that it wasn't. */
const unsent = (number: number) => (e: unknown) => {
  throw new Refusal(
    502,
    e instanceof NoAnswer
      ? `${e.message}: ${MAYBE}, so look at #${number} on GitHub before you ask again`
      : said(e)
  );
};

const object = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);
/** A commit id as a request sends one: SHA-1's or SHA-256's, in full. */
const SHA = /^([0-9a-f]{40}|[0-9a-f]{64})$/;

/**
 * Turns on auto-merge for an open PR, with the method you confirmed, for the head you saw: GitHub merges it once its checks and
 * reviews allow, at once when they already do, and never a head that moved since. What gh said, else why it was refused.
 */
export async function merge(run: Gh, root: string, g: PrGraph, input: unknown) {
  const ok =
    object(input) &&
    Object.keys(input).sort().join(",") === "method,number,sha" &&
    Number.isInteger(input.number) &&
    (input.number as number) > 0 &&
    METHODS.includes(input.method as Method) &&
    typeof input.sha === "string" &&
    SHA.test(input.sha);
  if (!ok) {
    throw new Refusal(
      400,
      'send {"number": <the PR>, "method": "merge", "squash" or "rebase", "sha": <the head commit you saw>}'
    );
  }
  const { number, method, sha } = input as {
    number: number;
    method: Method;
    sha: string;
  };
  const p = g.prs.find((q) => q.number === number);
  if (!p) {
    throw new Refusal(404, `no PR #${number}`);
  }
  if (p.state !== "open") {
    throw new Refusal(
      409,
      `#${number} is ${p.state === "draft" ? "a draft" : p.state}: only an open PR merges`
    );
  }
  if (p.sha !== sha) {
    throw new Refusal(
      409,
      `#${number} has moved since you looked: read the PRs again`
    );
  }
  return (
    await run(
      [
        "pr",
        "merge",
        String(number),
        "--auto",
        `--${method}`,
        "--match-head-commit",
        sha,
      ],
      root
    ).catch(unsent(number))
  ).trim();
}

/** Why nothing was sent, as GitHub couldn't be read first: in gh's words. */
const unread = (e: unknown) => {
  throw new Refusal(502, said(e));
};

/**
 * A PR as GitHub has it now, read fresh as a verdict or Viewed is sent: its GraphQL id and its GitHub's host, once its head is the one
 * you reviewed, and all it shows there was in what you reviewed, which was compared with `base`; else refused. A push from another
 * machine moves its head, another branch to merge into, or that one rewritten, shows more with the same head, and nothing here fetches.
 * An older commit to compare with doesn't show all a newer one does: what came between and the PR undoes is in neither end (\`unshown\`).
 */
async function reviewedNow(
  { io, run, root }: { io: Io; run: Gh; root: string },
  { number, sha, base }: { number: number; sha: string; base?: string }
) {
  const now = await run(
    ["pr", "view", String(number), "--json", "id,headRefOid,baseRefName,url"],
    root
  )
    .then(
      (out) =>
        JSON.parse(out) as {
          id: string;
          headRefOid: string;
          baseRefName: string;
          url: string;
        }
    )
    .catch(unread);
  if (now.headRefOid !== sha) {
    throw new Refusal(
      409,
      `#${number} on GitHub isn't at the head you reviewed: ${String(now.headRefOid).slice(0, 7)} there, ${sha.slice(0, 7)} here. Fetch or push it, and review that first`
    );
  }
  const { hostname: host, pathname } = new URL(now.url);
  if (base) {
    // The commit GitHub compares it with, asked of it, as the branch it merges into may be another here
    const [owner, repo] = pathname.split("/").slice(1);
    const into = now.baseRefName.split("/").map(encodeURIComponent).join("/");
    const from = (
      await run(
        [
          "api",
          "--hostname",
          host,
          `repos/${owner}/${repo}/compare/${into}...${sha}?per_page=1`,
          "--jq",
          ".merge_base_commit.sha",
        ],
        root
      ).catch(unread)
    ).trim();
    const refuse = (why: string) => {
      throw new Refusal(
        409,
        `#${number} on GitHub isn't the change you reviewed: it merges into ${now.baseRefName} there and ${why}, and review that first`
      );
    };
    if (from !== base) {
      const more =
        SHA.test(from) &&
        (await unshown(io, root, { base, from, head: sha }).then(
          (path) => ({ path }),
          () => undefined
        ));
      if (!more) {
        refuse(
          `is compared with ${from.slice(0, 7) || "no commit"}, which can't be read here. Fetch`
        );
      } else if (more.path !== undefined) {
        refuse(`shows more than was here, as in ${more.path}. Refresh`);
      }
    }
  }
  return { id: now.id, host };
}

/** A mutation sent through `gh api graphql` to the GitHub a PR is on, which is no other one gh is signed in to, with its fields. */
const mutate = (
  run: Gh,
  root: string,
  number: number,
  host: string,
  fields: Record<string, string>
) =>
  run(
    [
      "api",
      "graphql",
      "--hostname",
      host,
      ...Object.entries(fields).flatMap(([k, v]) => ["-f", `${k}=${v}`]),
    ],
    root
  ).catch(unsent(number));

const REVIEWED =
  "mutation($id: ID!, $sha: GitObjectID!, $event: PullRequestReviewEvent!, $body: String) { addPullRequestReview(input: {pullRequestId: $id, commitOID: $sha, event: $event, body: $body}) { clientMutationId } }";

/**
 * Your verdict on a PR, sent to GitHub under your own name as gh is logged in: Approve, or Request changes with your words, which
 * GitHub needs: `gh pr review`'s own mutation, addPullRequestReview, and the commit it's said of, which that command can't be given
 * and would leave to be the newest: one pushed a moment before. An open PR only, at the head you reviewed (`sha`) and against the
 * commit you reviewed it against (`base`), GitHub's read fresh; GitHub's refusal comes back in gh's words. A review once sent stays there: taking a verdict back in treefy leaves it.
 */
export async function review(
  io: Io,
  run: Gh,
  root: string,
  g: PrGraph,
  input: unknown
) {
  const ok =
    object(input) &&
    Object.keys(input).every((k) =>
      ["number", "verdict", "body", "sha", "base"].includes(k)
    ) &&
    [input.sha, input.base].every(
      (x) => typeof x === "string" && SHA.test(x)
    ) &&
    Number.isInteger(input.number) &&
    (input.number as number) > 0 &&
    (input.verdict === "approve" ||
      (input.verdict === "changes" &&
        typeof input.body === "string" &&
        input.body.trim() !== "" &&
        input.body.length <= 65_536)) &&
    (input.verdict === "changes" || input.body === undefined);
  if (!ok) {
    throw new Refusal(
      400,
      'send {"number": <the PR>, "verdict": "approve", "sha": <the head you reviewed>, "base": <the commit it was compared with>}, or "changes" with "body": <your words, at most 65536 characters>'
    );
  }
  const { number, verdict, body, sha, base } = input as {
    number: number;
    verdict: "approve" | "changes";
    body?: string;
    sha: string;
    base: string;
  };
  const p = g.prs.find((q) => q.number === number);
  if (!p) {
    throw new Refusal(404, `no PR #${number}`);
  }
  if (p.state !== "open" && p.state !== "draft") {
    throw new Refusal(
      409,
      `#${number} is ${p.state}: only an open PR takes a review`
    );
  }
  const { id, host } = await reviewedNow(
    { io, run, root },
    { number, sha, base }
  );
  await mutate(run, root, number, host, {
    query: REVIEWED,
    id,
    sha,
    event: verdict === "approve" ? "APPROVE" : "REQUEST_CHANGES",
    ...(body !== undefined && { body }),
  });
  return { number, verdict };
}

/** One mutation for many files, its variables `p0`, `p1`, …: a path in the query itself could say more than a path. */
const VIEWED = (mark: boolean, paths: readonly string[]) =>
  `mutation($id: ID!${paths.map((_, i) => `, $p${i}: String!`).join("")}) {${paths
    .map(
      (_, i) =>
        ` f${i}: ${mark ? "markFileAsViewed" : "unmarkFileAsViewed"}(input: {pullRequestId: $id, path: $p${i}}) { clientMutationId }`
    )
    .join("")} }`;

/**
 * Files of a PR marked Viewed on GitHub, or not, as your own, as its page's checkbox does: the GraphQL mutations
 * markFileAsViewed and unmarkFileAsViewed, up to VIEWED_AT_ONCE in one `gh api graphql`, at the head you reviewed (`sha`), against the commit
 * you reviewed it against (`base`), GitHub's read fresh with the PR's id: three gh however many files, as a step checked whole is dozens. Viewed is the reviewer's own, so no one is told.
 */
export async function viewed(
  io: Io,
  run: Gh,
  root: string,
  g: PrGraph,
  input: unknown
) {
  // One file by its path, and no base, as a page opened before this server sends it
  const { path: alone, base, ...rest } = object(input) ? input : {};
  const asked = alone === undefined ? rest : { ...rest, paths: [alone] };
  const ok =
    object(asked) &&
    Object.keys(asked).sort().join(",") === "number,paths,sha,viewed" &&
    typeof asked.sha === "string" &&
    SHA.test(asked.sha) &&
    Number.isInteger(asked.number) &&
    (asked.number as number) > 0 &&
    Array.isArray(asked.paths) &&
    asked.paths.length > 0 &&
    asked.paths.length <= VIEWED_AT_ONCE &&
    asked.paths.every((p) => typeof p === "string" && safe(p)) &&
    typeof asked.viewed === "boolean" &&
    (base === undefined || (typeof base === "string" && SHA.test(base)));
  if (!ok) {
    throw new Refusal(
      400,
      `send {"number": <the PR>, "paths": [<files of the repo, at most ${VIEWED_AT_ONCE}>], "viewed": true or false, "sha": <the head you reviewed>, "base": <the commit it was compared with>}`
    );
  }
  const {
    number,
    paths,
    viewed: on,
    sha,
  } = asked as {
    number: number;
    paths: string[];
    viewed: boolean;
    sha: string;
  };
  if (!g.prs.some((q) => q.number === number)) {
    throw new Refusal(404, `no PR #${number}`);
  }
  const { id, host } = await reviewedNow(
    { io, run, root },
    { number, sha, base }
  );
  await mutate(run, root, number, host, {
    query: VIEWED(on, paths),
    id,
    ...Object.fromEntries(paths.map((p, i) => [`p${i}`, p])),
  });
  return { number, paths, viewed: on };
}

/** A folder the app shows, as git takes it: from the repo's own folder unless it's absolute. */
const full = (root: string, path: string) =>
  isAbsolute(path) ? path : join(root, path);
/** A branch here as git finds it, whole: a tag of the same name would be read first. */
const head = (branch: string) => `refs/heads/${branch}`;

/** A branch name as a request sends one: one git takes for a branch, as written; @{-1} and the like, which git would expand, aren't. */
async function branchName(io: Io, root: string, v: unknown) {
  if (typeof v !== "string" || !v || v.length > 250) {
    return undefined;
  }
  return (
    await io
      .git(["-C", root, "check-ref-format", "--branch", v])
      .catch(() => "")
  ).trim() === v
    ? v
    : undefined;
}

/**
 * The restack of a stack from `branch` up, once the branch it's on moved on: a rebase with --update-refs at each branch checked out
 * somewhere, at the top of each line and where lines part, from the bottom up; a branch with just one on it moves with the rebase
 * above it, as git moves any other branch that points into what moves, which the plan names. Only a branch here, stacked on another
 * branch here that moved on.
 */
export async function restackPlan(
  io: Io,
  root: string,
  g: PrGraph,
  branch: string
): Promise<RestackPlan> {
  const here = (p?: Pr) =>
    !!p?.tip &&
    // One from a fork may be under another name here
    p.entry === `branch:${p.head}` &&
    p.state !== "merged" &&
    p.state !== "closed";
  const me = g.prs.find((p) => p.head === branch && here(p));
  const under = g.prs.find((p) => p.id === me?.parent);
  if (!me || !under || !here(under)) {
    throw new Refusal(
      404,
      `${branch} is no branch here stacked on another branch here`
    );
  }
  // As git says now, not the graph kept, which an action a moment ago may have outdated
  if (
    Number(
      await io.git([
        "-C",
        root,
        "rev-list",
        "--count",
        `${head(branch)}..${head(under.head)}`,
      ])
    ) === 0
  ) {
    throw new Refusal(
      409,
      `${branch} already holds every commit of ${under.head}`
    );
  }
  // It and each live branch here stacked on it, up, parents first
  const chain = [me];
  for (let i = 0; i < chain.length; i++) {
    chain.push(
      ...g.prs.filter(
        (p) => p.parent === chain[i]!.id && here(p) && !chain.includes(p)
      )
    );
  }
  const out = await worktrees(io, root);
  const anchor = (p: Pr) =>
    out.has(p.head) || chain.filter((q) => q.parent === p.id).length !== 1;
  const refs = (
    await io.git([
      "-C",
      root,
      "for-each-ref",
      "--format=%(objectname) %(refname:lstrip=2)",
      "refs/heads",
    ])
  )
    .split("\n")
    .filter(Boolean)
    .map((l) => l.split(" "));
  const steps: RestackStep[] = [];
  for (const p of chain.filter(anchor)) {
    // Onto the nearest rebased below it, else the branch that moved on; what moves is what it holds past where it left that one
    let on = under.head;
    for (
      let q = chain.find((x) => x.id === p.parent);
      q;
      q = chain.find((x) => x.id === q!.parent)
    ) {
      if (anchor(q)) {
        on = q.head;
        break;
      }
    }
    // Where it met that one: the newest of its commits that one's tip held, as the graph reads reflogs, else where they part; so a
    // commit that one was made from or dropped stays this one's, as git's --fork-point wouldn't keep it
    const parted =
      (
        await io.git(["-C", root, "merge-base", head(on), head(p.head)])
      ).trim() || head(on);
    const theirs = new Set((await held(io, root, on)).commits);
    const from =
      (
        await io.git([
          "-C",
          root,
          "rev-list",
          "--first-parent",
          `${parted}..${head(p.head)}`,
        ])
      )
        .split("\n")
        .find((c) => theirs.has(c)) ?? parted;
    const moving = new Set(
      (await io.git(["-C", root, "rev-list", `${from}..${head(p.head)}`]))
        .split("\n")
        .filter(Boolean)
    );
    const moves = refs
      .filter(
        ([tip, name]) => name !== p.head && moving.has(tip!) && !out.has(name!)
      )
      .map(([, name]) => name!);
    steps.push({
      branch: p.head,
      on,
      from,
      ...(out.has(p.head) && { worktree: shown(root, out.get(p.head)!) }),
      moves,
    });
  }
  const dirty: string[] = [];
  for (const s of steps) {
    if (
      s.worktree &&
      (
        await io.git([
          "-C",
          full(root, s.worktree),
          "--no-optional-locks",
          "status",
          "--porcelain",
          "--untracked-files=normal",
        ])
      ).trim()
    ) {
      dirty.push(s.worktree);
    }
  }
  return { onto: under.head, steps, dirty };
}

/**
 * Your hooks for a git that treefy runs in another worktree, when core.hooksPath names their folder from the checkout's own top, as
 * `.githooks` or husky's `.husky/_`: that `path`, and `mine`, your main checkout's, as git would run the ones the branch there holds,
 * which its author wrote. None to say where the path is whole, or git's own hooks folder, which every worktree shares.
 */
async function yourHooks(io: Io, root: string) {
  const path = (
    await io
      .git(["-C", root, "config", "--type=path", "--get", "core.hooksPath"])
      .catch(() => "")
  ).trim();
  if (!path || isAbsolute(path)) {
    return undefined;
  }
  // A bare repo has no checkout of its own: the one you opened
  const bare = /^worktree .+\nbare$/m.test(
    await io.git(["-C", root, "worktree", "list", "--porcelain"])
  );
  const main = bare ? root : ((await listed(io, root))[0]?.path ?? root);
  return { path, mine: resolve(main, path) };
}

/**
 * Runs a restack's plan, a rebase a step, nothing pushed: the branches moved; else where it stopped, the rebase in progress aborted,
 * with the files that conflict, or what git said. A worktree with uncommitted changes refuses it before anything moves.
 */
export async function restack(
  io: Io,
  root: string,
  plan: RestackPlan
): Promise<Restacked> {
  if (plan.dirty.length) {
    throw new Refusal(
      409,
      `uncommitted changes in ${plan.dirty.join(", ")}: commit or stash them first`
    );
  }
  // A worktree whose folder is gone still holds its branch, till git forgets it
  await gitDo(["-C", root, "worktree", "prune"]);
  const yours = await yourHooks(io, root);
  // Where a worktree doesn't hold that folder, as husky's before an install, git runs none and yours would fail: none then, and none
  // the rebase itself brings in
  const hooks = (there = true) =>
    yours ? ["-c", `core.hooksPath=${there ? yours.mine : "/dev/null"}`] : [];
  const done: string[] = [];
  for (const s of plan.steps) {
    const box = s.worktree
      ? undefined
      : mkdtempSync(join(tmpdir(), "treefy-restack-"));
    const at = box ? join(box, "tree") : full(root, s.worktree!);
    const stop = (files: string[], error?: string) => ({
      done,
      stopped: { branch: s.branch, on: s.on, files, ...(error && { error }) },
    });
    const here = () => hooks(!yours || existsSync(join(at, yours.path)));
    try {
      if (box) {
        await gitDo([
          ...hooks(),
          "-C",
          root,
          "worktree",
          "add",
          "--quiet",
          at,
          s.branch,
        ]);
      }
      const failed = await gitDo([
        ...here(),
        "-C",
        at,
        "rebase",
        "--quiet",
        "--update-refs",
        "--onto",
        head(s.on),
        s.from,
      ]).then(() => "", said);
      const going = await Promise.all(
        ["rebase-merge", "rebase-apply"].map(async (d) =>
          existsSync(
            resolve(
              at,
              (await io.git(["-C", at, "rev-parse", "--git-path", d])).trim()
            )
          )
        )
      );
      if (going.some(Boolean)) {
        const files = (
          await io.git(["-C", at, "diff", "--name-only", "--diff-filter=U"])
        )
          .split("\n")
          .filter(Boolean);
        await gitDo([...here(), "-C", at, "rebase", "--abort"]);
        // Stopped with nothing in conflict, as by a commit git couldn't sign: git's words say why
        return stop(files, files.length ? undefined : failed);
      }
      if (failed) {
        return stop([], failed);
      }
      done.push(s.branch, ...s.moves);
    } catch (e) {
      return stop([], said(e));
    } finally {
      if (box) {
        await io
          .git(["-C", root, "worktree", "remove", "--force", at])
          .catch(() => {});
        rmSync(box, { recursive: true, force: true });
        await io.git(["-C", root, "worktree", "prune"]).catch(() => {});
      }
    }
  }
  return { done };
}

/** Why a branch holding `n` commits past the head GitHub merged stays. */
const unmerged = (n: number) =>
  `it has ${n === 1 ? "1 commit" : `${n} commits`} the merged PR doesn't`;

/** What an install, a build or a tool makes again, by its name or a folder's above it. */
const MADE =
  /^(node_modules|dist|build|out|target|coverage|vendor|venv|__pycache__|test-results|playwright-report|\.(next|nuxt|astro|output|turbo|cache|vite|venv|gradle|pytest_cache|svelte-kit|parcel-cache|DS_Store|eslintcache)|_|.*\.(log|tsbuildinfo|pyc))$/;

/**
 * What git ignores in a worktree and removes with it, that can't be had back: not what's made again, a link, or a file your own
 * checkout holds the same.
 */
async function losesIn(io: Io, root: string, at: string) {
  const ignored = (
    await io.git([
      "-C",
      at,
      "--no-optional-locks",
      "status",
      "--porcelain",
      "-z",
      "--untracked-files=normal",
      "--ignored=matching",
    ])
  )
    .split("\0")
    .flatMap((l) => (l.startsWith("!! ") ? [l.slice(3)] : []));
  return ignored.filter((path) => {
    if (path.split("/").some((p) => MADE.test(p))) {
      return false;
    }
    try {
      const s = lstatSync(join(at, path));
      return !(
        s.isSymbolicLink() ||
        (s.isFile() &&
          readFileSync(join(at, path)).equals(readFileSync(join(root, path))))
      );
    } catch {
      return true;
    }
  });
}

/**
 * The branches here whose PRs merged, each with its worktree, to delete; or `only` those. One is kept when other PRs merge into it
 * (a release PR from dev, a back-merge from main), an open PR still comes from it, your own checkout is on it, it holds a commit the
 * merged PR didn't, or its worktree has uncommitted changes, is locked, or has submodules checked out, as git removes neither. A
 * branch merged more than once goes by its newest PR.
 */
export async function cleanupPlan(
  io: Io,
  root: string,
  g: PrGraph,
  only?: string[]
): Promise<CleanPlan> {
  const out = await worktrees(io, root);
  const tips = new Map(
    (
      await io.git([
        "-C",
        root,
        "for-each-ref",
        "--format=%(refname:lstrip=2) %(objectname)",
        "refs/heads",
      ])
    )
      .split("\n")
      .filter(Boolean)
      .map((l) => l.split(" ") as [string, string])
  );
  const mine = await headBranch(io, root);
  const locked = new Set(
    (await io.git(["-C", root, "worktree", "list", "--porcelain"]))
      .split("\n\n")
      .flatMap((w) =>
        /^locked\b/m.test(w) ? [/^worktree (.+)$/m.exec(w)?.[1]] : []
      )
  );
  const plan: CleanPlan = { remove: [], kept: [] };
  const into = new Set(g.prs.map((q) => q.base));
  const newest = new Map(
    g.prs.flatMap((p) => (p.state === "merged" ? [[p.head, p] as const] : []))
  );
  for (const p of newest.values()) {
    const tip = tips.get(p.head);
    if (
      !p.number ||
      !tip ||
      p.head === g.base ||
      (only && !only.includes(p.head))
    ) {
      continue;
    }
    const keep = (why: string) =>
      plan.kept.push({ branch: p.head, pr: p.number!, why });
    // How many commits the branch here holds past the head GitHub merged; none known when that head isn't here
    const past = p.sha
      ? await io
          .git(["-C", root, "rev-list", "--count", `${p.sha}..${tip}`])
          .then(Number, () => -1)
      : -1;
    const at = out.get(p.head);
    if (into.has(p.head)) {
      keep("other PRs merge into it");
    } else if (
      g.prs.some(
        (q) => q.head === p.head && (q.state === "open" || q.state === "draft")
      )
    ) {
      keep("an open PR still comes from it");
    } else if (p.head === mine) {
      keep("your own checkout is on it");
    } else if (!p.sha) {
      keep("GitHub didn't say which head it merged");
    } else if (past < 0) {
      keep(
        `its merged head ${p.sha.slice(0, 6)} isn't here: fetch, then clean up`
      );
    } else if (past > 0) {
      keep(unmerged(past));
    } else if (
      at &&
      (
        await io.git([
          "-C",
          at,
          "--no-optional-locks",
          "status",
          "--porcelain",
          "--untracked-files=normal",
        ])
      ).trim()
    ) {
      keep(`uncommitted changes in ${shown(root, at)}`);
    } else if (at && locked.has(at)) {
      keep(`its worktree ${shown(root, at)} is locked`);
    } else if (at && (await submodules(io, at)).length) {
      keep(
        `submodules are checked out in its worktree ${shown(root, at)}, which git won't remove`
      );
    } else {
      const loses = at ? await losesIn(io, root, at) : [];
      plan.remove.push({
        branch: p.head,
        pr: p.number,
        ...(at && { worktree: shown(root, at) }),
        ...(loses.length && { loses }),
      });
    }
  }
  return plan;
}

/**
 * Runs a clean up's plan: each worktree removed, as git removes a clean one, then its branch deleted; nothing pushed. One git refuses
 * stays, the first of them given with git's words, and the others go on; so does one an agent committed to since the plan, looked at
 * again before its worktree goes and before the branch does, as git deletes a branch whatever it holds.
 */
export async function cleanup(
  io: Io,
  root: string,
  plan: CleanPlan,
  g: PrGraph
) {
  const removed: CleanPlan["remove"] = [];
  let stopped: { branch: string; error: string } | undefined;
  // A worktree whose folder is gone still holds its branch, till git forgets it
  await gitDo(["-C", root, "worktree", "prune"]);
  for (const x of plan.remove) {
    const head = g.prs.find((p) => p.number === x.pr)!.sha;
    const look = async () => {
      const since = Number(
        await io.git([
          "-C",
          root,
          "rev-list",
          "--count",
          `${head}..refs/heads/${x.branch}`,
        ])
      );
      if (since) {
        throw new Error(unmerged(since));
      }
    };
    try {
      await look();
      if (x.worktree) {
        // A new file never added counts as a change, whatever the setting: git would remove it with the folder
        await gitDo([
          "-C",
          root,
          "-c",
          "status.showUntrackedFiles=normal",
          "worktree",
          "remove",
          full(root, x.worktree),
        ]);
        await look();
      }
      await gitDo(["-C", root, "branch", "-D", x.branch]);
      removed.push(x);
    } catch (e) {
      stopped ??= { branch: x.branch, error: said(e) };
    }
  }
  return { removed, ...(stopped && { stopped }) };
}

/**
 * Where an open PR whose branch isn't here would be checked out: worktrees/wt-<repo>-pr-<n> in the repo's folder, on its branch;
 * and whether git there would need telling to ignore worktrees/.
 */
export async function checkoutPlan(
  io: Io,
  root: string,
  g: PrGraph,
  number: number
): Promise<CheckoutPlan> {
  const p = g.prs.find((q) => q.number === number);
  if (!p) {
    throw new Refusal(404, `no PR #${number}`);
  }
  if (p.state !== "open" && p.state !== "draft") {
    throw new Refusal(
      409,
      `#${number} is ${p.state}: only an open PR is checked out`
    );
  }
  if (p.entry) {
    throw new Refusal(
      409,
      `#${number}'s branch ${p.head} is here already: review it`
    );
  }
  const path = `worktrees/wt-${basename(root)}-pr-${number}`;
  if (existsSync(join(root, path))) {
    throw new Refusal(409, `${path} is there already`);
  }
  return {
    number,
    branch: p.head,
    path,
    ignore: !(await io.git(["-C", root, "check-ignore", path])).trim(),
  };
}

/** Checks a PR out as its plan says: worktrees/ ignored through the repo's own exclude file, then gh pr checkout into the worktree. */
export async function checkout(
  io: Io,
  run: Gh,
  root: string,
  plan: CheckoutPlan
) {
  const at = join(root, plan.path);
  mkdirSync(dirname(at), { recursive: true });
  if (plan.ignore) {
    const file = join(
      resolve(
        root,
        (await io.git(["-C", root, "rev-parse", "--git-common-dir"])).trim()
      ),
      "info",
      "exclude"
    );
    mkdirSync(dirname(file), { recursive: true });
    const text = existsSync(file) ? readFileSync(file, "utf-8") : "";
    appendFileSync(
      file,
      `${text && !text.endsWith("\n") ? "\n" : ""}/worktrees/\n`
    );
  }
  // git worktree add, which gh runs, takes yours in any case; a merge gh runs in the worktree after it wouldn't
  const yours = await yourHooks(io, root);
  await run(
    ["pr", "checkout", String(plan.number), "--worktree", at],
    root,
    undefined,
    yours && [["core.hooksPath", yours.mine]]
  ).catch((e: unknown) => {
    throw new Refusal(502, said(e));
  });
  const branch = (await headBranch(io, at)) ?? plan.branch;
  return { entry: `branch:${branch}`, path: plan.path };
}

/** The last action asked of each repo: the next waits for it, so two at once can't undo each other's rebase. Viewed has a line of its own there, as it touches nothing here: no merge or verdict waits on it. */
const lanes = new Map<string, Promise<unknown>>();

/**
 * An action on the PRs as a request sends it, its input checked whole, one at a time per repo. A restack, a clean up and a checkout
 * run in two asks: {"dry": true} says what it would change and gives a tag, then {"tag": …} runs it only while it would change
 * exactly that.
 */
export function act(
  io: Io,
  run: Gh,
  root: string,
  g: PrGraph,
  action: string,
  input: unknown
): Promise<object> {
  const lane = action === "viewed" ? `${root}\0viewed` : root;
  const next = (lanes.get(lane) ?? Promise.resolve()).then(() =>
    actNow(io, run, root, g, action, input)
  );
  lanes.set(
    lane,
    next.catch(() => {})
  );
  return next;
}

async function actNow(
  io: Io,
  run: Gh,
  root: string,
  g: PrGraph,
  action: string,
  input: unknown
): Promise<object> {
  if (action === "merge") {
    return { said: await merge(run, root, g, input) };
  }
  if (action === "review") {
    return review(io, run, root, g, input);
  }
  if (action === "viewed") {
    return viewed(io, run, root, g, input);
  }
  const fields = {
    restack: ["branch", "dry", "tag"],
    cleanup: ["only", "dry", "tag"],
    checkout: ["number", "dry", "tag"],
  }[action];
  if (!fields) {
    throw new Refusal(404, `no action ${action}`);
  }
  if (
    !object(input) ||
    Object.keys(input).some((k) => !fields.includes(k)) ||
    (input.dry !== true &&
      (input.dry !== undefined || typeof input.tag !== "string"))
  ) {
    throw new Refusal(
      400,
      `send {${{ restack: '"branch": <its name>, ', cleanup: '"only"?: [<branch names>], ', checkout: '"number": <the PR>, ' }[action]}"dry": true} to see what it would change, then the same with "tag": <its tag> to do it`
    );
  }
  let plan: RestackPlan | CleanPlan | CheckoutPlan;
  if (action === "restack") {
    const branch = await branchName(io, root, input.branch);
    if (!branch) {
      throw new Refusal(400, "branch is a branch name, as git takes one");
    }
    plan = await restackPlan(io, root, g, branch);
  } else if (action === "cleanup") {
    const only =
      input.only === undefined
        ? undefined
        : Array.isArray(input.only) && input.only.length <= 100
          ? await Promise.all(input.only.map((b) => branchName(io, root, b)))
          : [undefined];
    if (only?.some((b) => !b)) {
      throw new Refusal(
        400,
        "only is a list of at most 100 branch names, as git takes them"
      );
    }
    plan = await cleanupPlan(io, root, g, only as string[] | undefined);
  } else {
    if (!Number.isInteger(input.number) || (input.number as number) < 1) {
      throw new Refusal(400, "number is a PR number");
    }
    plan = await checkoutPlan(io, root, g, input.number as number);
  }
  const tag = createHash("sha256")
    .update(JSON.stringify(plan))
    .digest("base64url")
    .slice(0, 16);
  if (input.dry === true) {
    return { plan, tag };
  }
  if (input.tag !== tag) {
    throw new Refusal(
      409,
      "what it would change has changed since you looked: look again"
    );
  }
  if (action === "restack") {
    return restack(io, root, plan as RestackPlan);
  }
  return action === "cleanup"
    ? cleanup(io, root, plan as CleanPlan, g)
    : checkout(io, run, root, plan as CheckoutPlan);
}
