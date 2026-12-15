import { SYNC_EVERY } from "../../types";
import type { Synced } from "../../types";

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
