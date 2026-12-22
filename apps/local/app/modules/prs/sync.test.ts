import type { Review } from "@treefy/core";
import { describe, expect, test } from "vitest";

import { SYNC_EVERY } from "../../types";
import type { PrGraph, Source, Synced, Tasks } from "../../types";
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

test("synced, the app knows what the PR in each repo of a change answers, whatever page is open: a flag one of them answers isn't counted", async () => {
  // The store sets the page's theme on the document: a stand-in for the browser's
  Object.assign(globalThis, {
    document: {
      documentElement: {
        setAttribute() {},
        removeAttribute() {},
        style: { setProperty() {} },
        classList: { toggle() {} },
      },
    },
    screen: { width: 1440 },
  });
  const { name, src } = await import("../../store");
  const { excusedIn, openIn } = await import("../../shared/prs");
  const { sync } = await import("./Prs");
  const flag = {
    kind: "unexplained",
    file: "app/a.ts",
    hunks: [0],
    text: "app/a.ts: 1 hunk no node explains",
  } as const;
  const r = {
    repos: [
      { path: "", base: "a", head: "b" },
      { path: "app", base: "a", head: "b" },
    ],
    flags: [flag],
  } as unknown as Review;
  const entry = "branch:wt/a";
  const said = "- a.ts: 1 hunk no node explains → a call only";
  src.value = {
    prs: async () => ({ base: "main", source: "github", prs: [] }) as PrGraph,
    tasks: async () =>
      ({
        tasks: [
          {
            id: "wt/a",
            branches: [{ name: "wt/a", entry, rev: "" }],
            parts: [{ repo: "app", entry, pr: { said } }],
          },
        ],
        merged: [],
      }) as unknown as Tasks,
    sync: async (): Promise<Synced> => ({
      at: new Date().toISOString(),
      remote: true,
      moved: false,
    }),
  } as unknown as Source;
  name.value = "ws";
  expect(openIn(entry, r)).toHaveLength(1);
  await sync("ws", "open");
  expect(openIn(entry, r)).toEqual([]);
  // The reasons, worked out once for all the cards of a review
  const why = excusedIn(entry, r);
  expect([...why]).toEqual([["app/a.ts", "a call only"]]);
  expect(excusedIn(entry, r)).toBe(why);
});
