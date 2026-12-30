import { batch, effect, signal, untracked } from "@preact/signals";
import { placeText } from "@treefy/core";

import { store as keep } from "../../shared/util";
import {
  editing,
  fromHere,
  name,
  nextKind,
  noteRefs,
  notes,
  route,
} from "../../store";
import type { Anchor, Note, NoteFrom, NoteKind } from "../../types";

/**
 * What's being written in the session's window, one record, kept over a fold and a reload till it's sent, apart for each project: its
 * words and images, where it points, what it asks, and the change it goes to.
 */
interface Unsent {
  text: string;
  images: string[];
  /** A fix suggested for the lines the first place names: which, how they read, and as edited here. */
  fix?: { for: string; from: string; to: string };
  refs?: Anchor[];
  kind?: NoteKind;
  /** The change its last place was picked on, else the one its words began on, and where in the app that was. */
  entry?: string;
  from?: NoteFrom;
}
const none = (): Unsent => ({ text: "", images: [] });
const unsentKey = (at: string) => `treefy:unsent:${at}`;
const unsent = (at: string) => keep.get<Unsent>(unsentKey(at), none());
/** The sent note edited in a project, as written so far, till it's sent or let go: apart from what's unsent, and kept as that is. */
const editKey = (at: string) => `treefy:edit:${at}`;

/** What the composer holds: here, not in it, so folded it loses nothing, and a note saved meanwhile is out of it as it opens again. */
export const composer = signal<Unsent>(none());

/** The change what's unsent goes to; none once nothing of it is left. */
function placed(d: Unsent): Unsent {
  const refs = d.refs ?? [];
  if (!d.text.trim() && !d.images.length && !refs.length) {
    return { ...d, entry: undefined, from: undefined };
  }
  const entry =
    refs.findLast((a) => a.from?.entry)?.from?.entry ??
    d.entry ??
    route.peek().entry;
  return { ...d, entry, from: (d.entry && d.from) || fromHere() };
}
/** Changes it, kept at once, so a reload right after a key loses nothing. */
export const compose = (x: Partial<Unsent>) => {
  const d = { ...composer.peek(), ...x };
  const at = name.peek();
  const n = editing.peek();
  composer.value = n ? d : placed(d);
  keep.set(
    n ? editKey(at) : unsentKey(at),
    n ? { ...d, id: n.id } : composer.value
  );
};
/** Shows a record whole, its places and what it asks with it. */
const show = (d: Unsent) =>
  batch(() => {
    const refs = d.refs ?? [];
    composer.value = { ...d, refs };
    noteRefs.value = refs;
    nextKind.value = d.kind;
  });

/** Images that came once another project was open: they wait with what's unsent in their own. */
export const keepImages = (at: string, images: string[]) => {
  const was = unsent(at);
  keep.set(unsentKey(at), { ...was, images: [...was.images, ...images] });
};

/** Where a note points: its place, then the others, those with somewhere to go. */
export const placesOf = (n: Note) =>
  [n.at, ...(n.refs ?? [])].filter((a) => placeText(a) || a.quote);

/** A sent note back in the composer as a draft: its words, places, kind and fix as they were. */
export const editNote = (n: Note) => {
  if (editing.value?.id === n.id) {
    return;
  }
  const { file, lines } = n.at;
  batch(() => {
    editing.value = n;
    show({
      text: n.text,
      images: n.images ?? [],
      fix:
        n.suggest && file && lines
          ? { for: `${file}:${lines.join("-")}`, ...n.suggest }
          : undefined,
      refs: placesOf(n),
      kind: n.kind,
    });
    compose({});
  });
};

/** Lets go of what's in the composer: a note sent, or a sent note's draft put away, and what was being written before it is back. */
export const clear = () =>
  batch(() => {
    const at = name.peek();
    if (editing.peek()) {
      keep.set(editKey(at), null);
    } else {
      keep.set(unsentKey(at), none());
    }
    show(unsent(at));
    editing.value = undefined;
  });

/** The project whose edit, left as another opened or by a reload, was looked for: once, as its notes are read. */
let looked: string | undefined;
let of: string | undefined;
effect(() => {
  const at = name.value;
  const [refs, kind] = [noteRefs.value, nextKind.value];
  untracked(() => {
    if (at !== of) {
      of = at;
      looked = undefined;
      show(unsent(at));
    } else if (composer.peek().refs !== refs || composer.peek().kind !== kind) {
      compose({ refs, kind });
    }
  });
});
effect(() => {
  const at = name.value;
  const list = notes.value;
  if (!list.length || looked === at) {
    return;
  }
  looked = at;
  untracked(() => {
    const was = keep.get<(Unsent & { id: string }) | null>(editKey(at), null);
    const n = list.find((x) => x.id === was?.id && !x.resolved);
    if (was && n && !editing.peek()) {
      const { id: _, ...d } = was;
      batch(() => {
        editNote(n);
        // One kept before v0.46 has no places nor kind: the note's own
        show(d.refs ? d : { ...composer.peek(), ...d });
        compose({});
      });
    }
  });
});
