import { signal } from "@preact/signals";
import { useEffect, useRef, useState } from "preact/hooks";

import { which } from "../lib/keys";
import { render as md } from "../lib/md";
import { model } from "../lib/tree";
import { ago, copy, plural } from "../lib/util";
import {
  active,
  dropNote,
  go,
  loadNotes,
  name,
  newSessionId,
  noteId,
  noteRefs,
  notes,
  openSession,
  project,
  putNote,
  readFile,
  reread,
  reviews,
  route,
  sessionId,
  sessionList,
  sessionOpen,
  src,
  step,
  toast,
} from "../store";
import type { Anchor, Note, NoteKind } from "../types";
import { Keyed, tip, useLayer } from "./bits";
import { Check, CopyIcon, Message, Minus, Plus, Trash, X } from "./icons";
import { touring } from "./Tour";

/** Where a note points, in words. */
export function anchorWords(a?: Anchor) {
  if (!a || (!a.doc && !a.file && !a.pr)) {
    return a?.quote
      ? `“${a.quote.replaceAll(/\s+/g, " ").slice(0, 40)}${a.quote.length > 40 ? "…" : ""}”`
      : "The whole change";
  }
  const parts: string[] = [];
  if (a.pr) {
    parts.push(
      a.pr.startsWith("pr:")
        ? `PR #${a.pr.slice(3)}`
        : `branch ${a.pr.slice(7)}`
    );
  }
  if (a.doc) {
    parts.push(a.node ? `${a.doc} › ${a.node}` : a.doc);
  }
  if (a.file) {
    parts.push(
      `${a.file}${a.lines ? (a.lines[0] === a.lines[1] ? `:${a.lines[0]}` : `:${a.lines[0]}–${a.lines[1]}`) : a.symbol ? `#${a.symbol}` : ""}`
    );
  }
  return parts.join(" · ");
}

/** Goes where a note points, on the change it was written on: lines or a symbol to those lines in Files, else its node in the review, else its file's changes. */
export function goTo(a: Anchor, entry = active.value) {
  if (a.pr) {
    return go({ view: "prs", pr: a.pr });
  }
  if (a.file && (a.lines || a.symbol)) {
    return go({
      view: "files",
      entry,
      file: a.file,
      line: a.lines?.[0],
      to: a.lines?.[1],
      symbol: a.lines ? undefined : a.symbol,
    });
  }
  const r = entry ? reviews.value.get(entry) : undefined;
  if (a.doc && a.node) {
    const tree =
      r?.docs.find((d) => d.path === a.doc)?.tree ??
      project.value?.catalog.flows.find((f) => f.path === a.doc)?.tree;
    const id = tree
      ? [...model(tree).names].find(([, n]) => n === a.node)?.[0]
      : undefined;
    return go({ view: "review", mode: "split", entry, doc: a.doc, node: id });
  }
  if (a.file) {
    const f = r?.files.find((x) => x.path === a.file);
    return f
      ? go({
          view: "review",
          mode: "split",
          entry,
          file: a.file,
          hunk: f.hunks.length ? 0 : -1,
        })
      : go({ view: "files", entry, file: a.file });
  }
  return go({ view: "review", mode: "split", entry, doc: a.doc });
}

/** What the next note asks of the agent, picked in the composer, or by asking for changes: a must-fix, a question, an FYI, a BTW, or nothing said. */
export const nextKind = signal<NoteKind | undefined>(undefined);
const KIND_WORDS: Record<NoteKind, string> = {
  "must-fix": "Must-fix",
  question: "Question",
  fyi: "FYI",
  btw: "BTW",
};
/** A kind as a reader says it: the acronyms in capitals. */
const said = (k: NoteKind) =>
  k === "fyi" || k === "btw" ? k.toUpperCase() : k;
const KIND_TIPS: Record<NoteKind, string> = {
  "must-fix": "It must change before you approve",
  question: "It wants an answer",
  fyi: "For the agent to know; nothing to do",
  btw: "A side question: answered in passing, nothing changed for it",
};

