import { execFile } from "node:child_process";
import {
  existsSync,
  lutimesSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import {
  commit,
  git,
  repo,
  scratch,
  t,
  write,
} from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import type { Note, Reviewed, Tour } from "../app/types";
import { io } from "./io";
import {
  activate,
  active,
  answers,
  changeAnswers,
  changeNote,
  deleteNote,
  edit,
  home,
  listing,
  markRead,
  notes,
  opened,
  putText,
  renameSession,
  resolveNote,
  reviewed,
  saveNote,
  saveReviewed,
  saveTour,
  sessionList,
  sessions,
  setResolved,
  STORE,
  tour,
  writable,
} from "./notes";

const note = (
  id: string,
  session: string,
  created: string,
  text = "a note"
): Note => ({
  id,
  session,
  entry: "branch:wt/send",
  at: { file: "src/job.ts", lines: [1, 3] },
  text,
  created,
});

describe("home", () => {
  test("a plain repo is its own home: its root, and a folder in its git folder", async () => {
    const dir = write(repo({ "a.ts": "a\n" }), { "src/b.ts": "b\n" });
    expect(await home(io, dir)).toEqual({
      root: dir,
      store: `${dir}/.git/treefy`,
    });
    expect(await home(io, `${dir}/src`)).toEqual({
      root: dir,
      store: `${dir}/.git/treefy`,
    });
  });

  test("a linked worktree's home is its main checkout", async () => {
    const dir = repo({ "a.ts": "a\n" });
    const other = `${scratch()}/wt-x`;
    git(dir, "worktree", "add", "-q", "-b", "wt/x", other);
    expect(await home(io, other)).toEqual({
      root: dir,
      store: `${dir}/.git/treefy`,
    });
  });

  test("a submodule, one inside it and a worktree of it: the outermost superproject", async () => {
    const inner = repo({ "i.ts": "i\n" });
    const lib = repo({ "l.ts": "l\n" });
    git(lib, "submodule", "add", "-q", inner, "inner");
    commit(lib, {}, "add inner");
    const ws = repo({ ".gitignore": "worktrees/\n" });
    git(ws, "submodule", "add", "-q", lib, "lib");
    git(ws, "submodule", "update", "-q", "--init", "--recursive");
    commit(ws, {}, "add lib");
    git(
      `${ws}/lib`,
      "worktree",
      "add",
      "-q",
      "-b",
      "wt/x",
      `${ws}/worktrees/wt-lib-x`
    );
    // Their git folders are in the workspace's: .git/modules/lib, .git/modules/lib/modules/inner
    expect(git(`${ws}/lib/inner`, "rev-parse", "--git-common-dir").trim()).toBe(
      `${ws}/.git/modules/lib/modules/inner`
    );
    for (const dir of [
      `${ws}/lib`,
      `${ws}/lib/inner`,
      `${ws}/worktrees/wt-lib-x`,
    ]) {
      expect(await home(io, dir)).toEqual({
        root: ws,
        store: `${ws}/.git/treefy`,
      });
    }
  });

  test("a submodule that keeps its git folder in its checkout, as adding an existing clone leaves it, and a worktree of it", async () => {
    const lib = repo({ "l.ts": "l\n" });
    const ws = repo({ ".gitignore": "worktrees/\n" });
    git(ws, "clone", "-q", lib, "lib");
    git(ws, "submodule", "add", "-q", lib, "lib");
    commit(ws, {}, "add lib");
    git(
      `${ws}/lib`,
      "worktree",
      "add",
      "-q",
      "-b",
      "wt/x",
      `${ws}/worktrees/wt-lib-x`
    );
    expect(statSync(`${ws}/lib/.git`).isDirectory()).toBe(true);
    for (const dir of [`${ws}/lib`, `${ws}/worktrees/wt-lib-x`]) {
      expect(await home(io, dir)).toEqual({
        root: ws,
        store: `${ws}/.git/treefy`,
      });
    }
  });

  test("a submodule checked out in a worktree of its superproject: the superproject, whose store stays when the worktree goes", async () => {
    const lib = repo({ "l.ts": "l\n" });
    const ws = repo({ "a.ts": "a\n" });
    git(ws, "submodule", "add", "-q", lib, "lib");
    commit(ws, {}, "add lib");
    const other = `${scratch()}/wt-x`;
    git(ws, "worktree", "add", "-q", "-b", "wt/x", other);
    git(other, "submodule", "update", "-q", "--init");
    // Its git folder is in that worktree's own: .git/worktrees/wt-x/modules/lib
    expect(git(`${other}/lib`, "rev-parse", "--git-common-dir").trim()).toBe(
      `${ws}/.git/worktrees/wt-x/modules/lib`
    );
    for (const dir of [other, `${other}/lib`]) {
      expect(await home(io, dir)).toEqual({
        root: ws,
        store: `${ws}/.git/treefy`,
      });
    }
  });

  test("a repo whose git folder isn't its .git: a bare clone's worktree and one kept elsewhere, each its own root", async () => {
    const from = repo({ "a.ts": "a\n" });
    const at = scratch();
    git(at, "clone", "-q", "--bare", from, "kettle.git");
    git(`${at}/kettle.git`, "worktree", "add", "-q", "-b", "wt/x", `${at}/x`);
    expect(await home(io, `${at}/x`)).toEqual({
      root: `${at}/x`,
      store: `${at}/kettle.git/treefy`,
    });
    git(at, "init", "-q", `--separate-git-dir=${at}/apart.git`, "apart");
    expect(await home(io, `${at}/apart`)).toEqual({
      root: `${at}/apart`,
      store: `${at}/apart.git/treefy`,
    });
  });

  test("outside a repo, it says so", async () => {
    await expect(home(io, scratch())).rejects.toThrow(/not a git repository/);
  });
});

describe("the store", () => {
  test("a review session: its notes oldest first in a file of its own, replaced whole in one write, resolved and deleted in any session", () => {
    const store = `${scratch()}/treefy`;
    expect(notes(store, "s1")).toEqual([]);
    saveNote(store, note("late", "s1", "2026-11-25T10:00:00.000Z"));
    saveNote(store, note("early", "s1", "2026-11-25T09:00:00.000Z"));
    saveNote(store, note("other", "s2", "2026-11-25T08:00:00.000Z"));
    expect(notes(store, "s1").map((n) => n.id)).toEqual(["early", "late"]);
    expect(notes(store, "s2").map((n) => n.id)).toEqual(["other"]);

    // Replaced by id: a new file renamed over the old one, so a reader never sees half of it, and no temp file is left
    const file = `${store}/sessions/s1.json`;
    const before = statSync(file).ino;
    expect(
      saveNote(store, note("late", "s1", "2026-11-25T10:00:00.000Z", "changed"))
    ).toEqual(note("late", "s1", "2026-11-25T10:00:00.000Z", "changed"));
    expect(statSync(file).ino).not.toBe(before);
    expect(readdirSync(`${store}/sessions`).sort()).toEqual([
      "s1.json",
      "s2.json",
    ]);
    expect(notes(store, "s1").map((n) => [n.id, n.text])).toEqual([
      ["early", "a note"],
      ["late", "changed"],
    ]);

    const done = resolveNote(store, "other", "Made it a setting.");
    expect(done).toEqual({
      ...note("other", "s2", "2026-11-25T08:00:00.000Z"),
      resolved: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
      reply: "Made it a setting.",
    });
    expect(Date.now() - Date.parse(done.resolved!)).toBeLessThan(60_000);
    expect(notes(store, "s2")[0]).toEqual(done);
    expect(() => resolveNote(store, "nope")).toThrow("no note nope");
    // A second agent handed the same note doesn't write over the first one's reply, unless you opened it again
    expect(() => resolveNote(store, "other", "I did it too.")).toThrow(
      "note other is resolved already, with the reply: Made it a setting."
    );
    expect(notes(store, "s2")[0]).toEqual(done);
    setResolved(store, "other", false);
    expect(resolveNote(store, "other", "Done over.").reply).toBe("Done over.");

    expect(deleteNote(store, "late")).toBe(true);
    expect(deleteNote(store, "late")).toBe(false);
    expect(notes(store, "s1").map((n) => n.id)).toEqual(["early"]);
  });

  test("writers in other processes at once lose nothing: the app's saves and the CLI's resolves, each a change of the whole file under its lock", async () => {
    const store = `${scratch()}/treefy`;
    for (let i = 0; i < 40; i++) {
      saveNote(
        store,
        note(
          `seed-${i}`,
          "s1",
          new Date(Date.UTC(2026, 10, 1, 0, 0, i)).toISOString()
        )
      );
    }
    // Each writer a process of its own, as the app's server, treefy notes --resolve and treefy mcp are; all start at once
    const writer = `${scratch()}/writer.ts`;
    writeFileSync(
      writer,
      t(
        `import { resolveNote, saveNote } from ${JSON.stringify(join(import.meta.dirname, "notes.ts"))};`,
        "const [store, who, at] = process.argv.slice(2);",
        "while (Date.now() < Number(at)) {}",
        "for (let i = 0; i < 40; i++) {",
        '  if (who === "resolver") resolveNote(store, `seed-${i}`, "done");',
        '  else saveNote(store, { id: `${who}-${i}`, session: "s1", entry: "branch:wt/send", at: {}, text: "a note", created: new Date(Date.UTC(2026, 10, 2, 0, 0, i)).toISOString() });',
        "}",
        ""
      )
    );
    const at = String(Date.now() + 1500);
    await Promise.all(
      ["a", "b", "c", "resolver"].map(
        (who) =>
          new Promise((done, failed) =>
            execFile("bun", [writer, store, who, at], (err, _out, said) =>
              err ? failed(new Error(said || err.message)) : done(undefined)
            )
          )
      )
    );
    const all = notes(store, "s1");
    expect(all).toHaveLength(160);
    expect(
      all
        .filter((n) => n.resolved)
        .map((n) => n.id)
        .sort()
    ).toEqual(Array.from({ length: 40 }, (_, i) => `seed-${i}`).sort());
    // The locks gone with their writers, and no temp file left
    expect(readdirSync(`${store}/sessions`)).toEqual(["s1.json"]);
  });

  test.each([
    ["as a link to nothing, once it is old,", -60_000],
    ["dated ahead, as by a clock set back since,", 3_600_000],
  ])(
    "a lock left behind %s is taken over, never waited on forever",
    async (_, off) => {
      const store = `${scratch()}/treefy`;
      mkdirSync(`${store}/sessions`, { recursive: true });
      const lock = `${store}/sessions/s1.json.lock`;
      symlinkSync(`${store}/nowhere`, lock);
      const made = new Date(Date.now() + off);
      lutimesSync(lock, made, made);
      // In a process of its own, as the server is: a writer that spins never ends, and is stopped
      const writer = `${scratch()}/writer.ts`;
      writeFileSync(
        writer,
        t(
          `import { saveNote } from ${JSON.stringify(join(import.meta.dirname, "notes.ts"))};`,
          'saveNote(process.argv[2], { id: "n1", session: "s1", entry: "branch:wt/send", at: {}, text: "a note", created: "2026-11-25T10:00:00.000Z" });',
          ""
        )
      );
      await new Promise((done, failed) =>
        execFile("bun", [writer, store], { timeout: 8000 }, (err, _out, said) =>
          err
            ? failed(new Error(said || `${err.message} ${err.signal ?? ""}`))
            : done(undefined)
        )
      );
      expect(notes(store, "s1").map((n) => n.id)).toEqual(["n1"]);
      expect(readdirSync(`${store}/sessions`)).toEqual(["s1.json"]);
    }
  );

  test("a writer stopped so long that another took its lock over writes nothing over what that one wrote, and leaves it its lock", () => {
    const dir = scratch();
    const path = `${dir}/links.json`;
    writeFileSync(path, "[1]");
    expect(() =>
      edit<number[]>(path, (all = []) => {
        // What another process does meanwhile, once this one's lock is old
        rmSync(`${path}.lock`);
        writeFileSync(`${path}.lock`, "");
        writeFileSync(path, "[1,2]");
        return [...all, 3];
      })
    ).toThrow("another treefy wrote here meanwhile, so nothing is written");
    expect([readFileSync(path, "utf-8"), readdirSync(dir)]).toEqual([
      "[1,2]",
      ["links.json", "links.json.lock"],
    ]);
  });

  test("a lock its writer left behind is taken over by one waiter at a time: two never both get in", async () => {
    const dir = scratch();
    const path = `${dir}/count.json`;
    writeFileSync(path, "0");
    writeFileSync(`${path}.lock`, "");
    const old = new Date(Date.now() - 60_000);
    utimesSync(`${path}.lock`, old, old);
    // Each waiter a process of its own, all at once; each adds one, slowly, so two inside at once lose one
    const writer = `${scratch()}/writer.ts`;
    writeFileSync(
      writer,
      t(
        'import { readFileSync, writeFileSync } from "node:fs";',
        `import { locked } from ${JSON.stringify(join(import.meta.dirname, "notes.ts"))};`,
        "const [path, at] = process.argv.slice(2);",
        "while (Date.now() < Number(at)) {}",
        "locked(path, () => {",
        '  const n = Number(readFileSync(path, "utf-8"));',
        "  for (const end = Date.now() + 100; Date.now() < end; ) {}",
        "  writeFileSync(path, String(n + 1));",
        "});",
        ""
      )
    );
    const at = String(Date.now() + 1500);
    await Promise.all(
      Array.from(
        { length: 6 },
        () =>
          new Promise((done, failed) =>
            execFile("bun", [writer, path, at], (err, _out, said) =>
              err ? failed(new Error(said || err.message)) : done(undefined)
            )
          )
      )
    );
    expect(readFileSync(path, "utf-8")).toBe("6");
    expect(readdirSync(dir)).toEqual(["count.json"]);
  });

  test("the app's resolve, its undo and its redo change only whether a note is resolved: a reply the agent wrote meanwhile stays", () => {
    const store = `${scratch()}/treefy`;
    const APPLIED = "Applied in the worktree from the treefy app.";
    saveNote(store, note("n1", "s1", "2026-11-25T10:00:00.000Z"));
    // The agent resolves it, with its reply, while the page still shows it open; then the page's Mark resolved
    const agent = resolveNote(store, "n1", "Done: full batches only.");
    expect(setResolved(store, "n1", true)).toEqual(agent);
    // Its undo opens it again, the reply kept; its redo resolves it again
    const { resolved: _, ...open } = agent;
    expect(setResolved(store, "n1", false)).toEqual(open);
    expect(setResolved(store, "n1", true)).toEqual({
      ...open,
      resolved: expect.stringMatching(/^\d{4}-\d\d-\d\dT/),
    });
    expect(notes(store, "s1")).toEqual([
      { ...open, resolved: expect.any(String) },
    ]);
    // A suggestion applied: the app's own words where the note has none, taken back with its undo while they're still there
    saveNote(store, note("n2", "s1", "2026-11-25T10:01:00.000Z"));
    expect(setResolved(store, "n2", true, APPLIED)).toMatchObject({
      reply: APPLIED,
      resolved: expect.any(String),
    });
    expect(setResolved(store, "n2", false, APPLIED)).toEqual(
      note("n2", "s1", "2026-11-25T10:01:00.000Z")
    );
    setResolved(store, "n2", true, APPLIED);
    resolveNote(store, "n2", "Kept it, with a test.");
    expect(setResolved(store, "n2", false, APPLIED)).toEqual({
      ...note("n2", "s1", "2026-11-25T10:01:00.000Z"),
      reply: "Kept it, with a test.",
    });
    // Applied after the agent answered: its answer stays
    expect(setResolved(store, "n2", true, APPLIED).reply).toBe(
      "Kept it, with a test."
    );
    expect(() => setResolved(store, "nope", true)).toThrow("no note nope");
  });

  test("the active session, the one the app shows and treefy notes reads: as set, else the newest; sessions newest first, with their counts", () => {
    const store = `${scratch()}/treefy`;
    expect(active(store)).toBeUndefined();
    expect(sessions(store)).toEqual([]);
    saveNote(
      store,
      note("a", "s1", "2026-11-25T09:00:00.000Z", "First look.\nMore.")
    );
    saveNote(store, {
      ...note("b", "s2", "2026-11-25T10:00:00.000Z", "Why 50?"),
      resolved: "2026-11-25T11:00:00.000Z",
    });
    saveNote(store, note("c", "s2", "2026-11-25T10:05:00.000Z"));
    expect(active(store)).toBe("s2");
    activate(store, "s1");
    expect(active(store)).toBe("s1");
    expect(readFileSync(`${store}/sessions/active`, "utf-8").trim()).toBe("s1");
    // A new session is active before its first note
    activate(store, "s3");
    expect(sessions(store)).toEqual([
      { id: "s3", title: "", notes: 0, open: 0 },
      {
        id: "s2",
        started: "2026-11-25T10:00:00.000Z",
        title: "Why 50?",
        notes: 2,
        open: 1,
      },
      {
        id: "s1",
        started: "2026-11-25T09:00:00.000Z",
        title: "First look.",
        notes: 1,
        open: 1,
      },
    ]);
    expect(() => activate(store, "../x")).toThrow(
      "a session id is 1 to 64 letters, digits, _ or -"
    );
  });

  test("a session whose notes were all deleted isn't listed, unless it's the one open", () => {
    const store = `${scratch()}/treefy`;
    saveNote(store, note("a", "s1", "2026-11-25T09:00:00.000Z", "Kept."));
    saveNote(store, note("b", "s2", "2026-11-25T10:00:00.000Z", "Gone."));
    deleteNote(store, "b");
    activate(store, "s1");
    expect(sessions(store).map((x) => x.id)).toEqual(["s1"]);
    activate(store, "s2");
    expect(sessions(store).map((x) => [x.id, x.notes])).toEqual([
      ["s2", 0],
      ["s1", 1],
    ]);
  });

  test("tours: one file each, by entry, which no entry can lead out of the folder", () => {
    const store = `${scratch()}/treefy`;
    const entry = "worktree:/x/../../../y";
    const t: Tour = {
      entry,
      title: "Send only full batches",
      steps: [
        {
          title: "send it",
          at: { doc: "docs/job.md", node: "send it" },
          text: "Why.",
        },
      ],
      written: "2026-11-25T10:00:00.000Z",
    };
    expect(tour(store, entry)).toBeUndefined();
    saveTour(store, t);
    expect(tour(store, entry)).toEqual(t);
    expect(readdirSync(`${store}/tours`)).toEqual([
      `${encodeURIComponent(entry)}.json`,
    ]);
    saveTour(store, { ...t, title: "Again" });
    expect(tour(store, entry)?.title).toBe("Again");
    expect(readdirSync(`${store}/tours`)).toHaveLength(1);
  });

  test("your review: one file for every app, by repo and entry, read and written whole each change, so a second writer's change stays", () => {
    const store = `${scratch()}/treefy`;
    const file = `${store}/review.json`;
    const r: Reviewed = {
      marks: ["c:a.ts:1"],
      marked: { "c:a.ts:1": { rev: "h1", at: "2026-11-25T10:00:00.000Z" } },
      answers: {},
    };
    expect(reviewed(store, "")).toEqual({});
    expect(saveReviewed(store, "", (e) => ({ ...e, "branch:x": r }))).toEqual({
      "branch:x": r,
    });
    expect(JSON.parse(readFileSync(file, "utf-8"))).toEqual({
      version: 1,
      projects: { "": { entries: { "branch:x": r } } },
    });
    // Whole: a new file renamed over the old, no temp file left
    const before = statSync(file).ino;
    saveReviewed(store, "", (e) => e);
    expect([statSync(file).ino !== before, readdirSync(store)]).toEqual([
      true,
      ["review.json"],
    ]);
    // Another app's server writes between two of this one's: what it wrote stays
    writeFileSync(
      file,
      JSON.stringify({
        version: 1,
        projects: {
          "": { entries: { "branch:x": r, "branch:y": r } },
          lib: { entries: { "commit:c1": r } },
        },
      })
    );
    saveReviewed(store, "", (e) => ({ ...e, "branch:z": r }));
    expect(Object.keys(reviewed(store, "")).sort()).toEqual([
      "branch:x",
      "branch:y",
      "branch:z",
      "commit:c1",
    ]);
    // A repo inside reads its own entries, and its part of the home's: none of a.ts, which lies outside it
    expect(reviewed(store, "lib")["commit:c1"]).toEqual(r);
    expect(reviewed(store, "lib")["branch:x"]?.marks).toEqual([]);
    // A version it doesn't know, or no JSON: neither read nor written over
    for (const text of ['{"version":2,"projects":{}}', "{"]) {
      writeFileSync(file, text);
      expect(() => reviewed(store, "")).toThrow();
      expect(() => saveReviewed(store, "", (e) => e)).toThrow();
      expect(readFileSync(file, "utf-8")).toBe(text);
    }
    expect(() => {
      writeFileSync(file, '{"version":2,"projects":{}}');
      reviewed(store, "");
    }).toThrow(/version 2/);
  });
});

describe("the store's format version", () => {
  const OLD = {
    id: "x",
    entry: "branch:wt/send",
    at: {},
    text: "Old.",
    created: "2026-11-24T09:00:00.000Z",
  };

  test("a store from before the version, opened: notes.json moves into the session earlier, then it is stamped with this version", () => {
    const store = write(`${scratch()}/treefy`, {
      "notes.json": JSON.stringify([OLD]),
    });
    // Read before it's opened, it isn't migrated: that runs as treefy opens it
    expect(sessions(store)).toEqual([]);
    opened(store);
    expect(sessions(store).map((x) => x.id)).toEqual(["earlier"]);
    expect(notes(store, "earlier")).toEqual([{ ...OLD, session: "earlier" }]);
    expect(existsSync(`${store}/notes.json`)).toBe(false);
    expect(readFileSync(`${store}/version`, "utf-8")).toBe(`${STORE}\n`);
    expect(STORE).toBe(2);
  });

  test("home opens the store it finds; a store not made yet is left alone", async () => {
    const dir = repo({ "a.ts": "a\n" });
    expect((await home(io, dir)).store).toBe(`${dir}/.git/treefy`);
    expect(existsSync(`${dir}/.git/treefy`)).toBe(false);
    write(`${dir}/.git/treefy`, { "notes.json": JSON.stringify([OLD]) });
    await home(io, `${dir}/`);
    expect(readdirSync(`${dir}/.git/treefy`).sort()).toEqual([
      "sessions",
      "version",
    ]);
  });

  test("a newer store, or one whose version isn't a number, is read as it is and never written: each write says to update treefy", () => {
    for (const version of ["3", "next"]) {
      const store = write(`${scratch()}/treefy`, {
        version: `${version}\n`,
        "notes.json": JSON.stringify([OLD]),
        "sessions/s1.json": JSON.stringify([note("a", "s1", OLD.created)]),
      });
      opened(store);
      expect(notes(store, "s1").map((n) => n.id)).toEqual(["a"]);
      const refusal = `${store} is store version ${version}, and this treefy writes version 2: update treefy`;
      expect(() => saveNote(store, note("b", "s1", OLD.created))).toThrow(
        refusal
      );
      expect(() => activate(store, "s1")).toThrow(refusal);
      expect(() => putText(`${store}/sessions/s2.json`, "[]")).toThrow(refusal);
      expect(() => writable(store)).toThrow(refusal);
      // Nothing moved, nothing stamped
      expect(readdirSync(store).sort()).toEqual([
        "notes.json",
        "sessions",
        "version",
      ]);
      expect(readdirSync(`${store}/sessions`)).toEqual(["s1.json"]);
      // A store beside it, whose name starts the same, is written as before
      saveNote(`${store}2`, note("c", "s1", OLD.created));
    }
  });
});

test("a store a newer treefy stamps while this one runs is read again: from then on it is never written, each write saying to update treefy", () => {
  const store = write(`${scratch()}/treefy`, { version: `${STORE}\n` });
  opened(store);
  saveNote(store, note("a", "s1", "2026-11-25T09:00:00.000Z"));
  // As the newer treefy writes its version: a file of its own, renamed over this one's
  writeFileSync(`${store}/version.tmp`, "3\n");
  renameSync(`${store}/version.tmp`, `${store}/version`);
  expect(() =>
    saveNote(store, note("b", "s1", "2026-11-25T09:00:00.000Z"))
  ).toThrow(
    `${store} is store version 3, and this treefy writes version 2: update treefy`
  );
  expect(notes(store, "s1").map((n) => n.id)).toEqual(["a"]);
});

describe("a session's name, and what your agent has read of it (round 10)", () => {
  test("renamed: its name kept in its file beside its notes, listed by it; saved notes keep it; an empty name takes it away", () => {
    const store = `${scratch()}/treefy`;
    saveNote(store, note("a", "s1", "2026-11-25T09:00:00.000Z", "Pay flow"));
    renameSession(store, "s1", "  The retry  ");
    const file = JSON.parse(
      readFileSync(`${store}/sessions/s1.json`, "utf-8")
    ) as { name: string; notes: Note[] };
    expect(file.name).toBe("The retry");
    expect(file.notes.map((n) => n.id)).toEqual(["a"]);
    expect(sessions(store)[0]).toMatchObject({ id: "s1", name: "The retry" });
    saveNote(store, note("b", "s1", "2026-11-25T10:00:00.000Z"));
    expect(sessions(store)[0]?.name).toBe("The retry");
    expect(notes(store, "s1").map((n) => n.id)).toEqual(["a", "b"]);
    expect(sessionList(store)).toMatch(
      /- s1 “The retry”, open in the app: 2 open of 2/
    );
    renameSession(store, "s1", " ");
    expect(sessions(store)[0]?.name).toBeUndefined();
    expect(() => renameSession(store, "s1", "x".repeat(81))).toThrow(/80/);
  });

  test("a session file of version 1, its notes alone, reads as before", () => {
    const store = write(`${scratch()}/treefy`, {
      version: "1\n",
      "sessions/s1.json": JSON.stringify([
        note("a", "s1", "2026-11-25T09:00:00.000Z"),
      ]),
    });
    opened(store);
    expect(notes(store, "s1").map((n) => n.id)).toEqual(["a"]);
    expect(readFileSync(`${store}/version`, "utf-8")).toBe("2\n");
  });

  test("a sent note saved again: marked edited once your agent read the session since, so treefy notes hands it over again; never before", () => {
    const store = `${scratch()}/treefy`;
    saveNote(
      store,
      note("seen", "s1", "2026-11-25T09:00:00.000Z", "Retry twice.")
    );
    saveNote(store, note("fresh", "s1", "2099-01-01T00:00:00.000Z", "Log it."));
    markRead(store, ["s1"]);
    const seen = saveNote(store, {
      ...note("seen", "s1", "2026-11-25T09:00:00.000Z", "Retry three times."),
      edited: "2000-01-01T00:00:00.000Z",
    });
    expect(seen.edited).toBeDefined();
    expect(Date.parse(seen.edited!)).toBeGreaterThan(Date.parse("2026-12-01"));
    const fresh = saveNote(
      store,
      note("fresh", "s1", "2099-01-01T00:00:00.000Z", "Log it twice.")
    );
    expect(fresh.edited).toBeUndefined();
    expect(notes(store, "s1").find((n) => n.id === "seen")?.text).toBe(
      "Retry three times."
    );
    expect(listing(store, sessions(store))).toMatch(
      /- seen \(edited since you read it\)[^\n]*\n {2}Retry three times\./
    );
    expect(listing(store, sessions(store))).not.toMatch(/fresh \(edited/);
  });

  test("a note your agent replied to and left open, edited in the app, keeps the reply, which the page doesn't send, and is marked edited", () => {
    const store = `${scratch()}/treefy`;
    const sent = note("n1", "s1", "2026-11-25T09:00:00.000Z", "Retry twice.");
    saveNote(store, sent);
    changeNote(store, "n1", (n) => ({ ...n, reply: "Twice in all?" }));
    expect(saveNote(store, { ...sent, text: "Twice more." })).toMatchObject({
      text: "Twice more.",
      reply: "Twice in all?",
      edited: expect.any(String),
    });
  });

  test("the notes of a store that can't be written are read all the same, a newer treefy's as they are", () => {
    const store = `${scratch()}/treefy`;
    saveNote(store, note("n1", "s1", "2026-11-25T09:00:00.000Z"));
    writeFileSync(`${store}/version`, "99\n");
    opened(store);
    const was = readFileSync(`${store}/sessions/s1.json`, "utf-8");
    markRead(store, ["s1"]);
    expect(readFileSync(`${store}/sessions/s1.json`, "utf-8")).toBe(was);
  });

  test("a change of a thousand flags keeps an answer to each", () => {
    const store = `${scratch()}/treefy`;
    const all = Array.from({ length: 1000 }, (_, i) => ({
      id: `f${i}`,
      of: "branch:wt/send",
      flag: `src/${i}.ts: 1 hunk no node explains`,
      why: "generated",
      written: "2026-11-25T09:00:00.000Z",
    }));
    changeAnswers(store, () => all);
    expect(answers(store)).toEqual(all);
  });

  test("a file of the store cut half way is named by its path, and never written over", () => {
    const store = `${scratch()}/treefy`;
    const cut = `${store}/sessions/s1.json`;
    write(store, { "sessions/s1.json": '{"notes": [' });
    for (const ask of [
      () => sessions(store),
      () => saveNote(store, note("n1", "s1", "2026-11-25T09:00:00.000Z")),
    ]) {
      expect(ask).toThrow(`${cut} can't be read: `);
    }
    expect(readFileSync(cut, "utf-8")).toBe('{"notes": [');
  });

  test("a note your agent resolved can't go back to a draft: it gets a new note instead", () => {
    const store = `${scratch()}/treefy`;
    saveNote(store, note("done", "s1", "2026-11-25T09:00:00.000Z"));
    resolveNote(store, "done", "Fixed.");
    expect(() =>
      saveNote(store, note("done", "s1", "2026-11-25T09:00:00.000Z", "Again"))
    ).toThrow(/resolved/);
    expect(notes(store, "s1")[0]?.reply).toBe("Fixed.");
  });
});
