import { readdirSync, readFileSync, rmSync, utimesSync } from "node:fs";

import { branch, git, repo, scratch, write } from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import { prune, pruneOld, stale } from "./clean";
import { doubts, opened, saveNote, STORE } from "./notes";
import { joined, joinTask } from "./tasks";

const JOB =
  "export function send(batch: string[]) {\n  return batch.length\n}\n";
const DAY = 86_400_000;
const NOW = Date.now();

const doubt = (id: string, line: string, created: number) => ({
  id,
  file: "src/job.ts",
  line: 2,
  lines: [line],
  why: "I guessed it",
  created: new Date(created).toISOString(),
});
const note = (id: string, session: string, resolved?: string) => ({
  id,
  session,
  entry: "branch:wt/send",
  at: {},
  text: "A note.",
  created: "2026-12-01T09:00:00.000Z",
  ...(resolved && { resolved }),
});
const json = (data: unknown) => JSON.stringify(data);
const at = (name: string) => `${encodeURIComponent(name)}.json`;

/**
 * A repo whose branch wt/send is there and wt/old deleted, with a worktree whose folder was deleted, and a store holding a file of each
 * kind: some of changes that are gone, the rest never stale. The ones in `old` were last written 31 days ago.
 */
function fixture() {
  const dir = repo({ "src/job.ts": JOB });
  branch(dir, "wt/send", {
    "src/job.ts": JOB.replace("batch.length", "batch.length > 0"),
  });
  branch(dir, "wt/old", {
    "src/job.ts": JOB.replace("batch.length", "batch.length > 5"),
  });
  git(dir, "branch", "-qD", "wt/old");
  const deleted = `${scratch()}/wt-deleted`;
  git(dir, "worktree", "add", "-q", "-b", "wt/deleted", deleted);
  rmSync(deleted, { recursive: true });
  const store = `${dir}/.git/treefy`;
  const review = (target: unknown) => json({ target, files: [] });
  write(store, {
    version: "1\n",
    [`tours/${at("branch:wt/send")}`]: "{}",
    [`tours/${at("branch:wt/old")}`]: "{}",
    [`prereviews/${at("branch:wt/old")}`]: "{}",
    [`prereviews/${at(`worktree:${deleted}`)}`]: "{}",
    [`messages/${at("branch:wt/old")}`]: "{}",
    [`messages/${at("branch:wt/send")}`]: "{}",
    [`cards/${at("branch:wt/old")}`]: "{}",
    [`cards/${at("branch:wt/send")}`]: "{}",
    [`proofs/${at("branch:wt/old")}`]: "[]",
    [`proofs/${at("branch:wt/send")}`]: "[]",
    "tours/notes.txt": "not a tour",
    "tours/%E0%A4%A.json": "{}",
    "cache/v1/r1/review-a.json": review({ kind: "branch", name: "wt/old" }),
    "cache/v1/r1/review-b.json": review({ kind: "branch", name: "wt/send" }),
    "cache/v1/r1/review-c.json": "{",
    "cache/v1/r1/project.json": "{}",
    "doubts.json": json([
      doubt("held", "  return batch.length > 0", NOW - 40 * DAY),
      doubt("old", "  return batch.length > 5", NOW - 40 * DAY),
      doubt("new", "  return batch.length > 5", NOW),
    ]),
    "sessions/open.json": json([note("a", "open")]),
    "sessions/done.json": json([note("b", "done", "2026-12-02T09:00:00.000Z")]),
    "sessions/empty.json": "[]",
    "sessions/shown.json": "[]",
    "sessions/active": "shown\n",
    "review.json": json({ version: 1, projects: {} }),
    "links.json": "[]",
    "linked.json": "{}",
  });
  const old = [
    `tours/${at("branch:wt/old")}`,
    "cache/v1/r1/review-a.json",
    "sessions/empty.json",
    "sessions/shown.json",
    "review.json",
    "links.json",
  ];
  for (const f of old) {
    utimesSync(
      `${store}/${f}`,
      (NOW - 31 * DAY) / 1000,
      (NOW - 31 * DAY) / 1000
    );
  }
  return { dir, store, deleted };
}

/** Every file in a folder, from it, sorted. */
const files = (dir: string): string[] =>
  readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((f) => f.isFile())
    .map((f) => `${f.parentPath}/${f.name}`.slice(dir.length + 1))
    .sort();

