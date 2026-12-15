import { worktrees } from "@treefy/core";
import type { Io } from "@treefy/core";

import type { About } from "../../app/types";
import { baseOf } from "../prs/prs";
import type { Gh } from "../prs/prs";

/** How far back the contributors are counted: from the base's newest commit, so a repo left a while still reads the same. */
const CONTRIBUTED = 90 * 86_400_000;
/** How many of them Overview shows. */
const TOP = 5;

/**
 * Each repo's base counted, by the base's tip: its commits, and who made them, the two that walk its history, asked again only once
 * the base moves, so Overview's read again on every change an agent writes costs neither.
 */
const tallied = new Map<
  string,
  { tip: string; commits: string; shortlog: string }
>();

const QUERY =
  "query($owner: String!, $name: String!) { repository(owner: $owner, name: $name) { open: pullRequests(states: OPEN) { totalCount } merged: pullRequests(states: MERGED) { totalCount } closed: pullRequests(states: CLOSED) { totalCount } } }";

/** The top folder of the repo `root` is a submodule of; "" for none. */
export const superOf = (io: Io, root: string) =>
  io.git(["-C", root, "rev-parse", "--show-superproject-working-tree"]).then(
    (s) => s.trim(),
    () => ""
  );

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

/**
 * What Overview tells of the repo at `root` beyond its tree docs: its base's commits, its branches, its worktrees but its own folder,
 * its PRs as `prs` counted them; the repos `linked` to it, each with the branch it has out and its name when `served`; the repo it's
 * a submodule of and its upstream remote; and the five who made the most commits on the base in the 90 days to its newest.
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
    await run("for-each-ref", "--format=%(refname:short)", "refs/heads")
  )
    .split("\n")
    .filter(Boolean);
  const base = await baseOf(io, root, heads);
  // The base as git finds it: its branch here, else origin's, where a clone has no branch of its own for it
  const ref = heads.includes(base) ? base : `origin/${base}`;
  const [tip = "", when = ""] = (
    await line(run("log", "-1", "--format=%H %ct", ref))
  ).split(" ");
  const newest = Number(when);
  const tally = async () => {
    const was = tallied.get(root);
    if (tip && was?.tip === tip) {
      return was;
    }
    const [commits, shortlog] = await Promise.all([
      line(run("rev-list", "--count", ref)),
      newest
        ? line(
            run(
              "shortlog",
              "-sn",
              `--since=${new Date(newest * 1000 - CONTRIBUTED).toISOString()}`,
              ref
            )
          )
        : "",
    ]);
    if (tip && commits) {
      tallied.set(root, { tip, commits, shortlog });
    }
    return { commits, shortlog };
  };
  const [{ commits, shortlog }, trees, sup, upstream, related, counted] =
    await Promise.all([
      tally(),
      worktrees(io, root).catch(() => []),
      superOf(io, root),
      line(run("remote", "get-url", "upstream")),
      Promise.all(
        Object.entries(linked).map(async ([name, path]) => {
          const branch = await line(
            io.git(["-C", path, "symbolic-ref", "-q", "--short", "HEAD"])
          );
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
    branches: heads.length,
    worktrees: Math.max(0, trees.length - 1),
    ...(counted && { prs: counted }),
    related,
    ...((sup || url) && { parent }),
    contributors: shortlog
      .split("\n")
      .flatMap((l) => {
        const m = /^\s*(\d+)\t(.+)$/.exec(l);
        return m ? [{ name: m[2]!.trim(), commits: Number(m[1]) }] : [];
      })
      .slice(0, TOP),
  };
}
