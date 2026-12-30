import { atMost, headBranch, submodules, worktrees } from "@treefy/core";
import type { Io } from "@treefy/core";

import type { About, PrCount, RepoCount } from "../../app/types";
import { superOf } from "../../shared/data";
import { baseOf, baseRef } from "../prs/prs";
import type { Gh } from "../prs/prs";

const DAY = 86_400;
/** How many days back who wrote it, and how much a day, is counted: from the base's newest commit, so a repo left a while still reads the same. */
const DAYS = 90;
/** How many of them Overview shows. */
const TOP = 5;

/**
 * Each repo's base counted, by the base's tip: its commits, and when and by whom the newest were made, the two that walk its history,
 * asked again only once the base moves, so Overview's read again on every change an agent writes costs neither.
 */
const tallied = new Map<string, { tip: string; commits: string; log: Log }>();

const QUERY =
  "query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { nameWithOwner open: pullRequests(states: OPEN) { totalCount } merged: pullRequests(states: MERGED) { totalCount } closed: pullRequests(states: CLOSED) { totalCount } } }";

/** A repo's PRs by state and its name on GitHub. */
export type Counted = PrCount & { of?: string };

/**
 * A repo's PRs by state, as GitHub counts them: one GraphQL ask through gh, its owner and name gh's own for the folder; null for a repo
 * with no remote there, which has none, and undefined when gh can't.
 */
export async function prCounts(
  run: Gh,
  root: string
): Promise<Counted | null | undefined> {
  try {
    const r = JSON.parse(
      await run(
        [
          "api",
          "graphql",
          "-F",
          "owner={owner}",
          "-F",
          "name={repo}",
          "-f",
          `query=${QUERY}`,
        ],
        root
      )
    ).data.repository;
    return {
      ...(r.nameWithOwner && { of: String(r.nameWithOwner) }),
      open: Number(r.open.totalCount),
      merged: Number(r.merged.totalCount),
      closed: Number(r.closed.totalCount),
    };
  } catch (e) {
    return /no git remotes found|none of the git remotes/.test(String(e))
      ? null
      : undefined;
  }
}

/** The PRs of several repos counted as one: those gh could read; none when it could read none. */
const sumPrs = (counts: (PrCount | undefined)[]) => {
  const read = counts.filter((c) => c !== undefined);
  const all = (state: keyof PrCount) => read.reduce((n, c) => n + c[state], 0);
  return read.length
    ? { open: all("open"), merged: all("merged"), closed: all("closed") }
    : undefined;
};

/** Each GitHub repo's count once, the first folder's: two may lead to one, as the clones of one repo do, or a fork, whose PRs gh reads from its upstream. */
function once(counts: (Counted | null | undefined)[]) {
  const seen = new Set<string>();
  return counts.map((c): Pick<RepoCount, "prs" | "elsewhere"> => {
    if (!c) {
      return c === null ? { prs: { open: 0, merged: 0, closed: 0 } } : {};
    }
    const { of, ...prs } = c;
    if (of && seen.has(of)) {
      return { elsewhere: true };
    }
    if (of) {
      seen.add(of);
    }
    return { prs };
  });
}

type Log = [when: number, who: string][];

/** The commits of the days to `newest`; a repo's own go back from its own newest, so further than the workspace's. */
const within = (log: Log, newest: number) =>
  log.filter(([when]) => newest - when <= DAYS * DAY);

/** How many commits each of the days to the newest saw, the oldest first. */
function daysOf(log: Log, newest: number) {
  const days = Array.from({ length: DAYS }, () => 0);
  for (const [when] of log) {
    // One whose date is off, as a rebase leaves it, counts at the end it's past
    const ago = Math.floor((newest - when) / DAY);
    days[DAYS - 1 - Math.min(DAYS - 1, Math.max(0, ago))]!++;
  }
  return days;
}

const line = (p: Promise<string>) => p.then((s) => s.trim()).catch(() => "");

