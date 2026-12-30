import { execFile } from "node:child_process";
import { join } from "node:path";

import { answerLines, headBranch, each, idIn, submodules } from "@treefy/core";
import type { Io } from "@treefy/core";

import { holds } from "../../app/shared/inbox";
import type { Checks, Method, Pr, PrGraph } from "../../app/types";
import { isoDate, worktrees } from "../../shared/data";
import { emojify } from "../../shared/emoji";
import { mergeAhead, merging } from "../../shared/merges";

/** A gh ended because it didn't answer in time: what it asked of GitHub may have been done. */
export class NoAnswer extends Error {}

/**
 * Runs the GitHub CLI in a folder, its arguments as a list, never through a shell: what it prints. It rejects with what gh said when it
 * fails: not installed, signed out, a repo GitHub doesn't know, or a refusal; and with NoAnswer once `limit` ms have passed, as on a
 * network that dropped or behind a keyring's window, since whatever waits for it would wait for good. Two minutes hold a thousand
 * open PRs, ten asks GitHub itself ends at ten seconds each; a clone and a checkout bring a repo's commits, so they have no limit.
 */
export type Gh = (
  args: string[],
  cwd: string,
  /** How long it may take, in ms. */
  limit?: number,
  /** What the git it runs is told over your config, a `key` and its value each. */
  config?: readonly (readonly [string, string])[]
) => Promise<string>;

export const gh: Gh = (args, cwd, limit = 120_000, config = []) =>
  new Promise<string>((resolve, reject) => {
    const what = args.slice(0, 2).join(" ");
    const timeout = what === "repo clone" || what === "pr checkout" ? 0 : limit;
    // After the ones the environment has already
    const had = Number(process.env.GIT_CONFIG_COUNT) || 0;
    execFile(
      "gh",
      args,
      {
        cwd,
        ...(config.length && {
          env: {
            ...process.env,
            GIT_CONFIG_COUNT: String(had + config.length),
            ...Object.fromEntries(
              config.flatMap(([key, value], i) => [
                [`GIT_CONFIG_KEY_${had + i}`, key],
                [`GIT_CONFIG_VALUE_${had + i}`, value],
              ])
            ),
          },
        }),
        encoding: "utf-8",
        maxBuffer: Infinity,
        timeout,
        killSignal: "SIGKILL",
      },
      (e, out, err) =>
        e
          ? reject(
              e.killed
                ? new NoAnswer(`gh ${what} didn't answer in ${limit / 1000} s`)
                : new Error(err.trim() || `gh ${what} failed`)
            )
          : resolve(out)
    );
  });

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
  labels?: { name: string }[] | null;
}

const FIELDS =
  "number,title,state,isDraft,baseRefName,headRefName,author,createdAt,mergedAt,closedAt,url,additions,deletions,files,body,statusCheckRollup,reviewDecision,mergeable,mergeStateStatus,updatedAt,headRefOid,autoMergeRequest,isCrossRepository,labels";
export const METHODS: Method[] = ["merge", "squash", "rebase"];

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
    (await headBranch(io, root)) ??
    ""
  );
}

/**
 * A branch as git finds it: its branch here, else origin's, where a clone has no branch of its own for it. Whole, as git reads a bare
 * name as a tag first, and as neither where a file or folder at the top has it too.
 */
export const refOf = (branch: string, heads: readonly string[]) =>
  heads.includes(branch)
    ? `refs/heads/${branch}`
    : `refs/remotes/origin/${branch}`;

/** The base's ref, as `refOf` gives it, but origin's where the branch here has nothing that one lacks: a main nobody pulled would count its commits as each branch's own. */
export async function baseRef(
  io: Io,
  root: string,
  base: string,
  heads: readonly string[]
) {
  const [here, there] = [refOf(base, heads), refOf(base, [])];
  const [a, b] = await Promise.all(
    [here, there].map((ref) =>
      io.git(["-C", root, "rev-parse", "-q", "--verify", ref]).catch(() => "")
    )
  );
  if (here === there || !b || a === b) {
    return here;
  }
  const own = await io
    .git(["-C", root, "rev-list", "--count", here, `^${there}`])
    .catch(() => "");
  return own.trim() === "0" ? there : here;
}

/**
 * The PRs and the branches with none, as the PR atlas draws them: GitHub's PRs through `gh`, each one's state, what its title or
 * body names (#n), and the one it's stacked on, whose head is its base; then each branch here no PR comes from, on the branch it was
 * built on, else the base. A PR or branch whose branch is here names its review entry; an open one whose branch only origin has says so.
 */
