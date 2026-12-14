import { io } from "@treefy/local/shared/io";
import {
  active,
  home,
  listing,
  markRead,
  sessions,
} from "@treefy/local/shared/notes";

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
