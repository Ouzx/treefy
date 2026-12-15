/** How often the app syncs a repo with its remote while it is open, and how long since the last before its window coming back does. */
export const SYNC_EVERY = 5 * 60_000;

/** What asks for a sync: the project opening, the app's clock, its window back at the front, or Read again. */
export type Why = "open" | "tick" | "front" | "asked";

/** Whether a sync is due now, the last asked for at `last` (none in this page yet): as its project opens and on Read again, always; else five minutes on. */
export const syncDue = (why: Why, last: number | undefined, now: number) =>
  why === "open" ||
  why === "asked" ||
  last === undefined ||
  now - last >= SYNC_EVERY;