let lastNote = "";
/** Goes to the next open note of the session shown, after the one gone to last, in the order written, and says what it asks. */
export function nextNote() {
  const open = notes.value.filter((n) => !n.resolved);
  if (!open.length) {
    return toast("No open note in this session");
  }
  const k = (open.findIndex((n) => n.id === lastNote) + 1) % open.length;
  const n = open[k]!;
  lastNote = n.id;
  if (placesOf(n).some((a) => a.doc || a.file || a.pr)) {
    goTo(
      placesOf(n).find((a) => a.doc || a.file || a.pr)!,
      n.entry
    );
  }
  toast(
    `Note ${k + 1} of ${open.length}${n.kind ? `, a ${said(n.kind)}` : ""}: ${n.text.split("\n")[0]!.slice(0, 80) || anchorWords(n.at)}`
  );
}

/** Where a note points: its place, then the others, those with somewhere to go. */
const placesOf = (n: Note) =>
  [n.at, ...(n.refs ?? [])].filter((a) => a.doc || a.file || a.pr || a.quote);

/** The open notes as one prompt an agent acts on: the session, each note in order with its id, change, places and the words picked there. */
function asPrompt(id: string, open: Note[]) {
  const one = (n: Note, i: number) => {
    const places = placesOf(n).filter((a) => a.doc || a.file || a.pr);
    const where = [
      n.entry && `on ${n.entry}`,
      places.length > 0 && `at ${places.map((a) => anchorWords(a)).join("; ")}`,
    ]
      .filter(Boolean)
      .join(", ");
    const quotes = placesOf(n).flatMap((a) =>
      a.quote ? a.quote.split("\n").map((l) => `   > ${l}`.trimEnd()) : []
    );
    const words = n.text
      ? n.text.split("\n").map((l) => `   ${l}`.trimEnd())
      : [];
    return [
      `${i + 1}. [${n.id}]${n.kind ? ` (${said(n.kind)})` : ""}${where ? ` ${where}` : ""}`,
      ...quotes,
      ...words,
    ].join("\n");
  };
  return `My review notes from the treefy app, session ${id}: ${plural(open.length, "open note")}. Act on each, in order; when one is done, resolve it with what you did: treefy notes --resolve <id> --reply "<what you did>"\n\n${open.map(one).join("\n\n")}\n`;
}

/**
 * The review session, floating at the bottom right of every page: your notes, questions and references for your agent in the order
 * you wrote them, its answers beside them. Folded, it's a pill with how many notes wait. The session it shows is the one
 * `treefy notes` reads, so your agent picks up where you are without being told which.
 */
export function SessionDock() {
  const waiting = notes.value.filter((n) => !n.resolved).length;
  // A layer while open: Esc folds it when it's on top
  useLayer(
    sessionOpen.value && !!project.value,
    () => (sessionOpen.value = false)
  );
  if (!project.value) {
    return null;
  }
  if (!sessionOpen.value) {
    return (
      <button
        type="button"
        class="dockfab"
        onClick={() => (sessionOpen.value = true)}
        {...tip(
          `Talk to your agent: the review session${waiting ? `, ${plural(waiting, "note")} open` : ""}`,
          "session"
        )}
        aria-label={`Talk to your agent: the review session, ${waiting} open`}
      >
        <Message size={22} />
        {waiting > 0 && <span class="count">{waiting}</span>}
      </button>
    );
  }
  return <Dock />;
}

