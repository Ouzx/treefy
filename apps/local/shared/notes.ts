import { randomBytes } from "node:crypto";
import {
  chmodSync,
  closeSync,
  existsSync,
  lstatSync,
  mkdirSync,
  openSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  statSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

import {
  home as homeOf,
  ID,
  listing as listingOf,
  newestFirst,
  reviewFile,
  summary,
} from "@treefy/core";
import type {
  Answer,
  Doubt,
  Io,
  ReviewFile,
  ReviewMessage,
  ReviewNote as Note,
  Session,
  TaskLine,
  Tour,
} from "@treefy/core";

import { APPLIED, resolvedAs } from "../app/types";
import type { PrLink, ReviewChange, Reviewed } from "../app/types";
import { changedAt, reviewAt } from "./joined";

// Node and the core only: the CLI loads this with none of the UI's packages installed

// What every part reads of notes and tours
export { ID, named, tourFor, tourText } from "@treefy/core";

/**
 * The store's format, written in its file `version`; a store with none is version 0, every store before this one. Version 2: a
 * session's file holds its name and when your agent last read it beside its notes, `{ name?, read?, notes }`; a version 1 file, its
 * notes alone, reads as before.
 */
export const STORE = 2;

/** The stores a newer treefy wrote, by their folder, with the version each says: read as they are, never written. */
const newer = new Map<string, string>();
/** A file as it was made: another once it's written anew; "" for none. */
const stamp = (file: string) => {
  const s = statSync(file, { throwIfNoEntry: false });
  return s ? `${s.ino}:${s.mtimeMs}` : "";
};
/** Each store opened, by its folder, with its version file as it was then: a newer treefy that stamps it later is seen. */
const seen = new Map<string, string>();
const versionOf = (store: string) => stamp(join(store, "version"));

/** Refuses a write in a store a newer treefy wrote, saying to update treefy; a store whose version file changed is opened again. */
export function writable(path: string) {
  for (const [store, was] of seen) {
    if (`${path}/`.startsWith(`${store}/`) && versionOf(store) !== was) {
      opened(store);
    }
  }
  for (const [store, version] of newer) {
    if (`${path}/`.startsWith(`${store}/`)) {
      throw new Error(
        `${store} is store version ${version}, and this treefy writes version ${STORE}: update treefy`
      );
    }
  }
}

/**
 * The store as treefy opens it: an older one migrated, then stamped with this version; a newer one, or one whose version isn't a
 * number, read as it is and never written (`writable`). A store not made yet is left alone.
 */
export function opened(store: string) {
  seen.set(store, versionOf(store));
  if (!existsSync(store)) {
    return;
  }
  const file = join(store, "version");
  const version = existsSync(file) ? readFileSync(file, "utf-8").trim() : "0";
  newer.delete(store);
  if (!/^\d+$/.test(version) || Number(version) > STORE) {
    newer.set(store, version);
  } else if (Number(version) < STORE) {
    migrate(store);
    putText(file, `${STORE}\n`);
  }
}

/** Where the store is for a folder, as the core's `home` finds it, so the mod finds it too; the store opened (`opened`). */
export async function home(io: Pick<Io, "git">, dir: string) {
  const found = await homeOf(io, dir);
  opened(found.store);
  return found;
}

/** Writes a file whole or not at all: a temp file in the same folder, renamed over the old one, whose mode it keeps; never past its turn (`inTurn`). */
export function putText(path: string, text: string | Uint8Array) {
  writable(path);
  const temp = `${path}.${process.pid}.tmp`;
  mkdirSync(dirname(path), { recursive: true });
  try {
    writeFileSync(temp, text);
    const was = statSync(path, { throwIfNoEntry: false });
    if (was) {
      chmodSync(temp, was.mode);
    }
    inTurn(path);
    renameSync(temp, path);
  } finally {
    rmSync(temp, { force: true });
  }
}
export const put = (path: string, data: unknown) =>
  putText(path, `${JSON.stringify(data, null, 2)}\n`);

/** A JSON file read, none when it isn't there; one that isn't JSON, as a disk that failed leaves one, said by its path, for you to mend or move. */
export const got = (path: string) => {
  if (!existsSync(path)) {
    return undefined;
  }
  try {
    return JSON.parse(readFileSync(path, "utf-8"));
  } catch (e) {
    throw new Error(`${path} can't be read: ${(e as Error).message}`, {
      cause: e,
    });
  }
};

/** How old a lock may grow before it is taken as left by a writer that died, and how long a writer waits for one in all. */
const STALE = 5000;
const WAIT = 10_000;
const pause = new Int32Array(new SharedArrayBuffer(4));

/** The locks this process holds, by the path each is for, each as it made it. */
const holds = new Map<string, string>();
const its = (path: string) => stamp(`${path}.lock`) === holds.get(path);
/**
 * Refuses a write whose lock another writer took over: one stopped for longer than STALE, as while the computer slept, passes for one
 * that died, and what it read is no longer what's there. A path this process holds no lock for has no turn to miss.
 */
export function inTurn(path: string) {
  if (holds.has(path) && !its(path)) {
    throw new Error(
      "another treefy wrote here meanwhile, so nothing is written: ask again"
    );
  }
}

/**
 * Holds `<path>.lock`, made only where none is, and gives what lets it go: a writer waits for it in steps of a few milliseconds, and
 * takes over one older than STALE, whose writer died: one waiter at a time, holding `<path>.stale.lock` and looking at its age again
 * there, so a second never removes the lock the first then made. Before it writes, the holder asks `inTurn`.
 */
export function hold(path: string) {
  const lock = `${path}.lock`;
  const taking = `${path}.stale.lock`;
  mkdirSync(dirname(path), { recursive: true });
  const take = (file: string) => {
    try {
      closeSync(openSync(file, "wx"));
      return true;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") {
        throw error;
      }
      return false;
    }
  };
  // The lock itself, never what it may link to: a link to nothing is a lock as old as the link; none, no age. One dated ahead, its
  // writer gone and the clock set back since, is as old as it is ahead, else it would read as none and be asked for again without end
  const age = (file: string) => {
    try {
      return Math.abs(Date.now() - lstatSync(file).mtimeMs);
    } catch {
      return -1;
    }
  };
  for (const end = Date.now() + WAIT; !take(lock);) {
    const old = age(lock);
    if (old < 0) {
      continue;
    }
    if (old > STALE) {
      if (take(taking)) {
        if (age(lock) > STALE) {
          rmSync(lock, { force: true });
        }
        rmSync(taking, { force: true });
      } else if (age(taking) > STALE) {
        // Left by a waiter that died taking over
        rmSync(taking, { force: true });
      }
    } else if (Date.now() > end) {
      throw new Error(`${path} stays locked: another treefy is writing it`);
    }
    Atomics.wait(pause, 0, 0, 2 + Math.random() * 8);
  }
  holds.set(path, stamp(lock));
  return () => {
    if (its(path)) {
      rmSync(lock, { force: true });
    }
    holds.delete(path);
  };
}