describe("stale: what no change here uses any more, and what's never touched", () => {
  test("tours, pre-reviews, messages, cards, runs and review copies of changes that are gone, doubts no change holds, sessions with no note but the active one", async () => {
    const { dir, store, deleted } = fixture();
    expect(await stale(store, dir)).toEqual([
      {
        path: `tours/${at("branch:wt/old")}`,
        why: "the tour of branch:wt/old, a branch that's gone",
        at: expect.any(Number),
      },
      {
        path: `prereviews/${at("branch:wt/old")}`,
        why: "the pre-review of branch:wt/old, a branch that's gone",
        at: expect.any(Number),
      },
      {
        path: `prereviews/${at(`worktree:${deleted}`)}`,
        why: `the pre-review of worktree:${deleted}, a worktree that's gone`,
        at: expect.any(Number),
      },
      {
        path: `messages/${at("branch:wt/old")}`,
        why: "the review message of branch:wt/old, a branch that's gone",
        at: expect.any(Number),
      },
      {
        path: `cards/${at("branch:wt/old")}`,
        why: "the task card of branch:wt/old, a branch that's gone",
        at: expect.any(Number),
      },
      {
        path: `proofs/${at("branch:wt/old")}`,
        why: "the runs of branch:wt/old, a branch that's gone",
        at: expect.any(Number),
      },
      {
        path: "doubts.json",
        doubt: "old",
        why: "doubt old on src/job.ts:2, which no change here holds",
        at: NOW - 40 * DAY,
      },
      {
        path: "doubts.json",
        doubt: "new",
        why: "doubt new on src/job.ts:2, which no change here holds",
        at: NOW,
      },
      {
        path: "sessions/empty.json",
        why: "a session with no note, not the active one",
        at: expect.any(Number),
      },
      {
        path: "cache/v1/r1/review-a.json",
        why: "a copy of the review of branch:wt/old, a branch that's gone",
        at: expect.any(Number),
      },
    ]);
  });

  test("last written before a time: only what was, a doubt by when it was written", async () => {
    const { dir, store } = fixture();
    expect(
      (await stale(store, dir, NOW - 30 * DAY)).map((s) => s.doubt ?? s.path)
    ).toEqual([
      `tours/${at("branch:wt/old")}`,
      "old",
      "sessions/empty.json",
      "cache/v1/r1/review-a.json",
    ]);
  });

  test("a task's card and runs are there while a branch of it is, whichever it's named after; a link of a branch that's gone goes", async () => {
    const { dir, store } = fixture();
    const of = async () =>
      (await stale(store, dir))
        .filter((s) => /cards|proofs|tasks/.test(s.path))
        .map((s) => [s.path, s.link, s.why]);
    // wt/old is merged and deleted; the work it's one task with goes on
    joinTask(store, "wt/send", "wt/old");
    joinTask(store, "wt/gone", "wt/old");
    expect(await of()).toEqual([
      [
        "tasks.json",
        "wt/gone",
        "the link of wt/gone to wt/old's task, a branch that's gone",
      ],
    ]);
    prune(store, await stale(store, dir));
    expect(joined(store)).toEqual({ "wt/send": "wt/old" });
    git(dir, "branch", "-qD", "wt/send");
    expect((await of()).map(([path, link]) => link ?? path)).toEqual([
      `cards/${at("branch:wt/old")}`,
      `cards/${at("branch:wt/send")}`,
      `proofs/${at("branch:wt/old")}`,
      `proofs/${at("branch:wt/send")}`,
      "wt/send",
    ]);
    await pruneOld(store, dir);
    expect(joined(store)).toEqual({});
  });

  test("the link of a branch that's gone stays while the card its task shows is that branch's", async () => {
    const { dir, store } = fixture();
    rmSync(`${store}/cards/${at("branch:wt/send")}`);
    joinTask(store, "wt/old", "wt/send");
    const of = async () =>
      (await stale(store, dir)).map((s) => s.link ?? s.path);
    expect(await of()).not.toContain("wt/old");
    expect(await of()).not.toContain(`cards/${at("branch:wt/old")}`);
    write(store, { [`cards/${at("branch:wt/send")}`]: "{}" });
    expect(await of()).toContain("wt/old");
  });

  test("a store not made yet has nothing stale", async () => {
    const dir = repo({ "src/job.ts": JOB });
    expect(await stale(`${dir}/.git/treefy`, dir)).toEqual([]);
  });
});

describe("prune: deletes what stale listed, never marks or notes", () => {
  test("the files deleted, the doubts dropped from doubts.json; marks, notes, the active session, links and the rest kept", async () => {
    const { dir, store, deleted } = fixture();
    const before = files(store);
    const list = await stale(store, dir);
    expect(prune(store, list)).toEqual(list);
    expect(files(store)).toEqual(
      before.filter(
        (f) =>
          ![
            `tours/${at("branch:wt/old")}`,
            `prereviews/${at("branch:wt/old")}`,
            `prereviews/${at(`worktree:${deleted}`)}`,
            `messages/${at("branch:wt/old")}`,
            `cards/${at("branch:wt/old")}`,
            `proofs/${at("branch:wt/old")}`,
            "sessions/empty.json",
            "cache/v1/r1/review-a.json",
          ].includes(f)
      )
    );
    expect(doubts(store).map((d) => d.id)).toEqual(["held"]);
    expect(readFileSync(`${store}/sessions/open.json`, "utf-8")).toBe(
      json([note("a", "open")])
    );
  });

  test("a session that got a note since it was listed is kept, and not said deleted", async () => {
    const { dir, store } = fixture();
    const list = await stale(store, dir);
    saveNote(store, note("c", "empty"));
    const done = prune(store, list);
    expect(done.map((s) => s.path)).not.toContain("sessions/empty.json");
    expect(done).toHaveLength(list.length - 1);
    expect(files(store)).toContain("sessions/empty.json");
  });

  test("the app's prune: only what's stale and was last written over 30 days ago", async () => {
    const { dir, store } = fixture();
    const before = files(store);
    await pruneOld(store, dir);
    expect(files(store)).toEqual(
      before.filter(
        (f) =>
          ![
            `tours/${at("branch:wt/old")}`,
            "sessions/empty.json",
            "cache/v1/r1/review-a.json",
          ].includes(f)
      )
    );
    expect(doubts(store).map((d) => d.id)).toEqual(["held", "new"]);
  });

  test("a newer store is never pruned: it says to update treefy, and deletes nothing", async () => {
    const { dir, store } = fixture();
    write(store, { version: `${STORE + 1}\n` });
    opened(store);
    const before = files(store);
    await expect(pruneOld(store, dir)).rejects.toThrow(/update treefy/);
    expect(files(store)).toEqual(before);
  });
});
