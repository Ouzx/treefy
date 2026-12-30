import { CHIPS } from "@treefy/core";
import type { Reviewed, ReviewFile } from "@treefy/core";

import { applied, newerMark, tidy } from "../app/types";
import type { ReviewChange } from "../app/types";

// A workspace's review of a branch holds its inner repos', and an inner repo's is a part of the workspace's: the same entry, the same
// hunks, each path with the repo's own in front. The review file keeps each repo's under its path, as its marks were made; here they
// are read as one, whichever is open, and what is taken back in one is taken back in all (ADR-151)

/** Whether the repo at `inner` is the one at `outer`, or lies in it; "" is the home, which all lie in. */
const within = (inner: string, outer: string) =>
  outer === "" || `${inner}/`.startsWith(`${outer}/`);

/** How the repo at `to` names a path the repo at `from` names, one of them in the other; undefined for one outside it. */
function renamed(path: string, from: string, to: string): string | undefined {
  if (from === to) {
    return path;
  }
  /** The inner repo's path as the outer names it, with a slash. */
  const between = (inner: string, outer: string) =>
    `${outer ? inner.slice(outer.length + 1) : inner}/`;
  if (within(from, to)) {
    return `${between(from, to)}${path}`;
  }
  const mine = between(to, from);
  return path.startsWith(mine) ? path.slice(mine.length) : undefined;
}

/** A mark as another repo names it: its kind, `c:` or `n:`, then its path (marks.ts#changeMark, marks.ts#nodeMark); the one of the nodes whose chips alone changed has none. */
function markAs(mark: string, from: string, to: string): string | undefined {
  if (mark.startsWith(CHIPS)) {
    return mark;
  }
  const path = renamed(mark.slice(2), from, to);
  return path === undefined ? undefined : `${mark.slice(0, 2)}${path}`;
}

