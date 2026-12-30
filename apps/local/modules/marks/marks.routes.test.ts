import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";

import { git, repo } from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import { start, fixture } from "../../shared/fixture";

describe("your review, kept for every app", () => {
  const AT = "2026-11-25T10:00:00.000Z";
  const LATER = "2026-11-25T11:00:00.000Z";
  const CODE = "c:src/job.ts:1x";
  const NODE = "n:docs/job.md#send it:2y";
  const DONE = {
    rev: "h1",
    at: AT,
    file: "src/job.ts",
    from: "src/old.ts",
    lines: ["-a", "+b"],
    whole: 1,
    gone: true as const,
  };
  /** Posts a change to a review, or with `merge` entries to merge in, as the app does: JSON, unless headers say otherwise. */
  const poster =
    (send: Awaited<ReturnType<typeof start>>["send"]) =>
    (
      body: unknown,
      merge = false,
      headers: Record<string, string> = { "content-type": "application/json" }
    ) =>
      send(
        "POST",
        merge ? "/api/marks/merge" : "/api/marks",
        typeof body === "string" ? body : JSON.stringify(body),
        headers
      );
  const fileOf = (dir: string) =>
    JSON.parse(readFileSync(`${dir}/.git/treefy/review.json`, "utf-8"));

  test("/api/marks: GET reads each entry's review, or one's; POST changes one, marks made and taken back, answers, the verdict, when you looked; all in .git/treefy/review.json", async () => {
    const dir = fixture();
    const { send, json } = await start(dir);
    const post = poster(send);
    expect(await json("/api/marks")).toEqual({});
    const made = await post({
      entry: "branch:wt/send",
      mark: { [CODE]: DONE, [NODE]: { rev: "h1", at: AT } },
    });
    expect([made.status, await made.json()]).toEqual([
      200,
      {
        "branch:wt/send": {
          marks: [CODE, NODE],
          marked: { [CODE]: DONE, [NODE]: { rev: "h1", at: AT } },
          answers: {},
        },
      },
    ]);
    await post({ entry: "branch:wt/send", answers: { "Why 50?": "a limit" } });
    await post({
      entry: "branch:wt/send",
      unmark: [NODE],
      verdict: { kind: "approved", rev: "h1", at: AT },
      seen: { rev: "h1", at: LATER },
    });
    await post({ entry: "commit:c1", answers: { "Why?": "because" } });
    const send1 = {
      marks: [CODE],
      marked: { [CODE]: DONE },
      answers: { "Why 50?": "a limit" },
      verdict: { kind: "approved", rev: "h1", at: AT },
      seen: { rev: "h1", at: LATER },
    };
    expect(await json("/api/marks?entry=branch%3Awt%2Fsend")).toEqual({
      "branch:wt/send": send1,
    });
    expect(await json("/api/marks?entry=branch%3Agone")).toEqual({});
    // The repo's own entries under its path from the home's root, "" for the home's own
    expect(fileOf(dir)).toEqual({
      version: 1,
      projects: {
        "": {
          entries: {
            "branch:wt/send": send1,
            "commit:c1": {
              marks: [],
              marked: {},
              answers: { "Why?": "because" },
            },
          },
        },
      },
    });
    // An empty answer removes it; a null verdict clears it
    const cleared = await post({
      entry: "branch:wt/send",
      answers: { "Why 50?": "" },
      verdict: null,
    });
    expect(await cleared.json()).toEqual({
      "branch:wt/send": {
        marks: [CODE],
        marked: { [CODE]: DONE },
        answers: {},
        seen: { rev: "h1", at: LATER },
      },
    });
    // What each mark remembers: the newest 400; the marks themselves all stay
    const many = Object.fromEntries(
      Array.from({ length: 401 }, (_, i) => [
        `c:a.ts:${i}`,
        { rev: "h2", at: new Date(Date.parse(LATER) + i * 1000).toISOString() },
      ])
    );
    const sums = { "c:a.ts:0": "a".repeat(64), "c:gone:1": "b".repeat(64) };
    const all = (
      await (await post({ entry: "branch:many", mark: many, sums })).json()
    )["branch:many"];
    // And the sum of each, what's remembered of it or not
    expect(all.sums).toEqual({ "c:a.ts:0": sums["c:a.ts:0"] });
    expect([
      all.marks.length,
      Object.keys(all.marked).length,
      "c:a.ts:0" in all.marked,
      "c:a.ts:400" in all.marked,
    ]).toEqual([401, 400, false, true]);
  });

  test("POST /api/marks takes only a change as JSON: anything else is refused, another site's too, and nothing is written", async () => {
    const dir = fixture();
    const { send } = await start(dir);
    const post = poster(send);
    const status = async (
      body: unknown,
      merge = false,
      headers?: Record<string, string>
    ) => {
      const r = await post(body, merge, headers);
      expect((await r.json()).error).toBeTypeOf("string");
      return r.status;
    };
    const ok = { entry: "branch:wt/send", mark: { [CODE]: DONE } };
    expect(await status(ok, false, { "content-type": "text/plain" })).toBe(415);
    expect(await status(ok, false, {})).toBe(415);
    expect(await status(ok, true, {})).toBe(415);
    for (const site of ["cross-site", "same-site"]) {
      expect(
        await status(ok, false, {
          "content-type": "application/json",
          "Sec-Fetch-Site": site,
        })
      ).toBe(403);
    }
    const bad: unknown[] = [
      '{"entry":',
      "[]",
      "null",
      { entry: "branch:wt/send" },
      { ...ok, extra: 1 },
      ...["", "x".repeat(513), 7, undefined].map((entry) => ({ ...ok, entry })),
      { ...ok, mark: [CODE] },
      { ...ok, mark: { [CODE]: { ...DONE, at: "yesterday" } } },
      { ...ok, mark: { [CODE]: { ...DONE, rev: 7 } } },
      { ...ok, mark: { [CODE]: { ...DONE, file: "../x.ts" } } },
      { ...ok, mark: { [CODE]: { ...DONE, lines: [1] } } },
      { ...ok, mark: { [CODE]: { ...DONE, whole: 0 } } },
      { ...ok, mark: { [CODE]: { ...DONE, from: "../x.ts" } } },
      { ...ok, mark: { [CODE]: { ...DONE, gone: false } } },
      { ...ok, mark: { [CODE]: { ...DONE, color: "red" } } },
      { ...ok, mark: { "": DONE } },
      { ...ok, sums: { [CODE]: "short" } },
      { ...ok, sums: [CODE] },
      { entry: "branch:wt/send", unmark: CODE },
      { entry: "branch:wt/send", unmark: [7] },
      { entry: "branch:wt/send", answers: { "Why?": 7 } },
      { entry: "branch:wt/send", answers: { "Why?": "x".repeat(20_001) } },
      { entry: "branch:wt/send", verdict: { kind: "fine", rev: "h1", at: AT } },
      { entry: "branch:wt/send", verdict: { kind: "approved", at: AT } },
      { entry: "branch:wt/send", seen: { rev: "h1" } },
      { entry: "branch:wt/send", seen: null },
    ];
    for (const body of bad) {
      expect([body, await status(body)]).toEqual([body, 400]);
    }
    for (const body of [
      "[]",
      { "branch:wt/send": { marks: [CODE] } },
      { "branch:wt/send": { marks: [7], marked: {}, answers: {} } },
      { "": { marks: [], marked: {}, answers: {} } },
      {
        "branch:wt/send": {
          marks: [],
          marked: {},
          answers: {},
          verdict: null,
        },
      },
    ]) {
      expect([body, await status(body, true)]).toEqual([body, 400]);
    }
    expect(existsSync(`${dir}/.git/treefy/review.json`)).toBe(false);
  });

  test("POST /api/marks takes an empty list beside nothing else, as the app's undo of a check sends one: it changes nothing", async () => {
    const dir = fixture();
    const post = poster((await start(dir)).send);
    for (const body of [
      { entry: "branch:wt/send", mark: {} },
      { entry: "branch:wt/send", unmark: [] },
    ]) {
      const r = await post(body);
      expect([body, r.status, await r.json()]).toEqual([
        body,
        200,
        { "branch:wt/send": { marks: [], marked: {}, answers: {} } },
      ]);
    }
  });

  test("POST /api/marks/merge merges a browser's review in: every mark of both, the newer of what a mark remembers, of the verdict and of when you looked; the file's answers kept", async () => {
    const dir = fixture();
    const { send, json } = await start(dir);
    const post = poster(send);
    await post({
      entry: "branch:wt/send",
      mark: { [CODE]: { ...DONE, at: LATER } },
      answers: { "Why 50?": "the file's" },
      verdict: { kind: "changes", rev: "h1", at: AT },
      seen: { rev: "h2", at: LATER },
    });
    const merged = await post(
      {
        "branch:wt/send": {
          marks: [CODE, NODE],
          marked: { [CODE]: DONE, [NODE]: { rev: "h1", at: AT } },
          answers: { "Why 50?": "the browser's", "Why 60?": "too" },
          verdict: { kind: "approved", rev: "h2", at: LATER },
          seen: { rev: "h1", at: AT },
        },
        "commit:c1": { marks: [NODE], marked: {}, answers: {} },
      },
      true
    );
    const want = {
      "branch:wt/send": {
        marks: [CODE, NODE],
        marked: {
          [CODE]: { ...DONE, at: LATER },
          [NODE]: { rev: "h1", at: AT },
        },
        answers: { "Why 50?": "the file's", "Why 60?": "too" },
        verdict: { kind: "approved", rev: "h2", at: LATER },
        seen: { rev: "h2", at: LATER },
      },
      "commit:c1": { marks: [NODE], marked: {}, answers: {} },
    };
    expect([merged.status, await merged.json()]).toEqual([200, want]);
    expect(await json("/api/marks")).toEqual(want);
    // Merged again, nothing changes
    await post(want, true);
    expect(await json("/api/marks")).toEqual(want);
  });

  test("a workspace and a submodule served as a repo of its own read one review: each mark kept where it was made, in the home's file, and taken back from both", async () => {
    const top = repo({ "README.md": "workspace\n" });
    git(
      top,
      "submodule",
      "add",
      "-q",
      repo({ "src/job.ts": "export const load = () => 1\n" }),
      "lib"
    );
    git(top, "commit", "-qm", "add lib");
    const { send, json, connect } = await start(top);
    expect((await (await connect({ path: `${top}/lib` })).json()).name).toBe(
      "lib"
    );
    const inLib = async (body: object) =>
      (
        await send("POST", "/api/marks?project=lib", JSON.stringify(body), {
          "content-type": "application/json",
        })
      ).json();
    const entry = "branch:x";
    const there = "c:lib/src/job.ts:1x";
    await poster(send)({
      entry,
      mark: { [there]: { ...DONE, file: "lib/src/job.ts" } },
      seen: { rev: "t1,l1", at: AT },
    });
    // The answer is the whole of it, the workspace's mark under the repo's own path
    expect(await inLib({ entry, mark: { [NODE]: DONE } })).toEqual({
      [entry]: {
        marks: [CODE, NODE],
        marked: { [CODE]: DONE, [NODE]: DONE },
        answers: {},
        seen: { rev: "t1,l1", at: AT },
      },
    });
    const marks = async (project = "") =>
      (await json(`/api/marks${project}`))[entry].marks;
    // Its own marks last, as the page adds one
    expect(await marks()).toEqual(["n:lib/docs/job.md#send it:2y", there]);
    const kept = () =>
      Object.fromEntries(
        Object.entries(
          fileOf(top).projects as Record<
            string,
            { entries: Record<string, { marks: string[] }> }
          >
        ).map(([k, v]) => [k, v.entries[entry]?.marks])
      );
    expect(kept()).toEqual({ "": [there], lib: [NODE] });
    await inLib({ entry, unmark: [CODE, NODE] });
    expect([await marks(), await marks("?project=lib"), kept()]).toEqual([
      [],
      [],
      { "": [], lib: [] },
    ]);
    expect(existsSync(`${top}/.git/modules/lib/treefy`)).toBe(false);
  });

  test("a file of another version, or not JSON, is neither read nor written over", async () => {
    const dir = fixture();
    const { send, get } = await start(dir);
    mkdirSync(`${dir}/.git/treefy`, { recursive: true });
    for (const text of ['{"version":2,"projects":{}}', "{"]) {
      writeFileSync(`${dir}/.git/treefy/review.json`, text);
      expect((await get("/api/marks")).status).toBe(500);
      const r = await poster(send)({
        entry: "branch:x",
        mark: { [CODE]: DONE },
      });
      expect([
        r.status,
        readFileSync(`${dir}/.git/treefy/review.json`, "utf-8"),
      ]).toEqual([500, text]);
    }
  });
});
