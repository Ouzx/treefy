import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import {
  appendFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, isAbsolute, join, resolve } from "node:path";

import type { Io } from "@treefy/core";

import { holds } from "./app/lib/inbox";
import type {
  CheckoutPlan,
  Checks,
  CleanPlan,
  Method,
  Pr,
  PrGraph,
  Restacked,
  RestackPlan,
  RestackStep,
} from "./app/types";
import { emojify } from "./emoji";

/**
 * Runs the GitHub CLI in a folder, its arguments as a list, never through a shell: what it prints. It rejects with what gh said when it
 * fails: not installed, signed out, a repo GitHub doesn't know, or a refusal.
 */
export type Gh = (args: string[], cwd: string) => Promise<string>;

export const gh: Gh = (args, cwd) =>
  new Promise((resolve, reject) =>
    execFile(
      "gh",
      args,
      { cwd, encoding: "utf-8", maxBuffer: Infinity },
      (e, out, err) =>
        e
          ? reject(
              new Error(err.trim() || `gh ${args.slice(0, 2).join(" ")} failed`)
            )
          : resolve(out)
    )
  );

/** A check as gh lists it: a check run (its status, then its conclusion) or a commit status (its state). */
interface GhCheck {
  name?: string;
  context?: string;
  status?: string;
  conclusion?: string | null;
  state?: string;
  detailsUrl?: string | null;
  targetUrl?: string | null;
}

interface GhPr {
  number: number;
  title: string;
  state: "OPEN" | "CLOSED" | "MERGED";
  isDraft: boolean;
  baseRefName: string;
  headRefName: string;
  author?: { login: string } | null;
  createdAt: string;
  mergedAt?: string | null;
  closedAt?: string | null;
  url: string;
  additions: number;
  deletions: number;
  files?: { path: string }[] | null;
  body?: string | null;
  statusCheckRollup?: GhCheck[] | null;
  reviewDecision?: string | null;
  mergeable?: string | null;
  mergeStateStatus?: string | null;
  updatedAt?: string | null;
  headRefOid?: string | null;
  autoMergeRequest?: { mergeMethod?: string } | null;
  isCrossRepository?: boolean;
}

const FIELDS =
  "number,title,state,isDraft,baseRefName,headRefName,author,createdAt,mergedAt,closedAt,url,additions,deletions,files,body,statusCheckRollup,reviewDecision,mergeable,mergeStateStatus,updatedAt,headRefOid,autoMergeRequest,isCrossRepository";
const METHODS: Method[] = ["merge", "squash", "rebase"];

/** How the repo merges a PR, as GitHub's own button picks it: the one you used last when the repo still allows it, else the first it allows. */
async function methodOf(run: Gh, root: string): Promise<Method | undefined> {
  try {
    const r = JSON.parse(
      await run(
        [
          "repo",
          "view",
          "--json",
          "viewerDefaultMergeMethod,mergeCommitAllowed,squashMergeAllowed,rebaseMergeAllowed",
        ],
        root
      )
    );
    const allowed = METHODS.filter(
      (m) =>
        r[
          {
            merge: "mergeCommitAllowed",
            squash: "squashMergeAllowed",
            rebase: "rebaseMergeAllowed",
          }[m]
        ] === true
    );
    const mine = String(
      r.viewerDefaultMergeMethod ?? ""
    ).toLowerCase() as Method;
    return allowed.includes(mine) ? mine : allowed[0];
  } catch {
    return undefined;
  }
}

const FAILED = new Set([
  "FAILURE",
  "ERROR",
  "CANCELLED",
  "TIMED_OUT",
  "ACTION_REQUIRED",
  "STARTUP_FAILURE",
]);
const PASSED = new Set(["SUCCESS", "NEUTRAL", "SKIPPED"]);