/** Where a flag's reason names a file of its own: a symbol or a node not in it, its lines, or the root tree (core's review/flags.ts). */
const REASONS = [
  /^(.*: no .+ in )(\S+)()$/,
  /^(.*: )(\S+)( has \d+ lines?)$/,
  /^(.*: the root tree, )(\S+)(, can't reach it)$/,
];
/** A flag's words as another repo's review has them: the path they start with, and the one its reason names. */
function flagAs(words: string, from: string, to: string): string | undefined {
  const [, before = words, path = "", after = ""] =
    REASONS.map((x) => x.exec(words)).find(Boolean) ?? [];
  const as = renamed(before, from, to);
  return as === undefined
    ? undefined
    : `${as}${path && (renamed(path, from, to) ?? path)}${after}`;
}

/** A record's entries under the names another repo has for them; those it has none for left out. */
const under = <T>(
  record: Record<string, T>,
  name: (key: string) => string | undefined,
  value: (x: T) => T = (x) => x
): Record<string, T> =>
  Object.fromEntries(
    Object.entries(record).flatMap(([k, x]) => {
      const as = name(k);
      return as === undefined ? [] : [[as, value(x)]];
    })
  );

/** The word that counts, of those said of an entry in the repos around one and in it, newest first: one holds until a newer is said of the same repo or of one around it. */
function standing<T extends { at: string }>(repo: string, said: [string, T][]) {
  const kept: [string, T][] = [];
  for (const [at, x] of said.toSorted(
    ([, a], [, b]) => Date.parse(b.at) - Date.parse(a.at)
  )) {
    // Said of a repo around this one, it is said of all of this one
    const of = within(repo, at) ? repo : at;
    if (!kept.some(([by]) => within(of, by))) {
      kept.push([of, x]);
    }
  }
  return kept.map(([, x]) => x);
}
const revs = (said: { rev: string }[]) =>
  [...new Set(said.flatMap((x) => x.rev.split(",")))].join(",");

/** An entry's reviews in the repos around one and in it, its own last, as that one reads them: its own names for each path. */
function joined(repo: string, all: [at: string, r: Reviewed][]): Reviewed {
  const marks: string[] = [];
  const marked: Reviewed["marked"] = {};
  const answers: Reviewed["answers"] = {};
  const sums: Reviewed["sums"] = {};
  for (const [at, r] of all) {
    const mark = (k: string) => markAs(k, at, repo);
    marks.push(...r.marks.flatMap((k) => mark(k) ?? []));
    for (const [k, m] of Object.entries(under(r.marked, mark))) {
      const file = m.file && renamed(m.file, at, repo);
      const from = m.from && renamed(m.from, at, repo);
      marked[k] = newerMark(marked[k], {
        ...m,
        // A head of a repo inside is no commit of this one, which couldn't diff from it
        ...(at !== repo && within(at, repo) && { rev: "" }),
        ...(file && { file }),
        ...(from && { from }),
      });
    }
    Object.assign(sums, under(r.sums ?? {}, mark));
    Object.assign(
      answers,
      under(r.answers, (k) => flagAs(k, at, repo))
    );
  }
  const said = <K extends "verdict" | "seen">(k: K) =>
    standing(
      repo,
      all.flatMap(([at, r]) =>
        r[k] ? [[at, r[k]] as [string, NonNullable<Reviewed[K]>]] : []
      )
    );
  const verdicts = said("verdict");
  // Changes asked for in any of them are asked for; else each approval, at the revisions it was given
  const verdict =
    verdicts.find((v) => v.kind === "changes") ??
    (verdicts[0] && { ...verdicts[0], rev: revs(verdicts) });
  const looks = said("seen");
  // As of the oldest look that counts: what was answered since is new to you
  const seen = looks.length
    ? { rev: revs(looks), at: looks.at(-1)!.at }
    : undefined;
  return tidy({ marks, marked, answers, sums, verdict, seen });
}

/** Whether two repos share their review: the same one, or one in the other. */
const near = (a: string, b: string) => within(a, b) || within(b, a);

/** Your review of each entry as the repo at a path reads it: its own, and what the repos around it and in it hold of the same entry. */
export function reviewAt(
  f: ReviewFile,
  repo: string
): Record<string, Reviewed> {
  const by = new Map<string, [string, Reviewed][]>();
  const others = Object.keys(f.projects).filter(
    (at) => at !== repo && near(at, repo)
  );
  for (const at of [...others, repo]) {
    for (const [e, r] of Object.entries(f.projects[at]?.entries ?? {})) {
      by.set(e, [...(by.get(e) ?? []), [at, r]]);
    }
  }
  return Object.fromEntries([...by].map(([e, all]) => [e, joined(repo, all)]));
}

/**
 * The review file after a change to an entry's review in the repo at a path. The change is kept there; what it takes back, a mark, an
 * answer or the verdict, goes from the repos around it and in it too. An answer written there replaces theirs, and a verdict those of
 * the repos in it, so none it stood over comes back once it's taken back.
 */
export function changedAt(
  f: ReviewFile,
  repo: string,
  c: ReviewChange
): ReviewFile {
  const { entry } = c;
  const put = (at: string, change: ReviewChange) => {
    const entries = f.projects[at]?.entries ?? {};
    return [
      at,
      { entries: { ...entries, [entry]: applied(entries[entry], change) } },
    ] as const;
  };
  const others = Object.keys(f.projects).filter(
    (at) => at !== repo && near(at, repo) && f.projects[at]!.entries[entry]
  );
  return {
    ...f,
    projects: {
      ...f.projects,
      ...Object.fromEntries([
        ...others.map((at) =>
          put(at, {
            entry,
            unmark: (c.unmark ?? []).flatMap((k) => markAs(k, repo, at) ?? []),
            answers: under(
              c.answers ?? {},
              (k) => flagAs(k, repo, at),
              () => ""
            ),
            ...((c.verdict === null || (c.verdict && within(at, repo))) && {
              verdict: null,
            }),
          })
        ),
        put(repo, c),
      ]),
    },
  };
}