/**
 * Runs `change`, a read, change and write of a file, while no other process changes it (`hold`): the app's server, treefy notes and
 * treefy mcp each write the store's files whole. In one process the calls are synchronous, so they never meet.
 */
export function locked<T>(path: string, change: () => T): T {
  writable(path);
  const free = hold(path);
  try {
    return change();
  } finally {
    free();
  }
}

/** Reads a JSON file and writes back what `change` makes of it, under its lock; nothing written when `change` gives undefined. */
export const edit = <T>(
  path: string,
  change: (data: T | undefined) => T | undefined
) =>
  locked(path, () => {
    const next = change(got(path) as T | undefined);
    if (next !== undefined) {
      put(path, next);
    }
    return next;
  });

// Review sessions: the notes a person leaves their agent while they review, in the order they write them, each session a file of
// its own; `active` names the one the app shows, which `treefy notes` reads, so the agent never needs to be told which
const folder = (store: string) => join(store, "sessions");
const fileOf = (store: string, id: string) => {
  if (!ID.test(id)) {
    throw new Error("a session id is 1 to 64 letters, digits, _ or -");
  }
  return join(folder(store), `${id}.json`);
};
const byDate = (a: Note, b: Note) =>
  Date.parse(a.created) - Date.parse(b.created);

/** Notes kept before sessions, all in one notes.json, become the session "earlier": a version 0 store's move to 1, as it opens. */
function migrate(store: string) {
  const old = join(store, "notes.json");
  if (!existsSync(old)) {
    return;
  }
  const path = fileOf(store, "earlier");
  locked(path, () => {
    // Another process may have moved them while this one waited
    if (!existsSync(old)) {
      return;
    }
    // Written before the old file goes, so a failed write loses nothing
    put(path, [
      ...((got(path) as Note[] | undefined) ?? []),
      ...(got(old) as Note[]),
    ]);
    rmSync(old);
  });
}

