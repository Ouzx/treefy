import { join } from "node:path";

import { each, submodules } from "@treefy/core";
import type { Io } from "@treefy/core";

import type { Lane, Lanes } from "../../app/types";
import { commits, FORMAT, isoDate, worktrees } from "../../shared/data";
import { emojify } from "../../shared/emoji";
import { cutOf } from "../../shared/io";
import { known } from "../../shared/known";
import { baseOf, baseRef } from "./prs";

/**
 * Where a branch left the base, how far each is ahead since, and its newest commits past it: by the two tips, and where a shallow clone
 * is cut, as it never changes but for that.
 */
const placed = known<{
  fork: string;
  behind: number;
  ahead: number;
  chain: string[];
}>();

/**
 * Where the work stands, as `git log --graph` would draw it: the base's newest commits along its first parents, and each branch here
 * with the newest commits, `most` of them: where it left the base, how far ahead and behind it is, the branch whose tip it was built
 * on, and the worktree it's checked out in. A branch with no history in common with the base has no place on it.
 */
export async function lanes(io: Io, root: string, most = 30): Promise<Lanes> {
  const run = (...args: string[]) => io.git(["-C", root, ...args]);
  const refs = (
    await run(
      "for-each-ref",
      "--sort=-committerdate",
      "--format=%(refname:lstrip=2)%00%(objectname)%00%(objectname:short)%00%(subject)%00%(authorname)%00%(authordate:iso-strict)",
      "refs/heads"
    )
  )
    .split("\n")
    .filter(Boolean)
    .map((l) => l.split("\0").map((x, i) => (i === 5 ? isoDate(x) : x)));
  const base = await baseOf(
    io,
    root,
    refs.map(([h]) => h!)
  );
  const ref = await baseRef(
    io,
    root,
    base,
    refs.map(([h]) => h!)
  );
  const line = commits(
    await run("log", "--first-parent", `-n${most}`, FORMAT, ref).catch(() => "")
  );
  const top = line[0]?.rev ?? ref;
  const cut = await cutOf(root);
  const others = refs.filter(([h]) => h !== base);
  const at = new Map<string, string[]>();
  for (const [h, tip] of others) {
    at.set(tip!, [...(at.get(tip!) ?? []), h!]);
  }
  const out = await worktrees(io, root);
  const shown = others.slice(0, most);
  const places = await each(shown, 6, ([, rev]) =>
    placed(`${top} ${rev} ${cut}`, async () => {
      const fork = (await run("merge-base", top, rev!).catch(() => "")).trim();
      if (!fork) {
        return undefined;
      }
      const [counts, commits] = await Promise.all([
        run("rev-list", "--left-right", "--count", `${top}...${rev}`),
        run("rev-list", "--first-parent", "-n100", `${top}..${rev}`),
      ]);
      const [behind = 0, ahead = 0] = counts.trim().split(/\s+/).map(Number);
      return {
        fork,
        behind,
        ahead,
        chain: commits.split("\n").filter(Boolean),
      };
    })
  );
  const list: Lane[] = [];
  for (const [
    i,
    [name, rev, short, subject, author, date],
  ] of shown.entries()) {
    const place = places[i];
    if (!place) {
      continue;
    }
    const { fork, behind, ahead, chain } = place;
    // Built on another branch: its tip the nearest commit under this one's, along its first parents
    const own = chain.findIndex((c, i) => i > 0 && at.has(c));
    list.push({
      name: name!,
      tip: {
        rev: rev!,
        short: short!,
        subject: emojify(subject!),
        author: author!,
        date: date!,
      },
      fork,
      at: line.findIndex((c) => c.rev === fork),
      ahead,
      behind,
      ...(own > 0 && { on: at.get(chain[own]!)![0]!, own }),
      ...(out.has(name!) && { worktree: out.get(name!)! }),
    });
  }
  return {
    base,
    commits: line,
    lanes: list,
    more: Math.max(0, others.length - most),
  };
}

/** The same of a workspace: its own, and each repo's inside it, one that can't be read left out (ADR-171). */
export async function lanesHere(io: Io, root: string): Promise<Lanes> {
  const inner = await submodules(io, root).catch(() => []);
  const [own, inside] = await Promise.all([
    lanes(io, root),
    each(inner, 6, async ([, prefix]) => {
      const repo = prefix.slice(0, -1);
      const its = await lanes(io, join(root, repo)).catch(() => undefined);
      return its ? [{ ...its, repo }] : [];
    }),
  ]);
  const here = inside.flat();
  return { ...own, ...(here.length && { inside: here }) };
}