export async function prGraph(
  io: Io,
  root: string,
  run: Gh = gh
): Promise<PrGraph> {
  // Each branch here, with its tip and its newest commit's date, subject and author
  const refs = (
    await io.git([
      "-C",
      root,
      "for-each-ref",
      "--format=%(refname:lstrip=2)%00%(objectname)%00%(committerdate:iso-strict)%00%(subject)%00%(authorname)",
      "refs/heads",
    ])
  )
    .split("\n")
    .filter(Boolean)
    .map((l) => l.split("\0"));
  const heads = refs.map(([h]) => h!);
  const tips = new Map(
    refs.map(([h, tip, date, subject = "", author = ""]) => [
      h!,
      { tip: tip!, date: isoDate(date!), subject, author },
    ])
  );
  const base = await baseOf(io, root, heads);
  const ref = await baseRef(io, root, base, heads);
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
  // One list of the two says too little: the PRs only the other holds would read as gone, so GitHub answered when both did
  const missing = outs.filter((o) => o === undefined).length;
  const byNumber = new Map<number, GhPr>();
  for (const [i, out] of outs.entries()) {
    try {
      const some = out ? (JSON.parse(out) as GhPr[]) : [];
      for (const p of some) {
        byNumber.set(p.number, p);
      }
      // Which branch each open one merges into, as a review asks it (basesOf): none asks GitHub again for what just came, and one moved
      // to another base is reviewed against that from here on
      if (out && i === 0) {
        opened.set(root, {
          at: Date.now(),
          bases: Promise.resolve(intoOf(some)),
        });
      }
    } catch {}
  }
  const list = [...byNumber.values()];
  const numbers = new Set(list.map((p) => p.number));
  const here = new Set(heads);
  const away = new Set(
    (
      await io.git([
        "-C",
        root,
        "for-each-ref",
        "--format=%(refname:lstrip=3)",
        "refs/remotes/origin",
      ])
    ).split("\n")
  );
  /** The branch here a PR comes from. A fork's is none by its name alone, but one checked out at its head, as gh pr checkout leaves it: by its name, or its owner's before it where that's taken. */
  const branchOf = (p: GhPr) =>
    p.isCrossRepository
      ? heads.find(
          (h) =>
            (h === p.headRefName || h.endsWith(`/${p.headRefName}`)) &&
            tips.get(h)!.tip === p.headRefOid
        )
      : heads.find((h) => h === p.headRefName);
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
      const own = branchOf(p);
      const said = p.state === "OPEN" ? answerLines(p.body ?? "") : "";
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
        ...(p.labels?.length && { labels: p.labels.map((l) => l.name) }),
        mentions: [
          ...new Set(
            [...`${p.title}\n${p.body ?? ""}`.matchAll(/#(\d+)\b/g)].map((m) =>
              Number(m[1])
            )
          ),
        ]
          .filter((n) => n !== p.number && numbers.has(n))
          .map((n) => `pr:${n}`),
        ...(said && { said }),
        ...(p.isCrossRepository && { fork: true as const }),
        ...(own && { entry: `branch:${own}`, tip: tips.get(own)!.tip }),
        ...(p.state === "OPEN" &&
          !p.isCrossRepository &&
          !here.has(p.headRefName) &&
          away.has(p.headRefName) && { origin: true as const }),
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

  /** The branch here an entry is of. */
  const named = (p: Pr) => p.entry?.slice("branch:".length) ?? p.head;
  // A branch here that no PR comes from: on the branch whose tip, now or before it moved on, is the nearest commit under its own,
  // else on the base; one cut from another as its bottom is on none from where it was cut down
  const was = new Map<string, string[]>();
  const floors = new Map<string, string>();
  const own = heads.filter((x) => x !== base);
  const helds = await each(own, 6, (h) => held(io, root, h));
  for (const [i, h] of own.entries()) {
    const { commits, floor } = helds[i]!;
    if (floor) {
      floors.set(h, floor);
    }
    for (const c of new Set([tips.get(h)!.tip, ...commits])) {
      was.set(c, [...(was.get(c) ?? []), h]);
    }
  }
  // A branch that moved past its merged or closed PR has new work of its own: it shows as a branch with no PR yet too
  const fromPr = new Set(prs.filter((p) => p.entry && holds(p)).map(named));
  const alone = own.filter((h) => !fromPr.has(h)).sort();
  const locals = await each(alone, 6, async (b): Promise<Pr[]> => {
    // A branch git can't read is left out, not the atlas
    try {
      const { tip, date, subject, author } = tips.get(b)!;
      const own = (
        await io.git([
          "-C",
          root,
          "rev-list",
          "--first-parent",
          `${ref}..${tip}`,
        ])
      )
        .split("\n")
        .filter(Boolean);
      if (!own.length) {
        return [];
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
      const first = await io.git([
        "-C",
        root,
        "log",
        "--reverse",
        "--format=%cI",
        `${since}..${tip}`,
      ]);
      // Each file's lines added and removed, and its path as it is, never quoted; a renamed one's old path before its new one
      const numbers = ["diff", "--numstat", "-z", `${since}...${tip}`];
      const stat = [
        ...(await io.git(["-C", root, ...numbers])).matchAll(
          /([^\t\0]+)\t([^\t\0]+)\t(?:\0[^\0]+\0)?([^\0]+)\0/g
        ),
      ].map(([, added, removed, file]) => ({ added, removed, file }));
      return [
        {
          id: `branch:${b}`,
          title: emojify(subject),
          state: "local",
          base: on === ref ? base : on,
          head: b,
          author,
          created: isoDate(first.split("\n")[0]!.trim()),
          additions: stat.reduce((n, s) => n + (Number(s.added) || 0), 0),
          deletions: stat.reduce((n, s) => n + (Number(s.removed) || 0), 0),
          files: stat.map((s) => s.file!),
          mentions: [],
          entry: `branch:${b}`,
          tip,
          updated: date,
        },
      ];
    } catch {
      return [];
    }
  });
  prs.push(...locals.flat());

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

  // How many commits an open one brings, counted here by GitHub's own rule, its head's that its base lacks: asked of GitHub, each PR's
  // would come whole. None where its head or its base isn't here
  await each(
    prs.filter((p) => p.number && isOpen(p)),
    8,
    async (p) => {
      const into = away.has(p.base)
        ? `refs/remotes/origin/${p.base}`
        : `refs/heads/${p.base}`;
      const n = await io
        .git([
          "-C",
          root,
          "rev-list",
          "--count",
          p.sha ?? p.tip ?? "",
          `^${into}`,
          "--",
        ])
        .catch(() => "");
      if (n.trim()) {
        p.commits = Number(n);
      }
    }
  );

  // Where each branch here is checked out, but for the repo's own folder; and one stacked on a branch here that moved on since
  const out = await worktrees(io, root);
  for (const p of prs) {
    const tree = p.tip ? out.get(named(p)) : undefined;
    if (tree && tree !== root) {
      p.worktree = shown(root, tree);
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
  const newest = new Set(
    [...mine]
      .sort(
        (a, b) =>
          Date.parse(tips.get(named(b))!.date) -
          Date.parse(tips.get(named(a))!.date)
      )
      .slice(0, PAIRED)
  );
  const paired = mine.filter((p) => newest.has(p));
  const pairs = paired.flatMap((a, i) =>
    paired.slice(i + 1).map((b) => [a, b] as const)
  );
  await clashAhead(root, [
    ...(onBase ? mine.map((p) => [onBase, p.tip!] as const) : []),
    ...pairs.map(([a, b]) => [a.tip!, b.tip!] as const),
  ]);
  if (onBase) {
    for (const p of mine) {
      meet(p, base, await clash(io, root, onBase, p.tip!));
    }
  }
  for (const [a, b] of pairs) {
    const files = await clash(io, root, a.tip!, b.tip!);
    meet(a, named(b), files);
    meet(b, named(a), files);
  }
  const method =
    missing === outs.length ? undefined : await methodOf(run, root);
  const on = [...out].find(([, at]) => at === root)?.[0];
  return {
    base,
    ...(on && { on }),
    source: missing ? "local" : "github",
    prs,
    ...(method && { method }),
  };
}

/**
 * The commits a branch's tip held, as its reflog says: where its own commits took it; not the commit it was made from, nor one it was
 * reset to, nor one it left by a reset, which it dropped rather than rewrote: a reset on it, or git branch -f, switch -C or update-ref. Reset below the commit it was made from, it was cut from
 * that branch as its bottom: the commit it was cut at is held too, and is its floor.
 */
export async function held(io: Io, root: string, branch: string) {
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
 * Each repo's open PRs, read by gh once a minute: the branch each merges into, by its head; the newest when two are.
 * A gh slower than `wait` (a stalled network) holds no review: the ones read before then, and its answer, once it comes, for the
 * next ask; one that fails leaves the ones read before too, none when there were none, so a moment without GitHub never has a
 * stacked branch's review take in its parent's changes.
 */
const opened = new Map<
  string,
  { at: number; bases: Promise<Map<string, string>> }
>();
/** The branch each of these open PRs, the newest first as gh lists them, merges into, by its head: the newest of two from one; a fork's by its head's commit, as its name is none of this repo's. */
const intoOf = (open: readonly GhPr[]) =>
  new Map(
    open
      .toReversed()
      .flatMap((p): [string, string][] =>
        p.isCrossRepository
          ? p.headRefOid
            ? [[p.headRefOid, p.baseRefName]]
            : []
          : [[p.headRefName, p.baseRefName]]
      )
  );
function openIn(dir: string, run: Gh, wait: number) {
  let o = opened.get(dir);
  if (!o || Date.now() - o.at > 60_000) {
    const fields = "headRefName,headRefOid,baseRefName,isCrossRepository";
    const list = ["pr", "list", "--state", "open", "--limit", "1000"];
    const before = o?.bases ?? Promise.resolve(new Map<string, string>());
    const read = run([...list, "--json", fields], dir)
      .then((out) => intoOf(JSON.parse(out)))
      .catch(() => before);
    let late: ReturnType<typeof setTimeout> | undefined;
    const kept: { at: number; bases: Promise<Map<string, string>> } = {
      at: Date.now(),
      bases: Promise.race([
        read,
        new Promise<Map<string, string>>((ok) => {
          late = setTimeout(() => ok(before), wait);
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

/** The same as last read in a repo, asking no one; none before the first. */
export const basesRead = (dir: string) => opened.get(dir)?.bases;
/**
 * Takes the PRs a server before this one read in a repo for the ones read before, where none are yet: GitHub is asked all the same, and
 * while it doesn't answer a stacked branch is reviewed from the branch it was on, not from main with its parent's changes.
 */
export async function basesKept(
  dir: string,
  kept: () => Promise<PrGraph | undefined>
) {
  if (opened.has(dir)) {
    return;
  }
  const prs = (await kept().catch(() => undefined))?.prs ?? [];
  if (!opened.has(dir)) {
    const bases = new Map(
      prs
        .filter((p) => p.number && isOpen(p))
        .map((p) => [p.fork ? (p.sha ?? "") : p.head, p.base])
    );
    opened.set(dir, { at: 0, bases: Promise.resolve(bases) });
  }
}
const isOpen = (p: Pr) => p.state === "open" || p.state === "draft";

/** The repos of the workspace at `top` that have a branch, here or as origin's copy, which it's reviewed as (ADR-121), by their paths. */
async function having(io: Io, top: string, name: string) {
  const subs = (await submodules(io, top).catch(() => [])).map(([, prefix]) =>
    prefix.slice(0, -1)
  );
  const refs = await Promise.all(
    ["", ...subs].map(async (path) => [
      path,
      await io
        .git([
          "-C",
          join(top, path),
          "for-each-ref",
          "--count=1",
          "--format=%(refname)",
          `refs/heads/${name}`,
          `refs/remotes/origin/${name}`,
        ])
        .catch(() => ""),
    ])
  );
  return refs.filter(([, ref]) => ref!.trim()).map(([path]) => path!);
}

/**
 * The branch the open PR from `name` merges into, in each repo of the workspace at `top` that has that branch, `repos` when they're
 * known: by '' for the top, else the submodule's path, as a review names its repos. A repo with no such PR, or no gh, has none.
 */
export async function basesOf(
  io: Io,
  top: string,
  name: string,
  run: Gh = gh,
  wait = 3000,
  repos?: readonly string[]
) {
  const found = await Promise.all(
    (repos ?? (await having(io, top, name))).map(async (path) => {
      const dir = join(top, path);
      const bases = await openIn(dir, run, wait);
      const into =
        bases.get(name) ??
        // A fork's, checked out here at its head
        (bases.size
          ? bases.get(
              (
                await io
                  .git([
                    "-C",
                    dir,
                    "rev-parse",
                    "-q",
                    "--verify",
                    `refs/heads/${name}`,
                  ])
                  .catch(() => "")
              ).trim()
            )
          : undefined);
      return [path, into] as const;
    })
  );
  return Object.fromEntries(
    found.filter((f): f is readonly [string, string] => !!f[1])
  );
}

/** A folder as the app shows it: from the repo's own folder when it's inside it. */
export const shown = (root: string, path: string) =>
  path.startsWith(`${root}/`) ? path.slice(root.length + 1) : path;

/** How many of the newest live branches here are checked against each other: 10 make 45 pairs. */
const PAIRED = 10;

/** The files that conflict when two commits are merged, whichever into which; none when git can't merge them at all. */
export const clash = async (io: Io, root: string, a: string, b: string) => {
  const [x, y] = [a, b].sort() as [string, string];
  return (await merging(io, root, x, y))?.files ?? [];
};
/** Asks git ahead, in one go, for what `clash` will be asked of these pairs. */
export const clashAhead = (
  root: string,
  pairs: readonly (readonly [string, string])[]
) =>
  mergeAhead(
    root,
    pairs.map((p) => [...p].sort() as [string, string])
  );

/** A repo's graph as the workspace it's inside names it: each id with the repo's path, so #7 of two repos are two. */
export function graphIn(repo: string, g: PrGraph): PrGraph {
  const own = (id: string) => idIn(repo, id);
  return {
    ...g,
    repo,
    prs: g.prs.map((p) => ({
      ...p,
      id: own(p.id),
      repo,
      mentions: p.mentions.map(own),
      ...(p.parent && { parent: own(p.parent) }),
    })),
  };
}