/** A session's file: its notes, the name you gave it, and when your agent last read it (`treefy notes`). */
interface SessionFile {
  name?: string;
  read?: string;
  notes: Note[];
}

/** A session's file as it was written: version 1's, its notes alone, or version 2's, with its name and when it was read. */
export const sessionFile = (data: unknown): SessionFile =>
  Array.isArray(data)
    ? { notes: data as Note[] }
    : ((data as SessionFile | undefined) ?? { notes: [] });

/** A session's notes as its file holds them, oldest first. */
const own = (notes: Note[] | undefined, session: string) =>
  (notes ?? []).map((n) => ({ ...n, session })).sort(byDate);

/** A session's notes, oldest first. */
export function notes(store: string, session: string): Note[] {
  return own(sessionFile(got(fileOf(store, session))).notes, session);
}

/** Changes a session's file, read and written whole under its lock, so what another process wrote in between stays. */
const changeFile = (
  store: string,
  session: string,
  fn: (f: SessionFile) => SessionFile | undefined
) =>
  edit<SessionFile>(fileOf(store, session), (data) => {
    const f = sessionFile(data);
    return fn({ ...f, notes: own(f.notes, session) });
  });

/** Changes a session's notes, its name and when it was read kept. */
function change(
  store: string,
  session: string,
  fn: (all: Note[]) => Note[] | undefined
) {
  return changeFile(store, session, (f) => {
    const notes = fn(f.notes);
    return notes && { ...f, notes };
  })?.notes;
}

/** Names a session, or with no words takes its name away: at most 80 characters, kept in its file. */
export function renameSession(store: string, session: string, name: string) {
  const n = name.trim();
  if (n.length > 80) {
    throw new Error("a session's name is at most 80 characters");
  }
  changeFile(store, session, ({ name: _, ...f }) =>
    n ? { ...f, name: n } : f
  );
}

/**
 * Notes the sessions your agent just read (`treefy notes`): a note saved again after this is marked edited. A store that can't be
 * written, a newer treefy's or read-only in an agent's sandbox, is read all the same.
 */
export function markRead(store: string, sessions: readonly string[]) {
  const now = new Date().toISOString();
  for (const id of sessions) {
    if (existsSync(fileOf(store, id))) {
      try {
        changeFile(store, id, (f) => ({ ...f, read: now }));
      } catch {}
    }
  }
}

/** Every session that has a file. */
const ids = (store: string) =>
  existsSync(folder(store))
    ? readdirSync(folder(store)).flatMap((f) =>
        f.endsWith(".json") && ID.test(f.slice(0, -5)) ? [f.slice(0, -5)] : []
      )
    : [];

/**
 * Creates a note in its session, or replaces the one with its id: a sent note edited back in the app, marked edited when your agent
 * read the session since it was sent or last edited, or replied to it, so `treefy notes` says it changed. That reply stays, as the page
 * sends none. One your agent resolved stays as it is: a new note goes instead.
 */
export function saveNote(store: string, note: Note) {
  const { edited: _, ...given } = note;
  let saved: Note = given;
  changeFile(store, note.session, (f) => {
    const was = f.notes.find((n) => n.id === note.id);
    if (was?.resolved) {
      throw new Error(
        `note ${note.id} is resolved: write a new note instead of editing it`
      );
    }
    const since = was && Date.parse(was.edited ?? was.created);
    const read = f.read ? Date.parse(f.read) : Number.NaN;
    const reply = given.reply ?? was?.reply;
    const edited =
      was && (read > since! || was.reply !== undefined)
        ? new Date().toISOString()
        : was?.edited;
    saved = {
      ...given,
      ...(reply !== undefined && { reply }),
      ...(edited && { edited }),
    };
    return { ...f, notes: [...f.notes.filter((n) => n.id !== note.id), saved] };
  });
  return saved;
}

// Images pasted into notes: each a file under a random name, so nothing of the file it came from is kept; its type by its bytes alone
export const imageFolder = (store: string) => join(store, "images");
/** An image's name in the store: nothing that leads out of its folder. */
export const IMAGE = /^[a-z0-9]{24}\.(png|jpg|gif|webp)$/;
const STARTS = {
  png: /^\u0089PNG\r\n\u001A\n/,
  jpg: /^\u00FF\u00D8\u00FF/,
  gif: /^GIF8[79]a/,
  webp: /^RIFF[^]{4}WEBP/,
};

