import { noteText } from "@treefy/core";
import { io } from "@treefy/local/shared/io";
import {
  active,
  cards,
  home,
  listing,
  markRead,
  notes,
  sessions,
} from "@treefy/local/shared/notes";
import { cardEntry } from "@treefy/local/shared/ready";

import { sessionHere } from "./card";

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
  const id = o.session ?? active(store);
  const list = sessions(store).filter((x) => o.all || x.id === id);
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

/** The open notes on every change whose task card this Claude session wrote, or a branch of its task with none of its own, whichever review session they're in: what its reviewer answered while it was away. */
export async function mineText(dir: string) {
  const { store } = await home(io, dir);
  const me = sessionHere();
  const own = new Set(
    cards(store).flatMap((c) => (me && c.session === me ? [c.entry] : []))
  );
  // Its change's own card says who wrote it, else its task's
  const written = new Set(cards(store).map((c) => c.entry));
  const cardOf = (entry: string) =>
    written.has(entry) ? entry : cardEntry(store, entry);
  const open = sessions(store)
    .flatMap((s) => notes(store, s.id))
    .filter((n) => !n.resolved && n.entry && own.has(cardOf(n.entry)));
  if (!open.length) {
    return "No open note on a change this session wrote the card of.\n";
  }
  markRead(store, [...new Set(open.map((n) => n.session))]);
  return `${open.map(noteText).join("\n\n")}\n\nResolve each once it's done: treefy notes --resolve <id> --reply "<what you did>"\n`;
}
