import { join } from "node:path";

import { plural, taskOf, waitsFor, waitsOf, worksOf } from "@treefy/core";
import type { Work } from "@treefy/core";
import type { Pr } from "@treefy/local/app/types";
import { clash, clashAhead, gh } from "@treefy/local/modules/prs/prs";
import type { Gh } from "@treefy/local/modules/prs/prs";
import { io } from "@treefy/local/shared/io";
import { arrange, arranged, tasksSaid } from "@treefy/local/shared/tasks";

import { misused, read, show } from "../shared/command";
import type { Command } from "../shared/command";
import { nameOf, prsHere } from "../shared/prs";
import { sessionHere } from "../shared/repo";

/** The commit a PR's head is at, as GitHub has it. */
const headOf = (p: Pr) => p.sha ?? p.tip;

/** The pieces of work whose PRs change the same lines as another's, by git's merge of the two heads, each repo's PRs with its own. */
async function clashes(works: readonly Work<Pr>[], root: string) {
  const all = works.flatMap((w) =>
    w.prs.flatMap((p) => {
      const at = headOf(p);
      return at && p.commits !== undefined
        ? [{ id: w.id, repo: p.repo ?? "", at }]
        : [];
    })
  );
  const pairs = all.flatMap((a, i) =>
    all
      .slice(i + 1)
      .flatMap((b) => (a.repo === b.repo && a.id !== b.id ? [[a, b]] : []))
  );
  const out = new Map(works.map((w) => [w.id, new Set<string>()]));
  for (const [repo, its] of Map.groupBy(pairs, ([a]) => a!.repo)) {
    await clashAhead(
      join(root, repo),
      its.map(([a, b]) => [a!.at, b!.at])
    );
  }
  for (const [a, b] of pairs) {
    if ((await clash(io, join(root, a!.repo), a!.at, b!.at)).length) {
      out.get(a!.id)!.add(b!.id);
      out.get(b!.id)!.add(a!.id);
    }
  }
  return out;
}

/** A piece of work as an agent weighs it against the others: its branch, what it does, its PRs and size, and what ties it to another. */
function entry(
  w: Work<Pr>,
  i: number,
  root: string,
  clash: ReadonlySet<string>
) {
  const named = (p: Pr) => nameOf(p, root);
  const opened = w.prs.map((p) => p.created).sort()[0]!;
  // One whose commits were never fetched can't be merged here to see
  const unseen = w.prs.filter((p) => p.commits === undefined);
  return [
    `${i + 1}. ${w.id}: ${w.says}`,
    `   ${[
      w.prs.map(named).join(", then "),
      `+${w.added} −${w.removed}`,
      ...(w.commits === undefined ? [] : [plural(w.commits, "commit")]),
      `opened ${opened.slice(0, 10)}`,
      ...(w.draft ? ["a draft"] : []),
      ...(w.placed ? [] : ["not placed yet"]),
    ].join(" · ")}`,
    ...(w.after.length ? [`   merges after ${w.after.join(", ")}`] : []),
    ...(clash.size
      ? [`   changes the same lines as ${[...clash].join(", ")}`]
      : []),
    ...(unseen.length
      ? [
          `   conflicts not checked for ${unseen.map(named).join(", ")}, as its commits aren't here: git fetch in its repo, then ask again`,
        ]
      : []),
  ];
}

/**
 * The merge order the person reads on Overview (ADR-146): every piece of work with a PR open, in every repo of the workspace, as the app
 * lists it, each with what it conflicts with. Given branches, the first to merge first, the order is that one from now on; one that
 * would put work before what it's stacked on, or what its agent said it waits for, is refused, and nothing changes; two that wait for
 * each other hold nobody. While GitHub doesn't answer for a repo, its work's places are kept as they were.
 */