/** Keeps an image for a note, and gives its name; undefined when its bytes are no PNG, JPEG, GIF or WebP. */
export function saveImage(store: string, bytes: Uint8Array) {
  const start = Buffer.from(bytes.subarray(0, 16)).toString("latin1");
  const type = Object.entries(STARTS).find(([, re]) => re.test(start))?.[0];
  if (!type) {
    return undefined;
  }
  const name = `${randomBytes(12).toString("hex")}.${type}`;
  putText(join(imageFolder(store), name), bytes);
  return name;
}

/** An image's bytes, by its name; undefined for one that isn't there. */
export function imageAt(store: string, name: string) {
  const path = join(imageFolder(store), name);
  return IMAGE.test(name) && existsSync(path) ? readFileSync(path) : undefined;
}

/** The images some note holds, open or resolved. */
export const imagesHeld = (store: string) =>
  new Set(
    ids(store)
      .flatMap((s) => notes(store, s))
      .flatMap((n) => n.images ?? [])
  );

/** A note as your agent reads it: each image by its whole path, for it to open. */
export const forAgent = (store: string, n: Note): Note =>
  n.images
    ? { ...n, images: n.images.map((x) => join(imageFolder(store), x)) }
    : n;

/** Removes a note from every session that holds it: false when none does. */
export function deleteNote(store: string, id: string) {
  return (
    ids(store).filter(
      (s) =>
        change(store, s, (all) =>
          all.some((n) => n.id === id)
            ? all.filter((n) => n.id !== id)
            : undefined
        ) !== undefined
    ).length > 0
  );
}

/** A note by its id, in whichever session holds it. */
export function noteById(store: string, id: string) {
  return ids(store)
    .flatMap((s) => notes(store, s))
    .find((n) => n.id === id);
}

/** Changes one note, in whichever session holds it, as its file holds it when the lock is taken: what another process wrote stays. It isn't marked edited, as `saveNote` does. */
export function changeNote(
  store: string,
  id: string,
  fn: (note: Note) => Note
) {
  const found = noteById(store, id);
  let done: Note | undefined;
  if (found) {
    change(store, found.session, (all) => {
      const note = all.find((n) => n.id === id);
      done = note && fn(note);
      return done && [...all.filter((n) => n.id !== id), done];
    });
  }
  if (!done) {
    throw new Error(`no note ${id}`);
  }
  return done;
}

/** Refuses another answer to a note an agent resolved with a reply, that reply kept: two agents may have been handed the same note. The app's own words are no answer, and give way to one. */
function unanswered({ id, resolved, reply }: Note) {
  if (resolved && reply && reply !== APPLIED) {
    throw new Error(`note ${id} is resolved already, with the reply: ${reply}`);
  }
}

/** Marks a note resolved now, in whichever session holds it, with the agent's reply (`unanswered`). */
export function resolveNote(store: string, id: string, reply?: string) {
  return changeNote(store, id, (note) => {
    unanswered(note);
    return {
      ...note,
      resolved: new Date().toISOString(),
      ...(reply !== undefined && { reply }),
    };
  });
}

/** An agent's reply to a note, which stays open if it is (`unanswered`): what the person changed of it before is read now, so it's marked edited no more. */
export const replyNote = (store: string, id: string, reply: string) =>
  changeNote(store, id, (note) => {
    unanswered(note);
    const { edited: _, ...rest } = note;
    return { ...rest, reply };
  });

/** The app's Mark resolved, its undo and redo, and a suggestion applied and taken back: the agent's reply stays (app/types.ts#resolvedAs). */
export const setResolved = (
  store: string,
  id: string,
  on: boolean,
  reply?: string
) => changeNote(store, id, (note) => resolvedAs(note, on, reply));

/** Sessions with files, newest first: when each began, its first note's first line, how many notes, how many still open. */
function kept(store: string): Session[] {
  return ids(store)
    .map((id) => {
      const f = sessionFile(got(fileOf(store, id)));
      return summary(id, own(f.notes, id), f.name);
    })
    .sort(newestFirst);
}

/** The session the app shows and `treefy notes` reads: the one set last, else the newest; none before the first. */
export function active(store: string): string | undefined {
  const pointer = join(folder(store), "active");
  const set = existsSync(pointer) ? readFileSync(pointer, "utf-8").trim() : "";
  return ID.test(set) ? set : kept(store)[0]?.id;
}