function Dock() {
  const list = notes.value;
  const id = sessionId.value;
  const refs = noteRefs.value;
  const s = sessionList.value.find((x) => x.id === id);
  const open = list.filter((n) => !n.resolved);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(0);
  const [menu, setMenu] = useState(false);
  // Its sessions' menu, a layer over it
  const menuBox = useRef<HTMLDivElement>(null);
  const menuBtn = useRef<HTMLButtonElement>(null);
  useLayer(menu, () => setMenu(false), [menuBox, menuBtn]);
  // A suggested fix for the lines the first chip names: how they read, and as edited here
  const [fix, setFix] = useState<
    { for: string; from: string; to: string } | undefined
  >();
  const lines =
    refs[0]?.file && refs[0].lines && !refs[0].doc ? refs[0] : undefined;
  const forKey = lines ? `${lines.file}:${lines.lines!.join("-")}` : "";
  useEffect(() => setFix((f) => (f?.for === forKey ? f : undefined)), [forKey]);
  const suggest = async () => {
    if (!lines) {
      return;
    }
    const entry = route.value.entry;
    const text = await readFile(
      lines.file!,
      entry ? { entry, side: "head" } : undefined
    );
    if (text === undefined) {
      return toast(`${lines.file} can't be read here`);
    }
    // A CRLF file's lines without their \r, as the field shows them; the server writes the file's own ending back
    const from = text
      .split(/\r?\n/)
      .slice(lines.lines![0] - 1, lines.lines![1])
      .join("\n");
    setFix({ for: forKey, from, to: from });
  };
  const box = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  // Not while the tour walks it: the field would take the keys that step the tour
  useEffect(
    () => void (touring.value === undefined && box.current?.focus()),
    [refs.length]
  );
  useEffect(
    () => end.current?.scrollIntoView({ block: "end" }),
    [list.length, id]
  );
  // An agent answers while the session is open: read it again now and then
  useEffect(() => {
    const t = setInterval(() => void loadNotes(true), 15_000);
    return () => clearInterval(t);
  }, []);
  const add = async () => {
    if ((!text.trim() && !refs.length) || busy) {
      return;
    }
    setBusy(true);
    try {
      const entry = route.value.entry;
      // Written before the sessions were read: the note starts one
      const session = id ?? (sessionId.value = newSessionId());
      const kind = nextKind.value;
      const suggest =
        fix && fix.to !== fix.from ? { from: fix.from, to: fix.to } : undefined;
      await putNote({
        id: noteId(),
        session,
        ...(entry && { entry }),
        at: refs[0] ?? {},
        ...(refs.length > 1 && { refs: refs.slice(1) }),
        text: text.trim(),
        created: new Date().toISOString(),
        ...(kind && { kind }),
        ...(suggest && { suggest }),
      });
      setText("");
      noteRefs.value = [];
      nextKind.value = undefined;
      setFix(undefined);
    } catch (err) {
      toast(
        `The note wasn't saved: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      setBusy(false);
    }
  };
  const copyAll = async () => {
    if (!id) {
      return;
    }
    if (await copy(asPrompt(id, open))) {
      setCopied(open.length);
    } else {
      toast("Copy failed: your browser blocked the clipboard");
    }
  };
  // Alt and T starts a new session, Mod and Enter copies its open notes, in its field too
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      const k = which(e, ["newSession", "copyNotes"]);
      if (!k) {
        return;
      }
      e.preventDefault();
      if (k === "copyNotes") {
        void copyAll();
      } else {
        void openSession().then(() => (setMenu(false), setCopied(0)));
      }
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  });
  return (
    <section class="dock" role="dialog" aria-label="Review session">
      <header class="dockh">
        <Message size={15} />
        <button
          ref={menuBtn}
          type="button"
          class="dockt"
          onClick={() => setMenu(!menu)}
          aria-expanded={menu}
          title="Your review sessions"
        >
          <b>Review session</b>
          <span>
            {s?.started ? `started ${ago(s.started)}` : "new"} · {open.length}{" "}
            open of {list.length}
          </span>
        </button>
        <button
          type="button"
          class="iconbtn"
          onClick={() => void openSession().then(() => setMenu(false))}
          {...tip("Start a new session", "newSession")}
          aria-label="Start a new session"
        >
          <Plus size={15} />
        </button>
        <button
          type="button"
          class="iconbtn"
          onClick={() => (sessionOpen.value = false)}
          {...tip("Fold it away", "session")}
          aria-label="Fold the review session"
        >
          <Minus size={15} />
        </button>
      </header>
      {menu && (
        <div class="dockmenu" role="menu" ref={menuBox}>
          {sessionList.value.map((x) => (
            <button
              type="button"
              key={x.id}
              role="menuitem"
              class={x.id === id ? "on" : ""}
              onClick={() => void openSession(x.id).then(() => setMenu(false))}
            >
              <span class="dmt">{x.title || "No notes yet"}</span>
              <span class="faint">
                {x.started ? ago(x.started) : "new"} · {x.open} open of{" "}
                {x.notes}
              </span>
            </button>
          ))}
        </div>
      )}
      <div class="dockl">
        {list.length ? (
          list.map((n) => <Item key={n.id} n={n} />)
        ) : (
          <p class="dockempty">
            <Keyed text="How you talk to your agent from treefy: your notes, questions and references, on code, changes, nodes and flags, in the order you write them. Your agent reads them with treefy notes, and answers beside them. Press [[note]] on what you picked, a note button, a line number, or write below." />
          </p>
        )}
        <div ref={end} />
      </div>
      {copied > 0 && (
        <div class="dockask">
          <span>
            Copied {plural(copied, "open note")}. Start a new session, or keep
            going in this one?
          </span>
          <button
            type="button"
            class="btn small"
            onClick={() => void openSession().then(() => setCopied(0))}
            {...tip("Start a new session", "newSession")}
          >
            New session
          </button>
          <button
            type="button"
            class="btn small ghost"
            onClick={() => setCopied(0)}
          >
            Keep going
          </button>
        </div>
      )}
      <div class="dockc">
        {refs.length > 0 && (
          <div class="dockat">
            {refs.map((a, i) => (
              <span class="dchip" key={i} title={a.quote ?? anchorWords(a)}>
                <span class="mono">{anchorWords(a)}</span>
                {a.quote && (a.doc || a.file || a.pr) && (
                  <span class="dq">{anchorWords({ quote: a.quote })}</span>
                )}
                <button
                  type="button"
                  onClick={() =>
                    (noteRefs.value = refs.filter((_, j) => j !== i))
                  }
                  aria-label="Take it out"
                  title="Take it out"
                >
                  <X size={11} />
                </button>
              </span>
            ))}
          </div>
        )}
        {fix && (
          <div class="sugg">
            <div class="sugh">
              <span>
                Suggest the fix: edit {anchorWords(lines)} as they should read
              </span>
              <button
                type="button"
                onClick={() => setFix(undefined)}
                aria-label="Drop the suggestion"
                title="Drop the suggestion"
              >
                <X size={11} />
              </button>
            </div>
            <textarea
              class="input mono sugt"
              spellcheck={false}
              rows={Math.min(12, fix.to.split("\n").length + 1)}
              value={fix.to}
              onInput={(e) => setFix({ ...fix, to: e.currentTarget.value })}
              aria-label="The lines as they should read"
            />
          </div>
        )}
        <div
          class="nkinds"
          role="group"
          aria-label="What the note asks of the agent"
        >
          {(["must-fix", "question", "fyi", "btw"] as const).map((k) => (
            <button
              type="button"
              key={k}
              class={`nkind ${k} ${nextKind.value === k ? "on" : ""}`}
              aria-pressed={nextKind.value === k}
              title={KIND_TIPS[k]}
              onClick={() =>
                (nextKind.value = nextKind.value === k ? undefined : k)
              }
            >
              {KIND_WORDS[k]}
            </button>
          ))}
          {lines && !fix && !src.value.snapshot && (
            <button
              type="button"
              class="nkind sugb"
              onClick={() => void suggest()}
              title="Edit those lines as they should read: the note carries the fix, which one press applies"
            >
              Suggest…
            </button>
          )}
        </div>
        <textarea
          ref={box}
          class="input"
          rows={2}
          placeholder={
            refs.length
              ? "Your note on these, or Enter to keep them as references"
              : "A note or a question for your agent"
          }
          value={text}
          onInput={(e) => setText(e.currentTarget.value)}
          onKeyDown={(e) => {
            // Enter adds the note; Mod and Enter copies the notes instead (copyNotes)
            if (
              e.key === "Enter" &&
              !e.shiftKey &&
              !e.ctrlKey &&
              !e.metaKey &&
              !e.isComposing
            ) {
              e.preventDefault();
              void add();
            }
          }}
          aria-label="Your note"
        />
        <div class="dockf">
          <span class="faint">
            {src.value.snapshot ? (
              "Kept in this browser."
            ) : (
              <>
                Your agent reads it with <span class="mono">treefy notes</span>
              </>
            )}
          </span>
          <button
            type="button"
            class="btn small vivid"
            disabled={!open.length}
            onClick={() => void copyAll()}
            {...tip(
              "Copy the open notes as one prompt for your agent",
              "copyNotes"
            )}
          >
            <CopyIcon size={13} /> Copy review notes
          </button>
        </div>
      </div>
    </section>
  );
}

/**
 * Resolves a note, or opens it again, as its file holds it then, never from the copy shown: a reply the agent wrote since stays
 * (types.ts#resolvedAs).
 */
async function resolve(id: string, on: boolean, reply?: string) {
  const done = await src.value.resolve(name.value, id, on, reply);
  notes.value = notes.value.map((n) => (n.id === id ? done : n));
  void loadNotes(true);
}
const APPLIED = "Applied in the worktree from the treefy app.";

function Item({ n }: { n: Note }) {
  const fail = (e: unknown) =>
    toast(e instanceof Error ? e.message : String(e));
  const places = placesOf(n);
  return (
    <div class={`dnote ${n.resolved ? "resolved" : ""}`}>
      <div class="dnh">
        {!places.length && <span class="faint">To your agent</span>}
        {n.kind && (
          <span class={`nkind ${n.kind} on tag`} title={KIND_TIPS[n.kind]}>
            {KIND_WORDS[n.kind]}
          </span>
        )}
        <span class="faint">{ago(n.created)}</span>
        <span class="spacer" />
        {!n.resolved && (
          <button
            type="button"
            class="iconbtn sm"
            {...tip("Mark it resolved yourself; undo takes it back", "undo")}
            aria-label="Mark resolved"
            onClick={() =>
              void resolve(n.id, true).then(
                () =>
                  step(
                    "Note resolved",
                    () => resolve(n.id, false),
                    () => resolve(n.id, true)
                  ),
                fail
              )
            }
          >
            <Check size={14} />
          </button>
        )}
        <button
          type="button"
          class="iconbtn sm"
          {...tip("Delete; undo brings it back", "undo")}
          aria-label="Delete the note"
          onClick={() =>
            void dropNote(n.id).then(
              () =>
                step(
                  "Note deleted",
                  () => putNote(n),
                  () => dropNote(n.id)
                ),
              fail
            )
          }
        >
          <Trash size={14} />
        </button>
      </div>
      {places.length > 0 && (
        <div class="dplaces">
          {places.map((a, i) => (
            <button
              type="button"
              key={i}
              class="anchor mono linkish"
              title={`Show ${anchorWords(a)}`}
              onClick={() => goTo(a, n.entry)}
            >
              {anchorWords(a)}
            </button>
          ))}
        </div>
      )}
      {places.map(
        (a, i) =>
          a.quote && (
            <pre key={i} class="dquote">
              {a.quote}
            </pre>
          )
      )}
      {n.text && (
        <div
          class="prose small"
          dangerouslySetInnerHTML={{ __html: md(n.text) }}
        />
      )}
      {n.suggest && <Suggested n={n} />}
      {n.reply && (
        <div class="reply">
          <span class="who">
            Agent{n.resolved ? ` · ${ago(n.resolved)}` : ""}
          </span>
          <div
            class="prose small"
            dangerouslySetInnerHTML={{ __html: md(n.reply) }}
          />
        </div>
      )}
    </div>
  );
}

/** A note's suggested fix, as a diff; while it's open, a press applies it to its worktree, resolving the note, and ⌘Z takes both back. */
function Suggested({ n }: { n: Note }) {
  const [busy, setBusy] = useState(false);
  const s = src.value;
  const apply = async () => {
    setBusy(true);
    try {
      await s.suggestion!(name.value, n.id);
      await resolve(n.id, true, APPLIED);
      if (n.entry) {
        reread(n.entry);
      }
      step(`Suggestion applied to ${n.at.file}`, async () => {
        await s.suggestion!(name.value, n.id, true);
        await resolve(n.id, false, APPLIED);
        if (n.entry) {
          reread(n.entry);
        }
      });
    } catch (e) {
      toast(`Not applied: ${e instanceof Error ? e.message : String(e)}`);
    } finally {
      setBusy(false);
    }
  };
  return (
    <div class="sugd">
      <pre class="sd">
        {n.suggest!.from.split("\n").map((l, i) => (
          <span key={`-${i}`} class="l del">
            −{l}
          </span>
        ))}
        {n.suggest!.to.split("\n").map((l, i) => (
          <span key={`+${i}`} class="l add">
            +{l}
          </span>
        ))}
      </pre>
      {!n.resolved && s.suggestion && n.entry && (
        <button
          type="button"
          class={`btn small sugapply ${busy ? "busy" : ""}`}
          disabled={busy}
          onClick={() => void apply()}
          {...tip(
            "Write it into the worktree's file, if those lines still read as they did; undo takes it back",
            "undo"
          )}
        >
          <Check size={13} /> Apply to the worktree
        </button>
      )}
    </div>
  );
}
