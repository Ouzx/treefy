import { describe, expect, test } from "vitest";

import { SYNC_EVERY } from "../../types";
import { rereads, syncDue } from "./sync";

describe("when the app syncs a repo with its remote (ADR-117)", () => {
  const now = Date.parse("2026-12-15T12:00:00Z");

  test("as its project opens, always", () => {
    expect(syncDue("open", undefined, now)).toBe(true);
    expect(syncDue("open", now - 1000, now)).toBe(true);
  });

  test("every five minutes while the app is open, and as its window comes back to the front five minutes or more after the last", () => {
    expect(SYNC_EVERY).toBe(5 * 60_000);
    for (const why of ["tick", "front"] as const) {
      expect(syncDue(why, undefined, now)).toBe(true);
      expect(syncDue(why, now - SYNC_EVERY + 1000, now)).toBe(false);
      expect(syncDue(why, now - SYNC_EVERY, now)).toBe(true);
      expect(syncDue(why, now - 3 * SYNC_EVERY, now)).toBe(true);
    }
  });

  test("Read again, at once", () => {
    expect(syncDue("asked", now - 1000, now)).toBe(true);
  });

  test("the project read again after a sync unless it says it moved none of the remote's branches here: no remote, nothing brought, or the last sync answered again", () => {
    const at = "2026-12-15T12:00:00.000Z";
    expect(rereads({ at, remote: true, moved: true })).toBe(true);
    expect(rereads({ at, remote: true, moved: false })).toBe(false);
    expect(rereads({ at, remote: false, moved: false })).toBe(false);
    // The server never answered: read again, as before
    expect(rereads({ at, remote: true, error: "offline" })).toBe(true);
  });
});