/** Points the app and `treefy notes` at a session, a new one before its first note too. */
export function activate(store: string, id: string) {
  fileOf(store, id);
  putText(join(folder(store), "active"), `${id}\n`);
}

/** Every session with a note, newest first; the active one first while it has none, never one emptied otherwise. */
export function sessions(store: string): Session[] {
  const on = active(store);
  const list = kept(store).filter((x) => x.notes > 0 || x.id === on);
  return on && !list.some((x) => x.id === on)
    ? [{ id: on, title: "", notes: 0, open: 0 }, ...list]
    : list;
}

/** The connections drawn between PRs, oldest first. */
export const links = (store: string): PrLink[] =>
  (got(join(store, "links.json")) ?? []) as PrLink[];

/** Draws a connection: one a pair, a new word replacing the last. */
export const saveLink = (store: string, l: PrLink) =>
  edit<PrLink[]>(join(store, "links.json"), (all = []) => [
    ...all.filter((x) => x.from !== l.from || x.to !== l.to),
    l,
  ]);

/** Removes a pair's connection: false when there's none. */
export const deleteLink = (store: string, from: string, to: string) =>
  edit<PrLink[]>(join(store, "links.json"), (all = []) =>
    all.some((x) => x.from === from && x.to === to)
      ? all.filter((x) => x.from !== from || x.to !== to)
      : undefined
  ) !== undefined;

/** Your review of each entry, every app's (`review.json`): by repo, its path from the home's root ("" for the home's own), then by entry. Read whole each time, so what another app wrote shows. */
const reviewFileOf = (store: string) => {
  const path = join(store, "review.json");
  return reviewFile(
    existsSync(path) ? readFileSync(path, "utf-8") : undefined,
    path
  );
};
/** Your review of each entry as a repo of the home reads it, with what the repos around it and in it hold of it (joined.ts). */
export const reviewed = (store: string, repo: string) =>
  reviewAt(reviewFileOf(store), repo);

/** Changes the review file, read and written whole for each change under its lock, so another app's changes stay; gives the repo's entries after, as `reviewed` does. */
const rewrite = (
  store: string,
  repo: string,
  change: (f: ReviewFile) => ReviewFile
) =>
  locked(join(store, "review.json"), () => {
    const f = change(reviewFileOf(store));
    put(join(store, "review.json"), f);
    return reviewAt(f, repo);
  });

/** Changes an entry's review in a repo: kept there, what it takes back gone from the repos around it and in it too (joined.ts). */
export const changeReviewed = (store: string, repo: string, c: ReviewChange) =>
  rewrite(store, repo, (f) => changedAt(f, repo, c));

/** Changes what a repo itself holds of its entries' reviews. */
export const saveReviewed = (
  store: string,
  repo: string,
  change: (entries: Record<string, Reviewed>) => Record<string, Reviewed>
) =>
  rewrite(store, repo, (f) => ({
    ...f,
    projects: {
      ...f.projects,
      [repo]: { entries: change(f.projects[repo]?.entries ?? {}) },
    },
  }));

/** A tour's file, or a pre-review's: its entry encoded, so no entry leads out of the folder. */
const tourFile = (store: string, entry: string, kind = "tours") =>
  join(store, kind, `${encodeURIComponent(entry)}.json`);

/** Deletes what a change has a file of, by the folder it's in; false when there was none. */
export const dropFile = (
  store: string,
  entry: string,
  kind: "tours" | "prereviews" | "messages" | "lines"
) => {
  const path = tourFile(store, entry, kind);
  return locked(path, () => {
    const was = existsSync(path);
    rmSync(path, { force: true });
    return was;
  });
};

/** The tour an agent wrote for an entry, if any. */
export const tour = (store: string, entry: string): Tour | undefined =>
  got(tourFile(store, entry));

/** The pre-review a fresh agent wrote for an entry, if any: a tour whose every step is a call on its place. */
export const prereview = (store: string, entry: string): Tour | undefined =>
  got(tourFile(store, entry, "prereviews"));

export const savePrereview = (store: string, t: Tour) =>
  put(tourFile(store, t.entry, "prereviews"), t);

/** Changes the tour an entry has, or its pre-review, from the one its file holds then: agents of a workspace's repos each add their steps to one. */
export const changeTour = (
  store: string,
  entry: string,
  kind: "tours" | "prereviews",
  change: (own?: Tour) => Tour
) => edit<Tour>(tourFile(store, entry, kind), change)!;

