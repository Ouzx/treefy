import { readdirSync, readFileSync, rmSync, utimesSync } from "node:fs";

import { titleOfTask } from "@treefy/core";
import { branch, git, repo, scratch, write } from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import { prune, pruneOld, stale } from "./clean";
import { io } from "./io";
import {
  answers,
  doubts,
  home,
  opened,
  saveImage,
  saveNote,
  STORE,
} from "./notes";
import { joined, joinTask, nameTask, tasksSaid } from "./tasks";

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
  // As the server writes one: when it was built and from what, a line, then what it holds
  const review = (target: unknown) =>
    `{"built":1,"stamp":"s"}\n${JSON.stringify({ target, files: [] })}`;
  // One of hundreds of megabytes says what it's of at its start, all that's read of it: here the rest was never written
  const cut = (target: unknown) => review(target).slice(0, -5);
  write(store, {
    version: "1\n",
    [`tours/${at("branch:wt/send")}`]: "{}",
    [`tours/${at("branch:wt/old")}`]: "{}",
    [`prereviews/${at("branch:wt/old")}`]: "{}",
    [`prereviews/${at(`worktree:${deleted}`)}`]: "{}",
    [`messages/${at("branch:wt/old")}`]: "{}",
    [`messages/${at("branch:wt/send")}`]: "{}",
    [`lines/${at("branch:wt/old")}`]: "{}",
    [`lines/${at("branch:wt/send")}`]: "{}",
    "tours/notes.txt": "not a tour",
    "tours/%E0%A4%A.json": "{}",
    "cache/v1/r1/review-a.json": cut({
      kind: "branch",
      name: "wt/old",
      bases: { "": "main", 'a"}b': "x{" },
    }),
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
  test("tours, pre-reviews, messages, lines of the merge order and review copies of changes that are gone, doubts no change holds, sessions with no note but the active one", async () => {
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
        path: `lines/${at("branch:wt/old")}`,
        why: "the place in the merge order of branch:wt/old, a branch that's gone",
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

  test("a link of a branch that's gone goes, the other branches' stay", async () => {
    const { dir, store } = fixture();
    joinTask(store, "wt/send", "wt/old");
    joinTask(store, "wt/gone", "wt/old");
    const links = async () =>
      (await stale(store, dir)).flatMap((s) => (s.link ? [s.why] : []));
    expect(await links()).toEqual([
      "the link of wt/gone to wt/old's task, a branch that's gone",
    ]);
    prune(store, await stale(store, dir));
    expect(joined(store)).toEqual({ "wt/send": "wt/old" });
    git(dir, "branch", "-qD", "wt/send");
    await pruneOld(store, dir);
    expect(joined(store)).toEqual({});
  });

  test("a store not made yet has nothing stale", async () => {
    const dir = repo({ "src/job.ts": JOB });
    expect(await stale(`${dir}/.git/treefy`, dir)).toEqual([]);
  });
});

describe("prune: deletes what stale listed, never marks or notes", () => {
  test("a title the person gave outlives the branch it was given on while its task does, and a new branch of a gone one's name has none", async () => {
    const dir = repo({ "a.txt": "a\n" });
    branch(dir, "wt/send", { "b.txt": "b\n" });
    branch(dir, "wt/docs", { "c.txt": "c\n" });
    const { store } = await home(io, dir);
    const title = (b: string) => titleOfTask(tasksSaid(store), b);
    nameTask(store, "wt/docs", "Upload");
    joinTask(store, "wt/docs", "wt/send");
    expect(title("wt/send")).toBe("Upload");
    git(dir, "branch", "-qD", "wt/docs");
    // The app's own prune, at each start: links go however new
    await pruneOld(store, dir);
    expect(title("wt/send")).toBe("Upload");
    // Gone, its title stays a while: the timesheet still names what you read
    git(dir, "branch", "-qD", "wt/send");
    await pruneOld(store, dir);
    expect(title("wt/send")).toBe("Upload");
    prune(store, await stale(store, dir));
    branch(dir, "wt/send", { "d.txt": "d\n" });
    expect(title("wt/send")).toBeUndefined();
  });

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
            `lines/${at("branch:wt/old")}`,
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

  test("an answer to a flag goes with its piece of work: a branch that's gone, or a commit no checkout is at any more; the others stay", async () => {
    const { dir, store } = fixture();
    const head = git(dir, "rev-parse", "HEAD").trim();
    const past = git(dir, "rev-parse", "wt/send").trim();
    const kept = (of: string, days = 0) => ({
      id: "f1",
      of,
      flag: "a.ts: 1 hunk no node explains",
      why: "a log line",
      written: new Date(NOW - days * DAY).toISOString(),
    });
    const live = [kept("branch:wt/send", 40), kept(`commit:${head}..`)];
    const lost = [kept("branch:wt/old", 40), kept(`commit:${past}..`)];
    write(store, { "answers.json": json([...live, ...lost]) });
    const said = (await stale(store, dir)).filter((s) => s.answer);
    expect(said.map((s) => s.why)).toEqual([
      `the answer to "a.ts: 1 hunk no node explains" on branch:wt/old, a branch that's gone`,
      `the answer to "a.ts: 1 hunk no node explains" on commit:${past}.., a commit no checkout is at any more`,
    ]);
    await pruneOld(store, dir);
    expect(answers(store)).toEqual([...live, lost[1]]);
    expect(prune(store, said)).toEqual(said);
    expect(answers(store)).toEqual(live);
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

  test("an image goes once no note holds it, open or resolved, a day after it was pasted: a draft may hold it, and undo bring its note back", async () => {
    const { dir, store } = fixture();
    const [held, done, loose, fresh, back] = Array.from({ length: 5 }, () =>
      saveImage(store, Buffer.from("GIF89a"))!
    );
    const aged = (name: string, days: number) => {
      const when = new Date(NOW - days * DAY);
      utimesSync(`${store}/images/${name}`, when, when);
    };
    for (const name of [held!, done!, loose!, back!]) {
      aged(name, 2);
    }
    saveNote(store, { ...note("h", "open"), images: [held!] });
    saveNote(store, {
      ...note("d", "done", "2026-12-02T09:00:00.000Z"),
      images: [done!],
    });
    const images = async () =>
      (await stale(store, dir)).filter((s) => s.path.startsWith("images/"));
    const list = await images();
    expect(list.map((s) => [s.path, s.why]).sort()).toEqual(
      [loose!, back!]
        .map((n) => [`images/${n}`, "an image no note holds"])
        .sort()
    );
    // A note took one of them since it was listed
    saveNote(store, { ...note("b", "open"), images: [back!] });
    expect(prune(store, list).map((s) => s.path)).toEqual([`images/${loose}`]);
    expect(readdirSync(`${store}/images`).sort()).toEqual(
      [held!, done!, fresh!, back!].sort()
    );
    // The app's own prune leaves one for 30 days
    saveNote(store, note("b", "open"));
    await pruneOld(store, dir);
    expect(readdirSync(`${store}/images`)).toContain(back);
    aged(back!, 31);
    // A session that doesn't read may hold any of them
    write(store, { "sessions/broken.json": "{" });
    expect(await images()).toEqual([]);
    rmSync(`${store}/sessions/broken.json`);
    await pruneOld(store, dir);
    expect(readdirSync(`${store}/images`)).not.toContain(back);
  });

  test("a temp file whose writer was killed goes a day after, wherever it is; one being written stays", async () => {
    const { dir, store } = fixture();
    const [left, now] = [
      [
        "links.json.41.tmp",
        "sessions/s1.json.41.tmp",
        "cache/v1/r1/a.json.41.tmp",
      ],
      ["sessions/s1.json.42.tmp"],
    ];
    write(store, Object.fromEntries([...left!, ...now!].map((f) => [f, "{"])));
    for (const f of left!) {
      utimesSync(
        `${store}/${f}`,
        new Date(NOW - 2 * DAY),
        new Date(NOW - 2 * DAY)
      );
    }
    const temp = (list: { path: string }[]) =>
      list
        .map((x) => x.path)
        .filter((f) => f.endsWith(".tmp"))
        .sort();
    const list = await stale(store, dir);
    expect(temp(list)).toEqual([...left!].sort());
    expect(temp(prune(store, list))).toEqual([...left!].sort());
    expect(files(store).filter((f) => f.endsWith(".tmp"))).toEqual(now);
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
