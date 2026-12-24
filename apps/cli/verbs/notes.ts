import { lineOf, noteText } from "@treefy/core";
import { io } from "@treefy/local/shared/io";
import {
  active,
  forAgent,
  home,
  listing,
  markRead,
  notes,
  sessions,
} from "@treefy/local/shared/notes";
import { tasksSaid } from "@treefy/local/shared/tasks";

import { sessionHere } from "../shared/repo";

/**
 * The sessions asked for: every one, the one named, else the one the app shows, as the agent reads where the person left off. One named
 * that isn't there is refused, as no notes would read as nothing to do.
 */
export function sessionsFor(
  store: string,
  o: { session?: string; all?: boolean }
) {
  const id = o.session ?? active(store);
  const list = sessions(store).filter((x) => o.all || x.id === id);
  if (!list.length && o.session !== undefined) {
    throw new Error(
      `no session ${o.session}: treefy notes --sessions lists them`
    );
  }
  return list;
}

/**
 * The open notes of the session the app shows, or the one named, or every one's, as Markdown; `how` says how to resolve one. The
 * sessions listed are marked read, so a note edited in the app after this says so (shared/notes.ts#saveNote).
 */
export async function notesText(
  dir: string,
  o: { session?: string; all?: boolean },
  how?: string
) {
  const { store } = await home(io, dir);
  const list = sessionsFor(store, o);
  if (!list.length) {
    return "No review session yet: leave notes in the treefy app.\n";
  }
  const text = listing(store, list, how);
  markRead(
    store,
    list.map((x) => x.id)
  );
  return text;
}

/** The open notes on every change whose line in the merge order this Claude session wrote, or a branch of its task with none of its own, whichever review session they're in: what its reviewer answered while it was away. */
export async function mineText(dir: string) {
  const { store } = await home(io, dir);
  const me = sessionHere();
  const said = tasksSaid(store);
  const mine =
    !!me && said.lines.some((l) => l.session === me)
      ? (entry: string) =>
          entry.startsWith("branch:") &&
          lineOf(said, entry.slice("branch:".length))?.session === me
      : () => false;
  const open = sessions(store)
    .flatMap((s) => notes(store, s.id))
    .filter((n) => !n.resolved && n.entry && mine(n.entry));
  if (!open.length) {
    return "No open note on a change this session wrote the line of.\n";
  }
  markRead(store, [...new Set(open.map((n) => n.session))]);
  return `${open.map((n) => noteText(forAgent(store, n))).join("\n\n")}\n\nResolve each once it's done: treefy notes --resolve <id> --reply "<what you did>"\n`;
}