/** The review message an agent saved for an entry, if any: kept as a tour is, a file each (round 17). */
export const message = (
  store: string,
  entry: string
): ReviewMessage | undefined => got(tourFile(store, entry, "messages"));

export const saveMessage = (store: string, m: ReviewMessage) =>
  put(tourFile(store, m.entry, "messages"), m);

/** What each branch's agent said of its work, for the merge order: a file each, as a tour is, so agents never write over each other's (ADR-139). */
export const taskLines = (store: string): TaskLine[] => {
  const dir = join(store, "lines");
  return existsSync(dir)
    ? readdirSync(dir).flatMap((f) =>
        f.endsWith(".json") ? [got(join(dir, f)) as TaskLine] : []
      )
    : [];
};

export const saveTaskLine = (store: string, l: TaskLine) =>
  put(tourFile(store, l.entry, "lines"), l);

/** Changes a branch's line, from the one its file holds then, none before the first: what another call wrote in between stays. */
export const changeTaskLine = (
  store: string,
  entry: string,
  change: (own?: TaskLine) => TaskLine
) => edit<TaskLine>(tourFile(store, entry, "lines"), change);

// Doubts: where agents were unsure as they worked, one file for the home, the newest 500 kept
const doubtFile = (store: string) => join(store, "doubts.json");
export const doubts = (store: string): Doubt[] => got(doubtFile(store)) ?? [];
export const saveDoubt = (store: string, d: Doubt) =>
  edit<Doubt[]>(doubtFile(store), (all = []) => [...all, d].slice(-500));
/** Drops these doubts from the file, the others kept. */
export const dropDoubts = (store: string, ids: Set<string>) =>
  edit<Doubt[]>(doubtFile(store), (all = []) =>
    all.filter((d) => !ids.has(d.id))
  );
export function dropDoubt(store: string, id: string) {
  edit<Doubt[]>(doubtFile(store), (all = []) => {
    if (!all.some((d) => d.id === id)) {
      throw new Error(`no doubt ${id}`);
    }
    return all.filter((d) => d.id !== id);
  });
}

/** Changes a doubt, the others kept. */
export const changeDoubt = (
  store: string,
  id: string,
  change: (d: Doubt) => Doubt
) =>
  edit<Doubt[]>(doubtFile(store), (all = []) =>
    all.map((d) => (d.id === id ? change(d) : d))
  );

// The answers agents keep to their changes' flags, till a PR's body gives them (packages/core/src/answers.ts): one file, the newest 5,000, as one change may have hundreds of flags
const answersFile = (store: string) => join(store, "answers.json");
export const answers = (store: string): Answer[] =>
  got(answersFile(store)) ?? [];
export const changeAnswers = (
  store: string,
  change: (all: Answer[]) => Answer[]
) => edit<Answer[]>(answersFile(store), (all = []) => change(all).slice(-5000));

/**
 * A tour as a repo served at `path` from its home's root reads it. The CLI writes a tour's places from the home's top, so a submodule
 * served as a repo of its own reads them from its own: its prefix taken off. A place outside it stays as written, and reads as none.
 */
export function tourIn(t: Tour, path: string): Tour {
  const own = (p: string | undefined) =>
    p?.startsWith(`${path}/`) ? p.slice(path.length + 1) : p;
  return path
    ? {
        ...t,
        steps: t.steps.map((s) => ({
          ...s,
          at: {
            ...s.at,
            ...(s.at.file && { file: own(s.at.file) }),
            ...(s.at.doc && { doc: own(s.at.doc) }),
          },
        })),
      }
    : t;
}

export const saveTour = (store: string, t: Tour) =>
  put(tourFile(store, t.entry), t);

/** Sessions' open notes as Markdown an agent reads: each session, whether it's the one open in the app, its counts and file; its notes; then how to resolve one. */
export const listing = (store: string, list: Session[], how?: string) =>
  listingOf(
    list.map((s) => ({
      session: s,
      file: fileOf(store, s.id),
      notes: notes(store, s.id).map((n) => forAgent(store, n)),
    })),
    active(store),
    how
  );

/** The sessions as a list: each one's id, whether it's open in the app, its counts and its first words. */
export const sessionList = (store: string) => {
  const on = active(store);
  return sessions(store)
    .map(
      (s) =>
        `- ${s.id}${s.name ? ` “${s.name}”` : ""}${s.id === on ? ", open in the app" : ""}: ${s.open} open of ${s.notes}.${s.title ? ` ${s.title}` : ""}`
    )
    .join("\n")
    .concat("\n");
};
