import { lineOf, noteText } from "@treefy/core";
import type { NoteKind, ReviewNote } from "@treefy/core";
import { KINDS_OF_NOTE } from "@treefy/local/app/types";
import { io } from "@treefy/local/shared/io";
import {
  activate,
  active,
  changeNote,
  deleteNote,
  forAgent,
  home,
  listing,
  markRead,
  noteById,
  notes as notesIn,
  resolveNote,
  saveNote,
  sessionList,
  sessions,
  setResolved,
} from "@treefy/local/shared/notes";
import { tasksSaid } from "@treefy/local/shared/tasks";

import {
  changes,
  has,
  misused,
  read,
  show,
  verbIn,
  wordsOf,
} from "../shared/command";
import type { Command } from "../shared/command";
import { sessionHere } from "../shared/repo";
import { placesOf } from "./tour";

/** How an agent resolves a note, as lists of them say. */
const RESOLVE = 'treefy note set <id> --resolve --reply "<what you did>"';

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
 * The open notes of the session the app shows, or the one named, or every one's, as Markdown. The sessions listed are marked read, so a
 * note edited in the app after this says so (shared/notes.ts#saveNote).
 */
export async function notesText(
  dir: string,
  o: { session?: string; all?: boolean }
) {
  const { store } = await home(io, dir);
  const list = sessionsFor(store, o);
  if (!list.length) {
    return "No review session yet: leave notes in the treefy app.\n";
  }
  const text = listing(store, list);
  markRead(
    store,
    list.map((x) => x.id)
  );
  return text;
}

/** The open notes on every change whose line in the merge order this Claude session wrote, or a branch of its task with none of its own, whichever review session they're in: what its reviewer answered while it was away. */
function mineOf(store: string) {
  const me = sessionHere();
  const said = tasksSaid(store);
  const mine =
    !!me && said.lines.some((l) => l.session === me)
      ? (entry: string) =>
          entry.startsWith("branch:") &&
          lineOf(said, entry.slice("branch:".length))?.session === me
      : () => false;
  const open = sessions(store)
    .flatMap((s) => notesIn(store, s.id))
    .filter((n) => !n.resolved && n.entry && mine(n.entry));
  markRead(store, [...new Set(open.map((n) => n.session))]);
  return open.map((n) => forAgent(store, n));
}

/** Those notes, as Markdown. */
export async function mineText(dir: string) {
  const open = mineOf((await home(io, dir)).store);
  return open.length
    ? `${open.map(noteText).join("\n\n")}\n\nResolve each once it's done: ${RESOLVE}\n`
    : "No open note on a change this session wrote the line of.\n";
}

/** The notes of the sessions asked for, resolved ones or open ones, as an agent reads them: those sessions marked read. */
function listed(
  store: string,
  o: { session?: string; all?: boolean; resolved?: boolean }
) {
  const list = sessionsFor(store, o);
  const found = list
    .flatMap((x) => notesIn(store, x.id))
    .filter((n) => !!n.resolved === !!o.resolved)
    .map((n) => forAgent(store, n));
  markRead(
    store,
    list.map((x) => x.id)
  );
  return found;
}

export const notes: Command = {
  name: "notes",
  does: "the open notes the person left in the review session the app shows",
  use: [
    "notes [--session <id> | --all] [--resolved] [--json]",
    "notes --mine [--json]",
    "notes --sessions [--json]",
    "notes --resolve <id> [--reply <words>]",
  ],
  more: `--resolved gives the resolved ones instead, with their replies. --mine, the open ones on every change whose line in the merge order this Claude session wrote. --sessions lists the review sessions.
--resolve is treefy note set <id> --resolve.
--json, of a note: id, session, entry (the change it's on), kind, text, at and refs (where it points: doc and node, or file with lines or symbol), images, suggest, reply, resolved, created.`,
  writes: (words) => has(words, "--resolve"),
  async run(words, ctx) {
    const { values: v } = read(
      words,
      {
        all: { type: "boolean" },
        session: { type: "string" },
        sessions: { type: "boolean" },
        resolve: { type: "string" },
        resolved: { type: "boolean" },
        reply: { type: "string" },
        mine: { type: "boolean" },
      },
      0
    );
    const { store } = await home(io, ctx.dir);
    if (v.resolve) {
      const done = resolveNote(store, v.resolve, v.reply);
      return show(v.json, forAgent(store, done), () => "");
    }
    if (v.mine) {
      return v.json ? show(true, mineOf(store), String) : mineText(ctx.dir);
    }
    if (v.sessions) {
      const on = active(store);
      return show(
        v.json,
        sessions(store).map((s) => ({ ...s, active: s.id === on })),
        () => sessionList(store)
      );
    }
    if (!v.json && !v.resolved) {
      return notesText(ctx.dir, v);
    }
    const list = listed(store, v);
    return show(v.json, list, () =>
      list.length
        ? `${list.map(noteText).join("\n\n")}\n`
        : "No resolved note.\n"
    );
  },
};

/** A note's kind from its word; none for "none", which takes it away. */
function kindOf(word: string | undefined) {
  if (word === undefined || word === "none") {
    return undefined;
  }
  if (!KINDS_OF_NOTE.includes(word as NoteKind)) {
    throw new Error(`--kind is ${KINDS_OF_NOTE.join(", ")} or none`);
  }
  return word as NoteKind;
}

/** Text a note or a reply can hold. */
function textOf(words: string, what: string) {
  const text = words.trim();
  if (!text) {
    throw new Error(`${what} has no words`);
  }
  return text;
}

export const note: Command = {
  name: "note",
  does: "one note: read it, reply, resolve it, or add, change and delete one",
  use: [
    "note get <id> [--json]",
    'note set <id> --resolve --reply "<what you did>"',
    "note set <id> --reply (<words> | -)",
    "note set <id> --reopen",
    "note set <id> [<text> | -] [--kind <kind>]",
    "note add [<text> | -] [--at <place>]... [--kind <kind>] [--of <change>]",
    "note delete <id>",
  ],
  more: `treefy notes gives the ids. A reply without --resolve leaves the note open, as an answer that asks back does; its text changes only while it's open.
--kind is must-fix, question, fyi, btw or none. A place is <doc>#<label>, <file>, <file>:<first>[-<last>] or <file>#<symbol>.
add leaves a note in the session the app shows, on the change here, for the person or another agent.`,
  writes: changes,
  async run(words, ctx) {
    const [verb, after] = verbIn(words, ["get", "add", "set", "delete"]);
    const { values: v, rest } = read(
      after,
      {
        at: { type: "string", multiple: true },
        kind: { type: "string" },
        of: { type: "string" },
        reply: { type: "string" },
        resolve: { type: "boolean" },
        reopen: { type: "boolean" },
      },
      verb === "set" ? 2 : 1
    );
    if (!verb) {
      return misused();
    }
    const { store } = await home(io, ctx.dir);
    const said = (n: ReviewNote) =>
      show(
        v.json,
        forAgent(store, n),
        () => `${noteText(forAgent(store, n))}\n`
      );
    if (verb === "add") {
      const { entry, places } = await placesOf(ctx.dir, v.at ?? [], v.of);
      const kind = kindOf(v.kind);
      const text = textOf(await wordsOf(ctx, rest[0]), "the note");
      const now = Date.now();
      const session = active(store) ?? `s${now.toString(36)}`;
      const [at = {}, ...refs] = places;
      const one = saveNote(store, {
        id: `n${now.toString(36)}${Math.random().toString(36).slice(2, 8)}`,
        session,
        entry,
        at,
        ...(refs.length && { refs }),
        ...(kind && { kind }),
        text,
        created: new Date(now).toISOString(),
      });
      if (!active(store)) {
        activate(store, session);
      }
      return said(one);
    }
    const [id, text] = rest;
    const was = id && noteById(store, id);
    if (!id) {
      return misused();
    }
    if (!was) {
      throw new Error(`no note ${id}: treefy notes --all lists the open ones`);
    }
    if (verb === "get") {
      return said(was);
    }
    if (verb === "delete") {
      deleteNote(store, id);
      return show(v.json, was, () => `Deleted the note ${id}.\n`);
    }
    const says = v.resolve || v.reopen || v.reply !== undefined;
    if (text !== undefined || v.kind !== undefined || !says) {
      if (says) {
        return misused(
          "change its text or kind, or what you say to it, one at a time"
        );
      }
      const { kind: _, ...bare } = was;
      const kind = v.kind === undefined ? was.kind : kindOf(v.kind);
      const words =
        text === undefined && v.kind !== undefined
          ? was.text
          : textOf(await wordsOf(ctx, text), "the note");
      return said(
        saveNote(store, { ...bare, ...(kind && { kind }), text: words })
      );
    }
    const reply =
      v.reply === undefined
        ? undefined
        : textOf(await wordsOf(ctx, v.reply), "the reply");
    if (v.reopen) {
      setResolved(store, id, false);
    }
    return said(
      v.resolve
        ? resolveNote(store, id, reply)
        : reply === undefined
          ? noteById(store, id)!
          : changeNote(store, id, ({ edited: _, ...n }) => ({ ...n, reply }))
    );
  },
};
