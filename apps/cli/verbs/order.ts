import { basename, join } from "node:path";

import { each, plural, submodules, taskOf, worksOf } from "@treefy/core";
import type { Work } from "@treefy/core";
import type { Pr } from "@treefy/local/app/types";
import { clash, gh, graphIn, prGraph } from "@treefy/local/modules/prs/prs";
import type { Gh } from "@treefy/local/modules/prs/prs";
import { io } from "@treefy/local/shared/io";
import { home } from "@treefy/local/shared/notes";
import { arrange, arranged, tasksSaid } from "@treefy/local/shared/tasks";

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
  await each(pairs, 8, async ([a, b]) => {
    if ((await clash(io, join(root, a!.repo), a!.at, b!.at)).length) {
      out.get(a!.id)!.add(b!.id);
      out.get(b!.id)!.add(a!.id);
    }
  });
  return out;
}

/** A piece of work as an agent weighs it against the others: its branch, what it does, its PRs and size, and what ties it to another. */
function entry(
  w: Work<Pr>,
  i: number,
  root: string,
  clash: ReadonlySet<string>
) {
  const nameOf = (p: Pr) => `${basename(p.repo ?? root)}#${p.number}`;
  const opened = w.prs.map((p) => p.created).sort()[0]!;
  // One whose commits were never fetched can't be merged here to see
  const unseen = w.prs.filter((p) => p.commits === undefined);
  return [
    `${i + 1}. ${w.id}: ${w.says}`,
    `   ${[
      w.prs.map(nameOf).join(", then "),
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
          `   conflicts not checked for ${unseen.map(nameOf).join(", ")}, as its commits aren't here: git fetch in its repo, then ask again`,
        ]
      : []),
  ];
}

/** Whether a piece of work waits for another, through what others wait for too. */
function waits(works: readonly Work[], from: string, to: string) {
  const seen = new Set<string>();
  const left = [from];
  while (left.length) {
    const at = works.find((w) => w.id === left.pop());
    for (const id of at?.after ?? []) {
      if (id === to) {
        return true;
      }
      if (!seen.has(id)) {
        seen.add(id);
        left.push(id);
      }
    }
  }
  return false;
}

/**
 * The merge order the person reads on Overview (ADR-146): every piece of work with a PR open, in every repo of the workspace, as the app
 * lists it. Given branches, the first to merge first, the order is that one from now on, and is given back; one that would put work
 * before what it's stacked on, or what its agent said it waits for, is refused, and nothing changes; two that wait for each other hold
 * nobody. While GitHub doesn't answer for a repo, its work's places are kept as they were.
 */
export async function orderText(
  dir: string,
  names: readonly string[] = [],
  run: Gh = gh
) {
  const { root, store } = await home(io, dir);
  const inner = (await submodules(io, root)).map(([, prefix]) =>
    prefix.slice(0, -1)
  );
  const graphs = await each(["", ...inner], 6, async (repo) => {
    const g = await prGraph(io, join(root, repo), run);
    return repo ? graphIn(repo, g) : g;
  });
  if (graphs.every((g) => g.source === "local")) {
    throw new Error(
      "GitHub didn't say which PRs are open: the merge order is of those, so check gh auth status, then ask again"
    );
  }
  const silent = graphs
    .filter((g) => g.source === "local")
    .map((g) => basename(g.repo ?? root));
  const prs = graphs.flatMap((g) => g.prs);
  const read = () => worksOf(prs, tasksSaid(store));
  let works = read();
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
          !waits(works, id, w.id)
      );
      if (late !== undefined) {
        throw new Error(
          `${w.id} can't merge before ${late}, which it's stacked on or said to wait for: put ${late} first`
        );
      }
    }
    arrange(store, order, sessionHere());
    works = read();
  } else if (works.length === 1 && !works[0]!.placed && !silent.length) {
    // The only one has its place
    arrange(store, [works[0]!.id], sessionHere());
    works = read();
  }
  const quiet = silent.length
    ? [
        `GitHub didn't answer for ${silent.join(", ")}, or it isn't on GitHub: its PRs aren't here, their places kept.`,
      ]
    : [];
  if (!works.length) {
    return `${["No PR is open here, so there's nothing to merge.", ...quiet].join("\n")}\n`;
  }
  const loose = works.filter((w) => !w.placed).length;
  const same = await clashes(works, root);
  return `${[
    `The merge order, as the person reads it: ${plural(works.length, "piece")} of work, the first to merge first.`,
    ...works.flatMap((w, i) => entry(w, i, root, same.get(w.id)!)),
    ...quiet,
    ...(works.length > 1
      ? [
          `${loose ? `${loose === works.length ? "Nobody arranged it yet, so it goes by size. " : `${loose} not placed yet, last. `}` : ""}Arrange it whole: treefy order ${works
            .slice(0, 2)
            .map((w) => w.id)
            .join(
              " "
            )}${works.length > 2 ? " …" : ""}, every branch above, the first to merge first.`,
        ]
      : []),
  ].join("\n")}\n`;
}
