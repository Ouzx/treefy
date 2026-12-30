import type { Review } from "@treefy/core";
import { revOf } from "@treefy/core";

import { docView } from "../../shared/derive";
import { groupOf, rowsOf, sortOf } from "../../shared/inbox";
import type { Row, Sorted } from "../../shared/inbox";
import { units } from "../../shared/marks";
import { allPrs, graphOf, headsOf, prsHere, remotes } from "../../shared/prs";
import {
  go,
  loadReview,
  marksIn,
  name,
  notes,
  project,
  route,
  src,
  toast,
} from "../../store";
import type { Pr } from "../../types";
import { isNews } from "../prs/Prs";
import { seen, verdicts } from "../review/Verdict";

/** A row of the inbox, sorted: its section, why, next action, and the date it sorts by. */
export type Sorting = Row & { sorted: Sorted; date?: string };

/** Every change of a review marked reviewed here: its marks read once per review. */
const all = new WeakMap<Review, string[]>();
export function markedAll(entry: string, r: Review) {
  let keys = all.get(r);
  if (!keys) {
    all.set(
      r,
      (keys = units(
        r,
        r.docs.map((d) => docView(r, d))
      ).all)
    );
  }
  const mine = marksIn(entry, r);
  return keys.length > 0 && keys.every((k) => mine.has(k));
}

/** A change sorted by whose move it waits on, by its review as read in `read`; none for one that waits on no one. */
export function sorting(
  row: Row,
  read: ReadonlyMap<string, Review>,
  now = Date.now()
): Sorting | undefined {
  const { entry, prs } = row;
  const id = entry?.id;
  const r = id ? read.get(id) : undefined;
  const sorted = sortOf(
    {
      kind: entry ? (entry.target.kind as "branch" | "worktree") : "pr",
      prs,
      ...(entry?.date && { date: entry.date }),
      ...(row.dirty && { dirty: true }),
      ...(entry?.stale && { stale: entry.stale }),
      ...(id && {
        rev: r && revOf(r),
        heads: headsOf(r),
        notes: notes.value.filter((n) => n.entry === id),
        seen: seen.value[id],
        verdict: verdicts.value[id],
        marked: !!r && markedAll(id, r),
      }),
      ...(!entry && { news: prs.some(isNews) }),
      into: prs.some((x) => {
        const g = graphOf(x);
        return x.head === g?.base || !!g?.prs.some((q) => q.base === x.head);
      }),
    },
    now
  );
  if (!sorted) {
    return undefined;
  }
  // The newest of what each of its PRs says
  const last = (of: (x: Pr) => string | undefined) =>
    prs
      .flatMap((x) => of(x) ?? [])
      .sort()
      .at(-1);
  const date =
    sorted.section === "merged"
      ? last((x) => x.closed)
      : (entry?.date ?? last((x) => x.updated) ?? last((x) => x.created));
  return { ...row, sorted, ...(date && { date }) };
}

/**
 * Opens the next change of Overview's Your turn, in its order, after the one open, each review read first if it wasn't; else says none
 * is. By the same sorting, so it never opens one Overview says waits on your agent.
 */
export async function nextYours() {
  const entries = project.value?.entries ?? [];
  // Those origin alone has a PR for too, as the inbox lists them
  const by = prsHere();
  const rows = rowsOf(
    entries,
    allPrs.value,
    remotes.value.filter((e) => by.has(e.id))
  ).filter((r) => r.entry);
  const here = route.value.entry;
  const find = async (again: boolean) => {
    const read = new Map(
      (
        await Promise.all(
          rows.map(async ({ id }) => {
            const r = await (
              again
                ? src.value.review(name.value, id, undefined, true)
                : loadReview(id)
            ).catch(() => undefined);
            return r ? [[id, r] as const] : [];
          })
        )
      ).flat()
    );
    const yours =
      groupOf(rows.flatMap((row) => sorting(row, read) ?? [])).find(
        ([s]) => s === "yours"
      )?.[1] ?? [];
    const at = yours.findIndex((x) => x.id === here);
    return [...yours.slice(at + 1), ...yours.slice(0, Math.max(0, at))].find(
      (x) => x.id !== here && read.has(x.id)
    );
  };
  // By the copies kept; one its agent moved since shows only in a new read, so none waits only once each is read anew
  const mine = (await find(false)) ?? (await find(true));
  if (!mine) {
    return toast("No other change waits on you");
  }
  go({ view: "review", entry: mine.id });
  toast(`Your turn: ${mine.entry!.label}, ${mine.sorted.why}`);
}
