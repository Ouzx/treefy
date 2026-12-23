import { computed } from "@preact/signals";
import { lineOf, mergeOrder, taskOf, waitsOf } from "@treefy/core";
import type { TasksSaid } from "@treefy/core";

import type { Pr } from "../types";
import { folder } from "./inbox";
import { allPrs } from "./prs";
import { tasksHere } from "./tasks";

/** A piece of work with a PR open: its sentence, and its PRs in the order they merge. */
export interface Work {
  /** The name its branches share; of names linked by hand, the one the others joined. */
  id: string;
  /** What its agent says it does, else its first PR's title. */
  says: string;
  prs: Pr[];
  /** The ones here that merge before it. */
  after: string[];
  draft: boolean;
  /** The lines its PRs change. */
  size: number;
}

const EMOJI =
  /^(?:\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|\u200D|\uFE0F|\s)+/u;
/** A PR's title as a sentence, so a list of them reads as one: no emoji, `type(scope):` or `(scope)` before it, its first letter up. */
export function plain(title: string) {
  const words = title
    .replace(EMOJI, "")
    .replace(
      /^(?:(?:[a-z][\w-]*|\w[\w-]*\([^)]*\))!?:|\([A-Za-z][\w ,/-]*\):?)\s+(?=\S)/,
      ""
    )
    .replace(EMOJI, "");
  return words ? words[0]!.toUpperCase() + words.slice(1) : title;
}

const idOf = (p: Pr) => `${p.repo ?? ""}#${p.number}`;
/**
 * The branches of each repo that work lands on, though a PR takes them on to another: several PRs merged into one already, as into a
 * `dev` whose release PR is open. Nothing into it waits for that release.
 */
function landsOn(prs: readonly Pr[]) {
  const into = Map.groupBy(
    prs.filter((p) => p.state === "merged"),
    (p) => `${p.repo ?? ""}#${p.base}`
  );
  return (p: Pr) => (into.get(`${p.repo ?? ""}#${p.head}`)?.length ?? 0) > 1;
}

/**
 * The work with a PR open in the project's repos, in the order to merge it (ADR-139): the PRs of one branch name one piece, whichever
 * repos they're in, each piece after what it's stacked on and what its agent said it waits for, then the smallest first, drafts last.
 * A piece's own PRs come in the order its agent said its repos do, the workspace's own last, as it points at the others' commits.
 */
export function worksOf(prs: readonly Pr[], tasks: TasksSaid): Work[] {
  const open = prs.filter(
    (p) => p.number && (p.state === "open" || p.state === "draft")
  );
  const base = landsOn(prs);
  /** The PRs among `all` a PR is stacked on, as the atlas has it (modules/prs/prs.ts#prGraph). */
  const under = (p: Pr, all: readonly Pr[]) =>
    all.filter((x) => x.id === p.parent && !base(x));
  // A fork's branch is its own, whatever its name
  const workOf = (p: Pr) => (p.fork ? p.id : taskOf(tasks.links, p.head));
  const groups = Map.groupBy(open, workOf);
  const works = [...groups].map(([id, its]): Work => {
    const line = lineOf(tasks, id);
    const said = line?.repos ?? [];
    const place = (p: Pr) => {
      const at = said.indexOf(folder(p.repo));
      return p.repo ? (at === -1 ? said.length : at) : said.length + 1;
    };
    const order = mergeOrder(
      its.map((p) => ({
        id: idOf(p),
        after: under(p, its).map(idOf),
        size: place(p),
        p,
      }))
    ).map((x) => x.p);
    const waits = [
      ...its.flatMap((p) => under(p, open).map(workOf)),
      ...waitsOf(tasks, id).map((b) => taskOf(tasks.links, b)),
    ];
    return {
      id,
      says: line?.says ?? plain(order[0]!.title),
      prs: order,
      after: [...new Set(waits)].filter((x) => x !== id && groups.has(x)),
      draft: its.every((p) => p.state === "draft"),
      size: its.reduce((n, p) => n + p.additions + p.deletions, 0),
    };
  });
  return mergeOrder(works);
}

/** The project's, by its PRs and lines as last read. */
export const works = computed(() => worksOf(allPrs.value, tasksHere()));
