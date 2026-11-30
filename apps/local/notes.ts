import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { dirname, join } from "node:path";

import {
  ID,
  listing as listingOf,
  newestFirst,
  reviewFile,
  summary,
} from "@treefy/core";
import type { Doubt, ReviewNote as Note, Session, Tour } from "@treefy/core";

import type { PrLink, Reviewed } from "./app/types";

// Node and the core only: the CLI loads this with none of the UI's packages installed

// The store's home is the core's, so the mod finds it too; and what every part reads of notes and tours
export { home, ID, named, tourFor, tourText } from "@treefy/core";

/** Writes a file whole or not at all: a temp file in the same folder, renamed over the old one. */
export function putText(path: string, text: string) {
  const temp = `${path}.${process.pid}.tmp`;
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(temp, text);
  renameSync(temp, path);
}
export const put = (path: string, data: unknown) =>
  putText(path, `${JSON.stringify(data, null, 2)}\n`);

export const got = (path: string) =>
  existsSync(path) ? JSON.parse(readFileSync(path, "utf-8")) : undefined;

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

/** Notes kept before sessions, all in one notes.json, become the session "earlier". */
function migrate(store: string) {
  const old = join(store, "notes.json");
  if (!existsSync(old)) {
    return;
  }
  put(fileOf(store, "earlier"), [
    ...((got(fileOf(store, "earlier")) ?? []) as Note[]),
    ...(got(old) as Note[]),
  ]);
  rmSync(old);
}

/** A session's notes, oldest first. */
export function notes(store: string, session: string): Note[] {
  migrate(store);
  return ((got(fileOf(store, session)) ?? []) as Note[])
    .map((n) => ({ ...n, session }))
    .sort(byDate);
}

/** Every session that has a file. */
const ids = (store: string) =>
  existsSync(folder(store))
    ? readdirSync(folder(store)).flatMap((f) =>
        f.endsWith(".json") && ID.test(f.slice(0, -5)) ? [f.slice(0, -5)] : []
      )
    : [];

/** Creates a note in its session, or replaces the one with its id. */
export function saveNote(store: string, note: Note) {
  put(fileOf(store, note.session), [
    ...notes(store, note.session).filter((n) => n.id !== note.id),
    note,
  ]);
  return note;
}

/** Removes a note from whichever session holds it: false when none does. */
export function deleteNote(store: string, id: string) {
  migrate(store);
  for (const s of ids(store)) {
    const all = notes(store, s);
    const kept = all.filter((n) => n.id !== id);
    if (kept.length < all.length) {
      return (put(fileOf(store, s), kept), true);
    }
  }
  return false;
}

/** A note by its id, in whichever session holds it. */
export function noteById(store: string, id: string) {
  migrate(store);
  return ids(store)
    .flatMap((s) => notes(store, s))
    .find((n) => n.id === id);
}

/** Marks a note resolved now, in whichever session holds it, with the agent's reply. */
export function resolveNote(store: string, id: string, reply?: string) {
  const note = noteById(store, id);
  if (!note) {
    throw new Error(`no note ${id}`);
  }
  return saveNote(store, {
    ...note,
    resolved: new Date().toISOString(),
    ...(reply !== undefined && { reply }),
  });
}

/** Sessions with files, newest first: when each began, its first note's first line, how many notes, how many still open. */
function kept(store: string): Session[] {
  migrate(store);
  return ids(store)
    .map((id) => summary(id, notes(store, id)))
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

/** Every session, newest first, the active one first while it has no note yet. */
export function sessions(store: string): Session[] {
  const list = kept(store);
  const on = active(store);
  return on && !list.some((x) => x.id === on)
    ? [{ id: on, title: "", notes: 0, open: 0 }, ...list]
    : list;
}

/** The connections drawn between PRs, oldest first. */
export const links = (store: string): PrLink[] =>
  (got(join(store, "links.json")) ?? []) as PrLink[];

/** Draws a connection: one a pair, a new word replacing the last. */
export const saveLink = (store: string, l: PrLink) =>
  put(join(store, "links.json"), [
    ...links(store).filter((x) => x.from !== l.from || x.to !== l.to),
    l,
  ]);

/** Removes a pair's connection: false when there's none. */
export function deleteLink(store: string, from: string, to: string) {
  const all = links(store);
  const kept = all.filter((x) => x.from !== from || x.to !== to);
  if (kept.length < all.length) {
    put(join(store, "links.json"), kept);
  }
  return kept.length < all.length;
}

/** Your review of each entry, every app's (`review.json`): by repo, its path from the home's root ("" for the home's own), then by entry. Read whole each time, so what another app wrote shows. */
const reviewFileOf = (store: string) => {
  const path = join(store, "review.json");
  return reviewFile(
    existsSync(path) ? readFileSync(path, "utf-8") : undefined,
    path
  );
};
export const reviewed = (store: string, repo: string) =>
  reviewFileOf(store).projects[repo]?.entries ?? {};

/** Changes a repo's entries' review, the file read and written whole for each change, so another app's changes in between stay; gives them after. */
export function saveReviewed(
  store: string,
  repo: string,
  change: (entries: Record<string, Reviewed>) => Record<string, Reviewed>
) {
  const f = reviewFileOf(store);
  const entries = change(f.projects[repo]?.entries ?? {});
  put(join(store, "review.json"), {
    ...f,
    projects: { ...f.projects, [repo]: { entries } },
  });
  return entries;
}

/** A tour's file, or a pre-review's: its entry encoded, so no entry leads out of the folder. */
const tourFile = (store: string, entry: string, kind = "tours") =>
  join(store, kind, `${encodeURIComponent(entry)}.json`);

/** The tour an agent wrote for an entry, if any. */
export const tour = (store: string, entry: string): Tour | undefined =>
  got(tourFile(store, entry));

/** The pre-review a fresh agent wrote for an entry, if any: a tour whose every step is a call on its place. */
export const prereview = (store: string, entry: string): Tour | undefined =>
  got(tourFile(store, entry, "prereviews"));

export const savePrereview = (store: string, t: Tour) =>
  put(tourFile(store, t.entry, "prereviews"), t);

// Doubts: where agents were unsure as they worked, one file for the home, the newest 500 kept
const doubtFile = (store: string) => join(store, "doubts.json");
export const doubts = (store: string): Doubt[] => got(doubtFile(store)) ?? [];
export const saveDoubt = (store: string, d: Doubt) =>
  put(doubtFile(store), [...doubts(store), d].slice(-500));
export function dropDoubt(store: string, id: string) {
  const all = doubts(store);
  if (!all.some((d) => d.id === id)) {
    throw new Error(`no doubt ${id}`);
  }
  put(
    doubtFile(store),
    all.filter((d) => d.id !== id)
  );
}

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
      notes: notes(store, s.id),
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
        `- ${s.id}${s.id === on ? ", open in the app" : ""}: ${s.open} open of ${s.notes}.${s.title ? ` ${s.title}` : ""}`
    )
    .join("\n")
    .concat("\n");
};
