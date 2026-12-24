import { basename, join } from "node:path";

import { each, plural, submodules, taskOf, worksOf } from "@treefy/core";
import type { Work } from "@treefy/core";
import type { Pr } from "@treefy/local/app/types";
import { gh, graphIn, prGraph } from "@treefy/local/modules/prs/prs";
import type { Gh } from "@treefy/local/modules/prs/prs";
import { io } from "@treefy/local/shared/io";
import { home } from "@treefy/local/shared/notes";
import { arrange, tasksSaid } from "@treefy/local/shared/tasks";

import { sessionHere } from "../shared/repo";

/** A piece of work as an agent weighs it against the others: its branch, what it does, its PRs and size, and what ties it to another. */
function entry(w: Work<Pr>, i: number, all: Work<Pr>[], root: string) {
  const heads = new Set(w.prs.map((p) => p.head));
  // Another's work that changes the same lines, as git's merge finds it; the base's conflicts are the PR's own
  const clash = [
    ...new Set(
      w.prs.flatMap((p) =>
        (p.conflicts ?? []).flatMap((c) => {
          const other = all.find(
            (x) => x !== w && x.prs.some((q) => q.head === c.with)
          );
          return other && !heads.has(c.with) ? [other.id] : [];
        })
      )
    ),
  ];
  const opened = w.prs.map((p) => p.created).sort()[0]!;
  return [
    `${i + 1}. ${w.id}: ${w.says}`,
    `   ${[
      w.prs
        .map((p) => `${basename(p.repo ?? root)}#${p.number}`)
        .join(", then "),
      `+${w.added} −${w.removed}`,
      ...(w.commits === undefined ? [] : [plural(w.commits, "commit")]),
      `opened ${opened.slice(0, 10)}`,
      ...(w.draft ? ["a draft"] : []),
      ...(w.placed ? [] : ["not placed yet"]),
    ].join(" · ")}`,
    ...(w.after.length ? [`   merges after ${w.after.join(", ")}`] : []),
    ...(clash.length
      ? [`   changes the same lines as ${clash.join(", ")}`]
      : []),
  ];
}

/**
 * The merge order the person reads on Overview (ADR-146): every piece of work with a PR open, in every repo of the workspace, as the app
 * lists it. Given branches, the first to merge first, the order is that one from now on, and is given back; one that would put work
 * before what it's stacked on, or what its agent said it waits for, is refused, and nothing changes.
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
  const prs = graphs.flatMap((g) => g.prs);
  const read = () => worksOf(prs, tasksSaid(store));
  let works = read();
  if (names.length) {
    const { links } = tasksSaid(store);
    const given = [...new Set(names.map((b) => taskOf(links, b)))];
    const unknown = given.find((id) => !works.some((w) => w.id === id));
    if (unknown !== undefined) {
      throw new Error(
        `no PR of ${unknown} is open here: the order is of ${works.map((w) => w.id).join(", ") || "none yet"}`
      );
    }
    // One left out that had a place keeps it after them
    const order = [
      ...given,
      ...works.flatMap((w) =>
        w.placed && !given.includes(w.id) ? [w.id] : []
      ),
    ];
    for (const w of works) {
      const late = w.after.find(
        (id) =>
          order.includes(w.id) &&
          order.includes(id) &&
          order.indexOf(id) > order.indexOf(w.id)
      );
      if (late !== undefined) {
        throw new Error(
          `${w.id} can't merge before ${late}, which it's stacked on or said to wait for: put ${late} first`
        );
      }
    }
    arrange(store, order, sessionHere());
    works = read();
  } else if (works.length === 1 && !works[0]!.placed) {
    // The only one has its place
    arrange(store, [works[0]!.id], sessionHere());
    works = read();
  }
  if (!works.length) {
    return "No PR is open here, so there's nothing to merge.\n";
  }
  const loose = works.filter((w) => !w.placed).length;
  return `${[
    `The merge order, as the person reads it: ${plural(works.length, "piece")} of work, the first to merge first.`,
    ...works.flatMap((w, i) => entry(w, i, works, root)),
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