/** One repo alone: its base, the commits it holds and the ones of the 90 days to its newest, its branches, its worktrees but its own folder. */
async function countsOf(io: Io, dir: string) {
  const run = (...args: string[]) => io.git(["-C", dir, ...args]);
  const trees = worktrees(io, dir).catch(() => []);
  const heads = (
    await run("for-each-ref", "--format=%(refname:lstrip=2)", "refs/heads")
  )
    .split("\n")
    .filter(Boolean);
  const base = await baseOf(io, dir, heads);
  const ref = await baseRef(io, dir, base, heads);
  const [tip = "", when = ""] = (
    await line(run("log", "-1", "--format=%H %ct", ref))
  ).split(" ");
  const newest = Number(when);
  const tally = async () => {
    const was = tallied.get(dir);
    if (tip && was?.tip === tip) {
      return was;
    }
    const [commits, said] = await Promise.all([
      line(run("rev-list", "--count", ref)),
      newest
        ? line(
            run(
              "log",
              `--since=${new Date((newest - DAYS * DAY) * 1000).toISOString()}`,
              "--format=%ct%x09%aN",
              ref
            )
          )
        : "",
    ]);
    const log = said
      .split("\n")
      .filter(Boolean)
      .map((l): Log[number] => {
        const at = l.indexOf("\t");
        return [Number(l.slice(0, at)), l.slice(at + 1).trim()];
      });
    if (tip && commits) {
      tallied.set(dir, { tip, commits, log });
    }
    return { commits, log };
  };
  const { commits, log } = await tally();
  return {
    base,
    newest,
    log,
    commits: Number(commits) || 0,
    branches: heads.length,
    worktrees: Math.max(0, (await trees).length - 1),
  };
}

/**
 * What Overview tells of the repo at `root` beyond its tree docs: its base's commits, its branches, its worktrees but its own folder and
 * its PRs as `prs` counts a folder's; on the base in the 90 days to its newest, how many commits each day saw, and the five who made
 * the most. In a workspace all of that is every repo's as one, and each repo's own beside it (ADR-171), one that can't be read left
 * out. Then the repos `linked` to it, each with the branch it has out and its name when `served`; the repo it's a submodule of and its
 * upstream remote.
 */
export async function aboutOf(
  given: Io,
  root: string,
  {
    prs,
    linked,
    served,
  }: {
    prs: (dir: string) => Promise<Counted | null | undefined>;
    linked: Record<string, string>;
    served: (top: string) => string | undefined;
  }
): Promise<About> {
  const io = atMost(given);
  const [own, inside, sup, upstream, related] = await Promise.all([
    Promise.all([countsOf(io, root), prs(root)]),
    submodules(io, root)
      .catch(() => [])
      .then((inner) =>
        Promise.all(
          inner.map(async ([dir, prefix]) => {
            const [its, count] = await Promise.all([
              countsOf(io, dir).catch(() => undefined),
              prs(dir),
            ]);
            return its ? [{ ...its, repo: prefix.slice(0, -1), count }] : [];
          })
        )
      ),
    superOf(io, root),
    line(io.git(["-C", root, "remote", "get-url", "upstream"])),
    Promise.all(
      Object.entries(linked).map(async ([name, path]) => {
        const branch = await headBranch(io, path).catch(() => undefined);
        const project = served(path);
        return {
          name,
          path,
          ...(branch && { branch }),
          ...(project && { project }),
        };
      })
    ),
  ]);
  const repos = [{ ...own[0], repo: "", count: own[1] }, ...inside.flat()];
  const counted = once(repos.map((r) => r.count));
  const newest = Math.max(...repos.map((r) => r.newest));
  const logs = repos.map((r) => within(r.log, newest));
  const log = logs.flat();
  const all = (what: "commits" | "branches" | "worktrees") =>
    repos.reduce((n, r) => n + r[what], 0);
  const sum = sumPrs(
    counted.map((c, i) => (repos[i]!.count ? c.prs : undefined))
  );
  const project = sup && served(sup);
  // A password or token an https URL carries stays out; an ssh URL's user is no secret
  const url = upstream.replace(/^(https?:\/\/)[^@/]+@/i, "$1");
  const parent = {
    ...(sup && { of: { path: sup, ...(project && { project }) } }),
    ...(url && { upstream: url }),
  };
  return {
    base: own[0].base,
    commits: all("commits"),
    branches: all("branches"),
    worktrees: all("worktrees"),
    ...(sum && { prs: sum }),
    ...(repos.length > 1 && {
      repos: repos.map(({ repo, commits, branches, worktrees }, i) => ({
        repo,
        commits,
        branches,
        worktrees,
        ...counted[i],
        days: daysOf(logs[i]!, newest),
      })),
    }),
    related,
    ...((sup || url) && { parent }),
    contributors: [...Map.groupBy(log, ([, who]) => who)]
      .map(([name, own]) => ({ name, commits: own.length }))
      .sort((a, b) => b.commits - a.commits || a.name.localeCompare(b.name))
      .slice(0, TOP),
    ...(log.length && {
      pulse: {
        to: new Date(newest * 1000).toISOString(),
        days: daysOf(log, newest),
      },
    }),
  };
}
