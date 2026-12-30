import { plural } from "../../shared/util";
import { SYNC_EVERY } from "../../types";
import type { Pr, Synced } from "../../types";

/** What asks for a sync: the project opening, the app's clock, its window back at the front, or Read again. */
export type Why = "open" | "tick" | "front" | "asked";

/**
 * Whether a sync is due now, the last at `last` (none in this page yet): as its project opens and on Read again, always; else
 * SYNC_EVERY on, counted from the sync's own time, so a tab is due as the server stops answering it again.
 */
export const syncDue = (why: Why, last: number | undefined, now: number) =>
  why === "open" ||
  why === "asked" ||
  last === undefined ||
  now - last >= SYNC_EVERY;

/** Whether the page reads the project again after a sync: unless it says it moved none of the remote's branches here. */
export const rereads = (s: Synced) => s.moved !== false;

/** What a Refresh asked by hand found, in a line (ADR-171): why it failed, else what's new, else that nothing is. */
export function foundBy(
  s: Synced,
  before: readonly Pr[],
  after: readonly Pr[],
  /** Whether the page read the PRs again: else `after` is what it had. */
  read = true
) {
  if (s.error) {
    const [why] = s.error.split("\n");
    return s.failed ? `Not all fetched: ${why}` : `Refresh failed: ${why}`;
  }
  const said = (p: Pr) => `${p.state} ${p.base} ${p.title}`;
  const was = new Map(before.map((p) => [p.id, said(p)]));
  const prs = after.filter((p) => p.number && was.get(p.id) !== said(p)).length;
  const news = [
    ...(s.commits ? [plural(s.commits, "new commit")] : []),
    // Read for the first time, they're not news
    ...(before.length && prs ? [`${plural(prs, "PR")} new or changed`] : []),
  ];
  if (!read) {
    return `${news.join(", ") || "Nothing new in git"}, but the PRs couldn't be read again`;
  }
  if (news.length) {
    return news.join(", ");
  }
  if (s.moved) {
    return "No new commit, but the remote's branches changed";
  }
  return s.remote
    ? "Everything is up to date"
    : "Read again: there's no remote to fetch";
}
