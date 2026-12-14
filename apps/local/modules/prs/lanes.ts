import type { Io } from "@treefy/core";

import type { Lane, Lanes } from "../../app/types";
import { commits, FORMAT, isoDate, worktrees } from "../../shared/data";
import { emojify } from "../../shared/emoji";
import { baseOf } from "./prs";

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
      "--format=%(refname:short)%00%(objectname)%00%(objectname:short)%00%(subject)%00%(authorname)%00%(authordate:iso-strict)",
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
  // The base as git finds it: its branch here, else origin's
  const ref = refs.some(([h]) => h === base) ? base : `origin/${base}`;
  const line = commits(
    await run("log", "--first-parent", `-n${most}`, FORMAT, ref).catch(() => "")
  );
  const others = refs.filter(([h]) => h !== base);
  const at = new Map<string, string[]>();
  for (const [h, tip] of others) {
    at.set(tip!, [...(at.get(tip!) ?? []), h!]);
  }
  const out = await worktrees(io, root);
  const list: Lane[] = [];
  for (const [name, rev, short, subject, author, date] of others.slice(
    0,
    most
  )) {
    const fork = (await run("merge-base", ref, rev!).catch(() => "")).trim();
    if (!fork) {
      continue;
    }
    const [behind = 0, ahead = 0] = (
      await run("rev-list", "--left-right", "--count", `${ref}...${rev}`)
    )
      .trim()
      .split(/\s+/)
      .map(Number);
    // Built on another branch: its tip the nearest commit under this one's, along its first parents
    const chain = (
      await run("rev-list", "--first-parent", "-n100", `${ref}..${rev}`)
    )
      .split("\n")
      .filter(Boolean);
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
