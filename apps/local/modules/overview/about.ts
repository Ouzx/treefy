import { headBranch, submodules, worktrees } from "@treefy/core";
import type { Io } from "@treefy/core";

import type { About } from "../../app/types";
import { superOf } from "../../shared/data";
import { baseOf, refOf } from "../prs/prs";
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
const tallied = new Map<
  string,
  { tip: string; commits: string; log: [when: number, who: string][] }
>();

const QUERY =
  "query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { open: pullRequests(states: OPEN) { totalCount } merged: pullRequests(states: MERGED) { totalCount } closed: pullRequests(states: CLOSED) { totalCount } } }";

/** A repo's PRs by state, as GitHub counts them: one GraphQL ask through gh, its owner and name gh's own for the folder; none when gh can't. */
export async function prCounts(run: Gh, root: string): Promise<About["prs"]> {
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
      open: Number(r.open.totalCount),
      merged: Number(r.merged.totalCount),
      closed: Number(r.closed.totalCount),
    };
  } catch {
    return undefined;
  }
}

/** The PRs of several repos counted as one: those gh could read; none when it could read none. */
export const sumPrs = (counts: About["prs"][]): About["prs"] =>
  counts.reduce(
    (a, b) =>
      a && b
        ? {
            open: a.open + b.open,
            merged: a.merged + b.merged,
            closed: a.closed + b.closed,
          }
        : (a ?? b),
    undefined
  );

/** How many commits each of the days to the newest saw, the oldest first. */
function daysOf(log: readonly [number, string][], newest: number) {
  const days = Array.from({ length: DAYS }, () => 0);
  for (const [when] of log) {
    // One whose date is off, as a rebase leaves it, counts at the end it's past
    const ago = Math.floor((newest - when) / DAY);
    days[DAYS - 1 - Math.min(DAYS - 1, Math.max(0, ago))]!++;
  }
  return days;
}

/**
 * What Overview tells of the repo at `root` beyond its tree docs: its base's commits, its branches and its worktrees but its own
 * folder, with those of the repos inside it (ADR-142), its PRs as `prs` counted them; the repos `linked` to it, each with the branch
 * it has out and its name when `served`; the repo it's a submodule of and its upstream remote; and, on the base in the 90 days to its
 * newest, the five who made the most commits, and how many each day saw.
 */
export async function aboutOf(
  io: Io,
  root: string,
  {
    prs,
    linked,
    served,
  }: {
    prs: Promise<About["prs"]>;
    linked: Record<string, string>;
    served: (top: string) => string | undefined;
  }
): Promise<About> {
  const run = (...args: string[]) => io.git(["-C", root, ...args]);
  const line = (p: Promise<string>) => p.then((s) => s.trim()).catch(() => "");
  const heads = (
    await run("for-each-ref", "--format=%(refname:lstrip=2)", "refs/heads")
  )
    .split("\n")
    .filter(Boolean);
  const base = await baseOf(io, root, heads);
  const ref = refOf(base, heads);
  const [tip = "", when = ""] = (
    await line(run("log", "-1", "--format=%H %ct", ref))
  ).split(" ");
  const newest = Number(when);
  const tally = async () => {
    const was = tallied.get(root);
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
      .map((l): [number, string] => {
        const at = l.indexOf("\t");
        return [Number(l.slice(0, at)), l.slice(at + 1).trim()];
      });
    if (tip && commits) {
      tallied.set(root, { tip, commits, log });
    }
    return { commits, log };
  };
  const inner = (await submodules(io, root).catch(() => [])).map(([d]) => d);
  const [{ commits, log }, trees, others, sup, upstream, related, counted] =
    await Promise.all([
      tally(),
      Promise.all(
        [root, ...inner].map((d) => worktrees(io, d).catch(() => []))
      ),
      Promise.all(
        inner.map((d) =>
          io
            .git(["-C", d, "for-each-ref", "--format=%(refname)", "refs/heads"])
            .catch(() => "")
        )
      ),
      superOf(io, root),
      line(run("remote", "get-url", "upstream")),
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
      prs,
    ]);
  const project = sup && served(sup);
  // A password or token an https URL carries stays out; an ssh URL's user is no secret
  const url = upstream.replace(/^(https?:\/\/)[^@/]+@/i, "$1");
  const parent = {
    ...(sup && { of: { path: sup, ...(project && { project }) } }),
    ...(url && { upstream: url }),
  };
  return {
    base,
    commits: Number(commits) || 0,
    branches: [
      heads,
      ...others.map((o) => o.split("\n").filter(Boolean)),
    ].flat().length,
    worktrees: trees.reduce((n, t) => n + Math.max(0, t.length - 1), 0),
    ...(inner.length && { repos: inner.length + 1 }),
    ...(counted && { prs: counted }),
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