/** The checks rolled up: a run's conclusion once it completed, a status's state; a link only to a web page, since anyone's CI writes it. */
function checksOf(list: GhCheck[] | null | undefined): Checks | undefined {
  if (!list?.length) {
    return undefined;
  }
  const c: Checks = {
    state: "pass",
    pass: 0,
    fail: 0,
    pending: 0,
    failing: [],
  };
  for (const x of list) {
    const word =
      x.state ?? (x.status === "COMPLETED" ? (x.conclusion ?? "") : "");
    const url = x.detailsUrl || x.targetUrl;
    if (FAILED.has(word)) {
      c.failing.push({
        name: x.name ?? x.context ?? "a check",
        ...(url && /^https?:\/\//i.test(url) && { url }),
      });
    }
    c[FAILED.has(word) ? "fail" : PASSED.has(word) ? "pass" : "pending"]++;
  }
  c.state = c.fail ? "fail" : c.pending ? "pending" : "pass";
  return c;
}

const REVIEW: Record<string, Pr["review"]> = {
  APPROVED: "approved",
  CHANGES_REQUESTED: "changes",
  REVIEW_REQUIRED: "required",
};
const MERGE: Record<string, Pr["merge"]> = {
  DIRTY: "conflicts",
  BEHIND: "behind",
  BLOCKED: "blocked",
  CLEAN: "ready",
  HAS_HOOKS: "ready",
  UNSTABLE: "ready",
};

/** The branch PRs merge into: origin's default, else main or master, else the one checked out. */
export async function baseOf(io: Io, root: string, heads: string[]) {
  const origin = await io
    .git(["-C", root, "symbolic-ref", "--short", "refs/remotes/origin/HEAD"])
    .catch(() => "");
  if (origin.trim()) {
    return origin.trim().replace(/^origin\//, "");
  }
  return (
    heads.find((h) => h === "main") ??
    heads.find((h) => h === "master") ??
    (await io.git(["-C", root, "symbolic-ref", "-q", "--short", "HEAD"])).trim()
  );
}

/**
 * The PRs and the branches with none, as the PR atlas draws them: GitHub's PRs through `gh`, each one's state, what its title or
 * body names (#n), and the one it's stacked on, whose head is its base; then each branch here no PR comes from, on the branch it was
 * built on, else the base. A PR or branch whose branch is here names its review entry.
 */
export async function prGraph(
  io: Io,
  root: string,
  run: Gh = gh
): Promise<PrGraph> {
  // Each branch here, with its tip and its newest commit's date
  const refs = (
    await io.git([
      "-C",
      root,
      "for-each-ref",
      "--format=%(refname:short)%00%(objectname)%00%(committerdate:iso-strict)",
      "refs/heads",
    ])
  )
    .split("\n")
    .filter(Boolean)
    .map((l) => l.split("\0"));
  const heads = refs.map(([h]) => h!);
  const tips = new Map(
    refs.map(([h, tip, date]) => [h!, { tip: tip!, date: date! }])
  );
  const base = await baseOf(io, root, heads);
  // The base as git finds it: its branch here, else origin's, where a clone has no branch of its own for it
  const ref = heads.includes(base) ? base : `origin/${base}`;
  // Every open PR, and the newest hundred of any state, each once: an open one older than the hundred stays listed
  const outs = await Promise.all(
    [
      ["--state", "open", "--limit", "1000"],
      ["--state", "all", "--limit", "100"],
    ].map((state) =>
      run(["pr", "list", ...state, "--json", FIELDS], root).catch(
        () => undefined
      )
    )
  );
  const raw = outs.find((o) => o !== undefined);
  const byNumber = new Map<number, GhPr>();
  for (const out of outs) {
    try {
      for (const p of out ? (JSON.parse(out) as GhPr[]) : []) {
        byNumber.set(p.number, p);
      }
    } catch {}
  }
  const list = [...byNumber.values()];
  const numbers = new Set(list.map((p) => p.number));
  const here = new Set(heads);
  const prs: Pr[] = list
    .sort((a, b) => a.number - b.number)
    .map((p) => {
      const checks = checksOf(p.statusCheckRollup);
      const review = REVIEW[p.reviewDecision ?? ""];
      const merge =
        p.mergeable === "CONFLICTING"
          ? "conflicts"
          : MERGE[p.mergeStateStatus ?? ""];
      const auto = METHODS.find(
        (m) => m === p.autoMergeRequest?.mergeMethod?.toLowerCase()
      );
      return {
        id: `pr:${p.number}`,
        number: p.number,
        title: emojify(p.title),
        state:
          p.state === "MERGED"
            ? "merged"
            : p.state === "CLOSED"
              ? "closed"
              : p.isDraft
                ? "draft"
                : "open",
        base: p.baseRefName,
        head: p.headRefName,
        ...(p.author?.login && { author: p.author.login }),
        created: p.createdAt,
        ...((p.mergedAt ?? p.closedAt) && {
          closed: (p.mergedAt ?? p.closedAt)!,
        }),
        url: p.url,
        additions: p.additions,
        deletions: p.deletions,
        files: (p.files ?? []).map((f) => f.path),
        mentions: [
          ...new Set(
            [...`${p.title}\n${p.body ?? ""}`.matchAll(/#(\d+)\b/g)].map((m) =>
              Number(m[1])
            )
          ),
        ]
          .filter((n) => n !== p.number && numbers.has(n))
          .map((n) => `pr:${n}`),
        // A fork's PR comes from no branch here, whatever its name, but one checked out here at its head, as gh pr checkout leaves it
        ...(here.has(p.headRefName) &&
          (!p.isCrossRepository ||
            tips.get(p.headRefName)!.tip === p.headRefOid) && {
            entry: `branch:${p.headRefName}`,
            tip: tips.get(p.headRefName)!.tip,
          }),
        // A commit id, and nothing else, since git commands take it
        ...(/^([0-9a-f]{40}|[0-9a-f]{64})$/.test(p.headRefOid ?? "") && {
          sha: p.headRefOid!,
        }),
        ...(p.updatedAt && { updated: p.updatedAt }),
        ...(checks && { checks }),
        ...(review && { review }),
        ...(merge && { merge }),
        ...(auto && { auto }),
      };
    });

  // A branch here that no PR comes from: on the branch whose tip, now or before it moved on, is the nearest commit under its own,
  // else on the base; one cut from another as its bottom is on none from where it was cut down
  const was = new Map<string, string[]>();
  const floors = new Map<string, string>();
  for (const h of heads.filter((x) => x !== base)) {
    const { commits, floor } = await held(io, root, h);
    if (floor) {
      floors.set(h, floor);
    }
    for (const c of new Set([tips.get(h)!.tip, ...commits])) {
      was.set(c, [...(was.get(c) ?? []), h]);
    }
  }
  // A branch that moved past its merged or closed PR has new work of its own: it shows as a branch with no PR yet too
  const fromPr = new Set(
    prs.filter((p) => p.entry && holds(p)).map((p) => p.head)
  );
  for (const b of heads.filter((h) => h !== base && !fromPr.has(h)).sort()) {
    // A branch git can't read is left out, not the atlas
    try {
      const own = (
        await io.git(["-C", root, "rev-list", "--first-parent", `${ref}..${b}`])
      )
        .split("\n")
        .filter(Boolean);
      if (!own.length) {
        continue;
      }
      const floor = floors.has(b) ? own.indexOf(floors.get(b)!) : -1;
      const at = own
        .slice(1, floor < 0 ? undefined : floor)
        .find((c) => was.get(c)?.some((h) => h !== b));
      // The one whose tip is still there before one that moved on
      const on = at
        ? (was.get(at)!.find((h) => h !== b && tips.get(h)!.tip === at) ??
          was.get(at)!.find((h) => h !== b)!)
        : ref;
      const since = at ?? ref;
      const [subject, author, first] = await Promise.all([
        io.git(["-C", root, "log", "-1", "--format=%s", b]),
        io.git(["-C", root, "log", "-1", "--format=%an", b]),
        io.git([
          "-C",
          root,
          "log",
          "--reverse",
          "--format=%cI",
          `${since}..${b}`,
        ]),
      ]);
      const stat = (
        await io.git(["-C", root, "diff", "--numstat", `${since}...${b}`])
      )
        .split("\n")
        .filter(Boolean)
        .map((l) => l.split("\t"));
      prs.push({
        id: `branch:${b}`,
        title: emojify(subject.trim()),
        state: "local",
        base: on === ref ? base : on,
        head: b,
        author: author.trim(),
        created: first.split("\n")[0]!.trim(),
        additions: stat.reduce((n, [a]) => n + (Number(a) || 0), 0),
        deletions: stat.reduce((n, [, d]) => n + (Number(d) || 0), 0),
        files: stat.map((s) => s[2]!),
        mentions: [],
        entry: `branch:${b}`,
        tip: tips.get(b)!.tip,
        updated: tips.get(b)!.date,
      });
    } catch {}
  }

  // Stacked: on the one whose head is its base, an open one before a merged or closed one; never one into the base itself, one from
  // a fork, whose head is none of this repo's branches, nor one that hangs, through others, from it already, as bases that go round
  // (dev into main, main into dev) would have it
  const forks = new Set(
    list.filter((p) => p.isCrossRepository).map((p) => `pr:${p.number}`)
  );
  const live = (p: Pr) => p.state !== "merged" && p.state !== "closed";
  const byId = new Map(prs.map((p) => [p.id, p]));
  const from = (q: Pr | undefined, p: Pr): boolean =>
    !!q && (q === p || from(q.parent ? byId.get(q.parent) : undefined, p));
  for (const p of prs) {
    if (p.base === base) {
      continue;
    }
    const under = prs
      .filter(
        (q) => q !== p && q.head === p.base && !forks.has(q.id) && !from(q, p)
      )
      .sort((a, b) => Number(live(b)) - Number(live(a)))[0];
    if (under) {
      p.parent = under.id;
    }
  }

  // Where each branch here is checked out, but for the repo's own folder; and one stacked on a branch here that moved on since
  const out = await worktrees(io, root);
  for (const p of prs) {
    const at = p.tip ? out.get(p.head) : undefined;
    if (at && at !== root) {
      p.worktree = shown(root, at);
    }
    const q = p.parent ? byId.get(p.parent) : undefined;
    if (
      p.tip &&
      q?.tip &&
      live(p) &&
      live(q) &&
      Number(
        await io.git(["-C", root, "rev-list", "--count", `${p.tip}..${q.tip}`])
      ) > 0
    ) {
      p.restack = true;
    }
  }

  // Conflicts before any PR: each live branch here with the base, and the newest with each other, so two agents colliding shows early
  const mine = prs.filter((p) => p.tip && live(p));
  const meet = (p: Pr, other: string, files: string[]) => {
    if (files.length) {
      (p.conflicts ??= []).push({ with: other, files });
    }
  };
  const onBase = (
    await io.git(["-C", root, "rev-parse", "--verify", "-q", `${ref}^{commit}`])
  ).trim();
  if (onBase) {
    for (const p of mine) {
      meet(p, base, await clash(io, root, onBase, p.tip!));
    }
  }
  const newest = new Set(
    [...mine]
      .sort(
        (a, b) =>
          Date.parse(tips.get(b.head)!.date) -
          Date.parse(tips.get(a.head)!.date)
      )
      .slice(0, PAIRED)
  );
  const paired = mine.filter((p) => newest.has(p));
  for (const [i, a] of paired.entries()) {
    for (const b of paired.slice(i + 1)) {
      const files = await clash(io, root, a.tip!, b.tip!);
      meet(a, b.head, files);
      meet(b, a.head, files);
    }
  }
  const method = raw === undefined ? undefined : await methodOf(run, root);
  return {
    base,
    source: raw === undefined ? "local" : "github",
    prs,
    ...(method && { method }),
  };
}

/**
 * The commits a branch's tip held, as its reflog says: where its own commits took it; not the commit it was made from, nor one it was
 * reset to, nor one it left by a reset, which it dropped rather than rewrote: a reset on it, or git branch -f, switch -C or update-ref. Reset below the commit it was made from, it was cut from
 * that branch as its bottom: the commit it was cut at is held too, and is its floor.
 */
async function held(io: Io, root: string, branch: string) {
  const log = (
    await io
      .git([
        "-C",
        root,
        "reflog",
        "show",
        "--format=%H%x00%gs",
        "-n",
        "30",
        `refs/heads/${branch}`,
      ])
      .catch(() => "")
  )
    .split("\n")
    .filter(Boolean)
    .map((l) => l.split("\0") as [string, string]);
  // Moved back, not by its own commits: git reset on it; git branch -f, switch -C or checkout -B from elsewhere; update-ref, which says nothing
  const reset = (i: number) =>
    !!log[i] && /^(reset: moving to |branch: Reset to |$)/.test(log[i][1]);
  const made = log.find(([, s]) => s.startsWith("branch: Created from"))?.[0];
  const commits = log.flatMap(([c, s], i) =>
    s.startsWith("branch: Created from") || reset(i) || reset(i - 1) ? [] : [c]
  );
  let floor: string | undefined;
  for (const [i, [c]] of log.entries()) {
    if (
      made &&
      c !== made &&
      reset(i) &&
      (
        await io.git(["-C", root, "merge-base", c, made]).catch(() => "")
      ).trim() === c
    ) {
      floor = c;
      break;
    }
  }
  return { commits: floor ? [...commits, floor] : commits, floor };
}

/**
 * Each worktree's folder, by the branch checked out in it. The first is the repo's own checkout, which git names by its git folder
 * in a submodule it absorbed: its checkout instead.
 */
export async function worktrees(io: Io, root: string) {
  const out = new Map<string, string>();
  let at: string | undefined;
  for (const line of (
    await io.git(["-C", root, "worktree", "list", "--porcelain"])
  ).split("\n")) {
    if (line.startsWith("worktree ")) {
      const path = line.slice(9);
      at =
        at === undefined
          ? (
              await io
                .git(["-C", path, "rev-parse", "--show-toplevel"])
                .catch(() => "")
            ).trim() || path
          : path;
    } else if (line.startsWith("branch refs/heads/")) {
      out.set(line.slice(18), at!);
    }
  }
  return out;
}

/**
 * Each repo's open PRs not from a fork, read by gh once a minute: the branch each merges into, by its head; the newest when two are.
 * A gh slower than `wait` (a stalled network) holds no review: none then, and its answer, once it comes, for the next ask.
 */
const opened = new Map<
  string,
  { at: number; bases: Promise<Map<string, string>> }
>();
function openIn(dir: string, run: Gh, wait: number) {
  let o = opened.get(dir);
  if (!o || Date.now() - o.at > 60_000) {
    const fields = "headRefName,baseRefName,isCrossRepository";
    const list = ["pr", "list", "--state", "open", "--limit", "1000"];
    const read = run([...list, "--json", fields], dir)
      .then(
        (out) =>
          new Map(
            (JSON.parse(out) as GhPr[])
              .filter((p) => !p.isCrossRepository)
              .reverse()
              .map((p) => [p.headRefName, p.baseRefName])
          )
      )
      .catch(() => new Map<string, string>());
    let late: ReturnType<typeof setTimeout> | undefined;
    const kept: { at: number; bases: Promise<Map<string, string>> } = {
      at: Date.now(),
      bases: Promise.race([
        read,
        new Promise<Map<string, string>>((ok) => {
          late = setTimeout(() => ok(new Map()), wait);
        }),
      ]),
    };
    void read.then((bases) => {
      clearTimeout(late);
      kept.bases = Promise.resolve(bases);
    });
    o = kept;
    opened.set(dir, o);
  }
  return o.bases;
}

/**
 * The branch the open PR from `name` merges into, in each repo of the workspace at `top` that has that branch: by '' for the top,
 * else the submodule's path, as a review names its repos. A repo with no such PR, or no gh, has none.
 */
export async function basesOf(
  io: Io,
  top: string,
  name: string,
  run: Gh = gh,
  wait = 3000
) {
  const subs = (
    await io
      .git(["-C", top, "submodule", "status", "--recursive"])
      .catch(() => "")
  )
    .split("\n")
    .flatMap((l) => /^[ +U][0-9a-f]+ (.+?)(?: \(.*\))?$/.exec(l)?.[1] ?? []);
  const found = await Promise.all(
    ["", ...subs].map(async (path) => {
      const dir = path ? join(top, path) : top;
      const has = (
        await io
          .git(["-C", dir, "rev-parse", "-q", "--verify", `refs/heads/${name}`])
          .catch(() => "")
      ).trim();
      return [path, has && (await openIn(dir, run, wait)).get(name)] as const;
    })
  );
  return Object.fromEntries(
    found.filter((f): f is readonly [string, string] => !!f[1])
  );
}

/** A folder as the app shows it: from the repo's own folder when it's inside it. */
const shown = (root: string, path: string) =>
  path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path;

/** How many of the newest live branches here are checked against each other: 10 make 45 pairs. */
const PAIRED = 10;

/**
 * What git's merge-tree finds conflicting between two commits, kept by their ids, since the answer never changes; none when git
 * can't merge them at all (no history in common).
 */
const clashes = new Map<string, string[]>();
async function clash(io: Io, root: string, a: string, b: string) {
  const key = [a, b].sort().join(" ");
  let files = clashes.get(key);
  if (!files) {
    // The tree a merge would write, then the files that conflict; nothing checked out, no ref moved
    const out = await io
      .git([
        "-C",
        root,
        "merge-tree",
        "--write-tree",
        "--name-only",
        "--no-messages",
        "-z",
        a,
        b,
      ])
      .catch(() => undefined);
    if (out === undefined) {
      return [];
    }
    files = out.split("\0").slice(1).filter(Boolean);
    if (clashes.size >= 5000) {
      clashes.delete(clashes.keys().next().value!);
    }
    clashes.set(key, files);
  }
  return files;
}

/** Why an action on the PRs is refused, with the HTTP status that says so. */
export class Refusal extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const object = (v: unknown): v is Record<string, unknown> =>
  typeof v === "object" && v !== null && !Array.isArray(v);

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
    /^([0-9a-f]{40}|[0-9a-f]{64})$/.test(input.sha);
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
    ).catch((e: unknown) => {
      throw new Refusal(502, e instanceof Error ? e.message : String(e));
    })
  ).trim();
}

