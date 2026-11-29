import type { EngineInterface } from "claude-code";

import {
  home,
  ID,
  newestFirst,
  reviewedIn,
  summary,
} from "../packages/core/src";
import type { Reviewed, ReviewNote, Session, Tour } from "../packages/core/src";
import { ioOf } from "./io";

/**
 * The review sessions and tours of the outermost repo around a folder, as the server and the CLI keep them in its git folder
 * (apps/local/notes.ts), read and written through the session's own file access: the mod has no other. It reads your review's
 * marks (review.json) but never writes them.
 */
export async function storeOf($: EngineInterface, dir: string) {
  const { root, store } = await home(ioOf($), dir);
  const json = async <T>(path: string): Promise<T | undefined> => {
    const text = await $.fs.read(path).catch(() => undefined);
    return text === undefined ? undefined : (JSON.parse(text) as T);
  };
  const put = (path: string, data: unknown) =>
    $.fs.write(path, `${JSON.stringify(data, null, 2)}\n`);
  const fileOf = (id: string) => `${store}/sessions/${id}.json`;
  const notes = async (session: string): Promise<ReviewNote[]> =>
    ((await json<ReviewNote[]>(fileOf(session))) ?? [])
      .map((n) => ({ ...n, session }))
      .sort((a, b) => Date.parse(a.created) - Date.parse(b.created));
  /** Sessions with files, newest first. */
  const kept = async (): Promise<Session[]> => {
    const ids = (await $.fs.list(`${store}/sessions`).catch(() => [])).flatMap(
      (f) =>
        f.name.endsWith(".json") && ID.test(f.name.slice(0, -5))
          ? [f.name.slice(0, -5)]
          : []
    );
    const all = await Promise.all(
      ids.map(async (id) => summary(id, await notes(id)))
    );
    return all.sort(newestFirst);
  };
  /** The session the app shows: the one set last, else the newest; none before the first. */
  const active = async () => {
    const set = (
      (await $.fs.read(`${store}/sessions/active`).catch(() => "")) ?? ""
    ).trim();
    return ID.test(set) ? set : (await kept())[0]?.id;
  };
  /** Every session, newest first, the active one first while it has no note yet. */
  const sessions = async (): Promise<Session[]> => {
    const [list, on] = [await kept(), await active()];
    return on && !list.some((x) => x.id === on)
      ? [{ id: on, title: "", notes: 0, open: 0 }, ...list]
      : list;
  };
  /** Creates a note in its session, or replaces the one with its id. */
  const saveNote = async (note: ReviewNote) =>
    put(fileOf(note.session), [
      ...(await notes(note.session)).filter((n) => n.id !== note.id),
      note,
    ]);
  const tourFile = (entry: string) =>
    `${store}/tours/${encodeURIComponent(entry)}.json`;
  /**
   * Your review of an entry in the repo at `dir` (its top folder), as the app keeps it in review.json: undefined when it has none,
   * or the file is of a version this treefy doesn't read.
   */
  const marks = async (entry: string): Promise<Reviewed | undefined> => {
    const path = `${store}/review.json`;
    const text = await $.fs.read(path).catch(() => undefined);
    try {
      return reviewedIn(
        text,
        path,
        dir.startsWith(`${root}/`) ? dir.slice(root.length + 1) : ""
      )[entry];
    } catch {
      return undefined;
    }
  };
  return {
    root,
    store,
    marks,
    fileOf,
    notes,
    sessions,
    active,
    saveNote,
    /** Marks a note resolved now, in whichever session holds it, with the agent's reply. */
    resolve: async (id: string, reply: string) => {
      for (const s of await kept()) {
        const note = (await notes(s.id)).find((n) => n.id === id);
        if (note) {
          return saveNote({
            ...note,
            resolved: new Date().toISOString(),
            reply,
          });
        }
      }
      throw new Error(`no note ${id}`);
    },
    tour: (entry: string) => json<Tour>(tourFile(entry)),
    saveTour: (t: Tour) => put(tourFile(t.entry), t),
  };
}
export type Store = Awaited<ReturnType<typeof storeOf>>;
