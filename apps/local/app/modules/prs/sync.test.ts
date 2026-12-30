import type { Review } from "@treefy/core";
import { describe, expect, test } from "vitest";

import { SYNC_EVERY } from "../../types";
import type { Pr, PrGraph, Source, Synced } from "../../types";
import { foundBy, rereads, syncDue } from "./sync";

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

  test("asked by hand, it says what it found, or that there's nothing new, or what failed", () => {
    const at = { at: "", remote: true };
    const pr = (n: number, state = "open") =>
      ({ id: `pr:${n}`, number: n, state, title: "tea" }) as Pr;
    const say = (s: Partial<Synced>, after = [pr(1)], before = [pr(1)]) =>
      foundBy({ ...at, ...s }, before, after);
    expect(say({ moved: true, commits: 2 })).toBe("2 new commits");
    expect(say({ moved: true, commits: 1 }, [pr(1, "merged"), pr(2)])).toBe(
      "1 new commit, 2 PRs new or changed"
    );
    expect(say({})).toBe("Everything is up to date");
    expect(say({}, [pr(1)], [])).toBe("Everything is up to date");
    expect(say({ moved: true, commits: 0 })).toMatch(/No new commit, but/);
    expect(say({ remote: false })).toMatch(/no remote/);
    expect(say({ error: "origin didn't answer in 60 s\nmore" })).toBe(
      "Refresh failed: origin didn't answer in 60 s"
    );
    expect(say({ error: "tea: no way in", failed: ["tea"] })).toBe(
      "Not all fetched: tea: no way in"
    );
  });

  test("Read again, at once", () => {
    expect(syncDue("asked", now - 1000, now)).toBe(true);
  });

  test("the PRs not read again are said so, never up to date by the ones shown before", () => {
    const s = { at: "", remote: true, moved: false };
    expect(foundBy(s, [], [], false)).toBe(
      "Nothing new in git, but the PRs couldn't be read again"
    );
    expect(foundBy({ ...s, commits: 2 }, [], [], false)).toBe(
      "2 new commits, but the PRs couldn't be read again"
    );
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
  const { name, src, toasts } = await import("../../store");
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
    prsInside: async () =>
      [
        {
          repo: "app",
          prs: [{ repo: "app", number: 7, state: "open", entry, said }],
        },
      ] as unknown as PrGraph[],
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
  // Refresh by hand, a repo's PRs or its own not read again
  for (const of of ["prs", "prsInside"] as const) {
    const was = src.value;
    src.value = { ...was, [of]: () => Promise.reject(new Error("no")) };
    await sync("ws", "asked");
    expect(toasts.value.at(-1)!.text).toMatch(/PRs couldn't be read again$/);
    src.value = was;
  }
});