/** A folder the app shows, as git takes it: from the repo's own folder unless it's absolute. */
const full = (root: string, path: string) =>
  isAbsolute(path) ? path : join(root, path);
const said = (e: unknown) => (e instanceof Error ? e.message : String(e));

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
    !!p?.tip && p.state !== "merged" && p.state !== "closed";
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
        `${branch}..${under.head}`,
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
      "--format=%(objectname) %(refname:short)",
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
      (await io.git(["-C", root, "merge-base", on, p.head])).trim() || on;
    const theirs = new Set((await held(io, root, on)).commits);
    const from =
      (
        await io.git([
          "-C",
          root,
          "rev-list",
          "--first-parent",
          `${parted}..${p.head}`,
        ])
      )
        .split("\n")
        .find((c) => theirs.has(c)) ?? parted;
    const moving = new Set(
      (await io.git(["-C", root, "rev-list", `${from}..${p.head}`]))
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
        ])
      ).trim()
    ) {
      dirty.push(s.worktree);
    }
  }
  return { onto: under.head, steps, dirty };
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
  const done: string[] = [];
  for (const s of plan.steps) {
    const box = s.worktree
      ? undefined
      : mkdtempSync(join(tmpdir(), "treefy-restack-"));
    const at = box ? join(box, "tree") : full(root, s.worktree!);
    try {
      if (box) {
        await io.git(["-C", root, "worktree", "add", "--quiet", at, s.branch]);
      }
      const failed = await io
        .git([
          "-C",
          at,
          "rebase",
          "--quiet",
          "--update-refs",
          "--onto",
          s.on,
          s.from,
        ])
        .then(() => "", said);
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
        await io.git(["-C", at, "rebase", "--abort"]);
        return { done, stopped: { branch: s.branch, on: s.on, files } };
      }
      if (failed) {
        return {
          done,
          stopped: { branch: s.branch, on: s.on, files: [], error: failed },
        };
      }
      done.push(s.branch, ...s.moves);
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

/**
 * The branches here whose PRs merged, each with its worktree, to delete; or `only` those. One is kept when other PRs merge into it
 * (a release PR from dev, a back-merge from main), an open PR still comes from it, your own checkout is on it, it holds a commit the
 * merged PR didn't, or its worktree has uncommitted changes.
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
        "--format=%(refname:short) %(objectname)",
        "refs/heads",
      ])
    )
      .split("\n")
      .filter(Boolean)
      .map((l) => l.split(" ") as [string, string])
  );
  const mine = (
    await io.git(["-C", root, "symbolic-ref", "-q", "--short", "HEAD"])
  ).trim();
  const plan: CleanPlan = { remove: [], kept: [] };
  const seen = new Set<string>();
  const into = new Set(g.prs.map((q) => q.base));
  for (const p of g.prs) {
    const tip = tips.get(p.head);
    if (
      p.state !== "merged" ||
      !p.number ||
      !tip ||
      p.head === g.base ||
      seen.has(p.head) ||
      (only && !only.includes(p.head))
    ) {
      continue;
    }
    seen.add(p.head);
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
      keep(
        `it has ${past === 1 ? "1 commit" : `${past} commits`} the merged PR doesn't`
      );
    } else if (
      at &&
      (
        await io.git(["-C", at, "--no-optional-locks", "status", "--porcelain"])
      ).trim()
    ) {
      keep(`uncommitted changes in ${shown(root, at)}`);
    } else {
      plan.remove.push({
        branch: p.head,
        pr: p.number,
        ...(at && { worktree: shown(root, at) }),
      });
    }
  }
  return plan;
}

/** Runs a clean up's plan: each worktree removed, as git removes a clean one, then its branch deleted; nothing pushed. */
export async function cleanup(io: Io, root: string, plan: CleanPlan) {
  const removed: CleanPlan["remove"] = [];
  for (const x of plan.remove) {
    try {
      if (x.worktree) {
        await io.git([
          "-C",
          root,
          "worktree",
          "remove",
          full(root, x.worktree),
        ]);
      }
      await io.git(["-C", root, "branch", "-D", x.branch]);
    } catch (e) {
      return { removed, stopped: { branch: x.branch, error: said(e) } };
    }
    removed.push(x);
  }
  return { removed };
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
  await run(
    ["pr", "checkout", String(plan.number), "--worktree", at],
    root
  ).catch((e: unknown) => {
    throw new Refusal(502, said(e));
  });
  const branch =
    (
      await io.git(["-C", at, "symbolic-ref", "-q", "--short", "HEAD"])
    ).trim() || plan.branch;
  return { entry: `branch:${branch}`, path: plan.path };
}

/** The last action asked of each repo: the next waits for it, so two at once can't undo each other's rebase. */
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
  const next = (lanes.get(root) ?? Promise.resolve()).then(() =>
    actNow(io, run, root, g, action, input)
  );
  lanes.set(
    root,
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
    ? cleanup(io, root, plan as CleanPlan)
    : checkout(io, run, root, plan as CheckoutPlan);
}
