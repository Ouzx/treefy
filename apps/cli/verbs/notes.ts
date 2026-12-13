import { io } from "@treefy/local/shared/io";
import { active, home, listing, sessions } from "@treefy/local/shared/notes";

/** The open notes of the session the app shows, or the one named, or every one's, as Markdown; `how` says how to resolve one. */
export async function notesText(
  dir: string,
  o: { session?: string; all?: boolean },
  how?: string
) {
  const { store } = await home(io, dir);
  const id = o.session ?? active(store);
  const list = sessions(store).filter((x) => o.all || x.id === id);
  return list.length
    ? listing(store, list, how)
    : "No review session yet: leave notes in the treefy app.\n";
}
