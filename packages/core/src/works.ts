// The merge order's pieces of work, from the PRs GitHub has open and what the agents say of them: the app draws it, `treefy order`
// prints it, both by these rules

import { lineOf, mergeOrder, taskOf, titleOfTask, waitsOf } from "./task";
import type { TasksSaid } from "./task";

/** What the merge order reads of a PR. */
export interface MergePr {
  id: string;
  number?: number;
  title: string;
  state: "open" | "draft" | "merged" | "closed" | "local";
  base: string;
  head: string;
  /** The PR or branch it's stacked on. */
  parent?: string;
  /** The repo it's in, by its path from the workspace's top; none for the workspace's own. */
  repo?: string;
  /** From another repo's branch: whatever its name, none of this one's. */
  fork?: true;
  additions: number;
  deletions: number;
  /** The commits it brings, where they're here to count. */
  commits?: number;
}

/** A piece of work with a PR open: its sentence, and its PRs in the order they merge. */
export interface Work<P extends MergePr = MergePr> {
  /** The name its branches share; of names linked by hand, the one the others joined. */
  id: string;
  /** The feature's name, as the person or its agent gave it. */
  title?: string;
  /** What its agent says it does, else its first PR's title. */
  says: string;
  prs: P[];
  /** The ones here that merge before it. */
  after: string[];
  draft: boolean;
  /** Whether an agent placed it in the order. */
  placed: boolean;
  added: number;
  removed: number;
  /** Its PRs' commits; none where any of them can't be counted. */
  commits?: number;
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

/** Each of these under its key, in their order: Map.groupBy, which the plugin's runtime has no types for. */
export function grouped<T>(all: readonly T[], by: (x: T) => string) {
  const out = new Map<string, T[]>();
  for (const x of all) {
    const key = by(x);
    const its = out.get(key);
    if (its) {
      its.push(x);
    } else {
      out.set(key, [x]);
    }
  }
  return out;
}

/** A repo's folder, by its path from the workspace's top. */
const folder = (repo = "") => repo.slice(repo.lastIndexOf("/") + 1);
const idOf = (p: MergePr) => `${p.repo ?? ""}#${p.number}`;

/**
 * The branches of each repo that work lands on, though a PR takes them on to another: several PRs merged into one already, as into a
 * `dev` whose release PR is open. Nothing into it waits for that release.
 */
function landsOn(prs: readonly MergePr[]) {
  const into = grouped(
    prs.filter((p) => p.state === "merged"),
    (p) => `${p.repo ?? ""}#${p.base}`
  );
  return (p: MergePr) =>
    (into.get(`${p.repo ?? ""}#${p.head}`)?.length ?? 0) > 1;
}

/**
 * The work with a PR open in the project's repos, in the order to merge it (ADR-139, ADR-146): the PRs of one branch name one piece,
 * whichever repos they're in, each piece after what it's stacked on and what its agent said it waits for, then as the agents arranged
 * them, the ones not placed yet last. A piece's own PRs come in the order its agent said its repos do, the workspace's own last, as it
 * points at the others' commits.
 */
export function worksOf<P extends MergePr>(
  prs: readonly P[],
  tasks: TasksSaid
): Work<P>[] {
  const open = prs.filter(
    (p) => p.number && (p.state === "open" || p.state === "draft")
  );
  const base = landsOn(prs);
  /** The PRs among `all` a PR is stacked on, as the atlas has it (modules/prs/prs.ts#prGraph). */
  const under = (p: P, all: readonly P[]) =>
    all.filter((x) => x.id === p.parent && !base(x));
  // A fork's branch is its own, whatever its name
  const workOf = (p: P) => (p.fork ? p.id : taskOf(tasks.links, p.head));
  const groups = grouped(open, workOf);
  // The places left once the ones that merged are gone, and what joined another counted as that one
  const places = new Map(
    [...new Set((tasks.order ?? []).map((b) => taskOf(tasks.links, b)))]
      .filter((id) => groups.has(id))
      .map((id, i) => [id, i])
  );
  const works = [...groups].map(([id, its]) => {
    const line = lineOf(tasks, id);
    const said = line?.repos ?? [];
    const place = (p: P) => {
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
    const added = its.reduce((n, p) => n + p.additions, 0);
    const removed = its.reduce((n, p) => n + p.deletions, 0);
    const title = titleOfTask(tasks, id);
    return {
      id,
      ...(title && { title }),
      says: line?.says ?? plain(order[0]!.title),
      prs: order,
      after: [...new Set(waits)].filter((x) => x !== id && groups.has(x)),
      draft: its.every((p) => p.state === "draft"),
      placed: places.has(id),
      added,
      removed,
      ...(its.every((p) => p.commits !== undefined) && {
        commits: its.reduce((n, p) => n + p.commits!, 0),
      }),
      place: places.get(id),
      size: added + removed,
    };
  });
  return mergeOrder(works).map(({ place: _, size: __, ...w }) => w);
}