async function orderOf(dir: string, names: readonly string[], run: Gh) {
  const { root, store, prs, silent, none } = await prsHere(dir, run);
  if (none) {
    throw new Error(
      "GitHub didn't say which PRs are open: the merge order is of those, so check gh auth status, then ask again"
    );
  }
  const listed = () => worksOf(prs, tasksSaid(store));
  let works = listed();
  if (names.length) {
    const { links } = tasksSaid(store);
    const given = [...new Set(names.map((b) => taskOf(links, b)))];
    const unknown = given.find((id) => !works.some((w) => w.id === id));
    if (unknown !== undefined) {
      throw new Error(
        `no PR of ${unknown} is open here${silent.length ? ` (GitHub didn't answer for ${silent.join(", ")})` : ""}: the order is of ${works.map((w) => w.id).join(", ") || "none yet"}`
      );
    }
    // One left out that had a place keeps it after them; with a repo unread, one that isn't here may be that repo's, so it stays too
    const order = [
      ...given,
      ...arranged(store).filter(
        (id) =>
          !given.includes(taskOf(links, id)) &&
          (silent.length > 0 || works.some((w) => w.id === taskOf(links, id)))
      ),
    ];
    for (const w of works.filter((x) => order.includes(x.id))) {
      const late = w.after.find(
        (id) =>
          (given.includes(w.id) || given.includes(id)) &&
          order.indexOf(id) > order.indexOf(w.id) &&
          !waitsFor(works, id, w.id)
      );
      if (late !== undefined) {
        throw new Error(
          // Stacked on it, there's no other way; said so, its words can be taken back
          waitsOf(tasksSaid(store), w.id).some((b) => taskOf(links, b) === late)
            ? `${w.id} can't merge before ${late}, which its agent said it waits for: put ${late} first, or, where it no longer does, say what it still waits for, none with nothing: treefy task set ${w.id} --after none`
            : `${w.id} can't merge before ${late}, which it's stacked on: put ${late} first`
        );
      }
    }
    arrange(store, order, sessionHere());
    works = listed();
  } else if (works.length === 1 && !works[0]!.placed && !silent.length) {
    // The only one has its place
    arrange(store, [works[0]!.id], sessionHere());
    works = listed();
  }
  return {
    root,
    works,
    silent,
    same: await clashes(works, root),
  };
}

/** That order in words. */
export async function orderText(
  dir: string,
  names: readonly string[] = [],
  run: Gh = gh
) {
  return inWords(await orderOf(dir, names, run));
}
function inWords({
  root,
  works,
  silent,
  same,
}: Awaited<ReturnType<typeof orderOf>>) {
  const quiet = silent.length
    ? [
        `GitHub didn't answer for ${silent.join(", ")}, or it isn't on GitHub: its PRs aren't here, their places kept.`,
      ]
    : [];
  if (!works.length) {
    return `${["No PR is open here, so there's nothing to merge.", ...quiet].join("\n")}\n`;
  }
  const loose = works.filter((w) => !w.placed).length;
  return `${[
    `The merge order, as the person reads it: ${plural(works.length, "piece")} of work, the first to merge first.`,
    ...works.flatMap((w, i) => entry(w, i, root, same.get(w.id)!)),
    ...quiet,
    ...(works.length > 1
      ? [
          `${loose ? `${loose === works.length ? "Nobody arranged it yet, so it goes by size. " : `${loose} not placed yet, last. `}` : ""}Arrange it whole: treefy order set ${works
            .slice(0, 2)
            .map((w) => w.id)
            .join(
              " "
            )}${works.length > 2 ? " …" : ""}, every branch above, the first to merge first.`,
        ]
      : []),
  ].join("\n")}\n`;
}

export const order: Command = {
  name: "order",
  does: "the merge order of every PR open; given all the branches, the first first, it's that from now on",
  use: ["order [--json]", "order set <branch>...", "order <branch>..."],
  more: "Each piece of work with its PRs, its size and commits, what it merges after and whose lines it changes too: weigh those, then give the whole order back.\n--json, of each: id (its branch), says, prs, after, conflicts, placed, draft, added, removed, commits.",
  writes: (words) => words.some((w) => !w.startsWith("-")),
  async run(words, ctx) {
    const { values, rest } = read(words, {}, Infinity);
    const names = rest[0] === "set" ? rest.slice(1) : rest;
    if (rest.length !== names.length && !names.length) {
      return misused();
    }
    const found = await orderOf(ctx.dir, names, gh);
    return show(
      values.json,
      found.works.map((w) => ({ ...w, conflicts: [...found.same.get(w.id)!] })),
      () => inWords(found)
    );
  },
};
