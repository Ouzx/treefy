import { batch, effect, signal } from "@preact/signals";
import { firstLine, idWords, placeText } from "@treefy/core";
import { useEffect, useRef, useState } from "preact/hooks";

import { placeRoute, routeOf } from "../../shared/from";
import {
  Check,
  CopyIcon,
  Diff,
  Message,
  Minus,
  PathIcon,
  Pencil,
  Plus,
  Trash,
  X,
} from "../../shared/icons";
import { which } from "../../shared/keys";
import { render as md } from "../../shared/md";
import { covered, Modal, useLayer } from "../../shared/Modal";
import { PrMark } from "../../shared/PrMark";
import { allPrs } from "../../shared/prs";
import { Keyed, tip } from "../../shared/Tip";
import { TOURS } from "../../shared/tour";
import { used } from "../../shared/used";
import { ago, copy, store as keep, plural } from "../../shared/util";
import {
  dropNote,
  editing,
  fromHere,
  go,
  imageFolder,
  loadNotes,
  name,
  newSessionId,
  nextKind,
  noteId,
  noteRefs,
  notes,
  openSession,
  project,
  putNote,
  readFile,
  renameSession,
  reread,
  resolvedHere,
  reviews,
  route,
  sessionId,
  sessionList,
  sessionOpen,
  src,
  step,
  toast,
} from "../../store";
import { APPLIED } from "../../types";
import type { Anchor, Note, NoteKind } from "../../types";
import { showPlace } from "../find/FindBar";
import { startTour, touring } from "../help/Tour";
import { notedOn } from "../record/names";
import { fitSize } from "./size";

/** Open as the page loaded, as it was left: its field waits for a press, so the page's keys work at once. */
let restored = sessionOpen.peek();

/** What's being written, kept over a fold and a reload till it's sent, apart for each project: its words and its images. */
interface Unsent {
  text: string;
  images: string[];
  /** A fix suggested for the lines the first place names: which, how they read, and as edited here. */
  fix?: { for: string; from: string; to: string };
}
const unsentKey = (at = name.value) => `treefy:unsent:${at}`;
const unsent = (at = name.value) =>
  keep.get<Unsent>(unsentKey(at), { text: "", images: [] as string[] });
/** The sent note edited in each project, as written so far, till it's sent or let go: never kept as what's unsent. */
const edits = new Map<string, Unsent>();
/** What the composer holds: here, not in it, so folded it loses nothing, and a note saved meanwhile is out of it as it opens again. */
const composer = signal<Unsent>(unsent());
effect(() => {
  const at = name.value;
  composer.value = (editing.peek() && edits.get(at)) || unsent(at);
});
/** Changes it, kept at once, so a reload right after a key loses nothing. */
const compose = (x: Partial<Unsent>) => {
  composer.value = { ...composer.value, ...x };
  if (editing.value) {
    edits.set(name.value, composer.value);
  } else {
    keep.set(unsentKey(), composer.value);
  }
};
/** A sent note back in the composer as a draft: its words, places, kind and fix as they were. */
const editNote = (n: Note) => {
  if (editing.value?.id === n.id) {
    return;
  }
  const { file, lines } = n.at;
  batch(() => {
    editing.value = n;
    noteRefs.value = placesOf(n);
    nextKind.value = n.kind;
    compose({
      text: n.text,
      images: n.images ?? [],
      fix:
        n.suggest && file && lines
          ? { for: `${file}:${lines.join("-")}`, ...n.suggest }
          : undefined,
    });
  });
};

/** Files dragged over the window; and the ones let go there, till the composer takes them. */
const over = signal(false);
const dropped = signal<readonly File[]>([]);

/** Opens another session, or a new one, then `done`; refused, it says why, and the one open stays. */
async function turnTo(done: () => void, id?: string) {
  try {
    await openSession(id);
    done();
  } catch (e) {
    toast(
      `The session wasn't opened: ${e instanceof Error ? e.message : String(e)}`
    );
  }
}

/** The image shown large, by its name in the store. */
const large = signal<string | undefined>(undefined);

/** Where a note points, in words. */
export function anchorWords(a?: Anchor) {
  if (!a || !placeText(a)) {
    return a?.quote
      ? `“${a.quote.replaceAll(/\s+/g, " ").slice(0, 40)}${a.quote.length > 40 ? "…" : ""}”`
      : "The whole change";
  }
  const parts: string[] = [];
  if (a.text === "message") {
    parts.push("Review message");
  }
  if (a.pr) {
    parts.push(`${a.pr.startsWith("pr:") ? "PR " : ""}${idWords(a.pr)}`);
  }
  if (a.text === "description") {
    parts.push("description");
  }
  if (a.text && a.node) {
    parts.push(a.node);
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

/** The mark of the PR a place points at, where it's one of the PRs read: how its merging stands now. */
const PlaceMark = ({ a }: { a?: Anchor }) => {
  const p = a?.pr ? allPrs.value.find((x) => x.id === a.pr) : undefined;
  return p ? <PrMark prs={[p]} size={12} /> : null;
};

/**
 * Goes back where a note's place was added, else where the note was written: the same view, change and pick, or the tour's step
 * (shared/from.ts#routeOf). A note from before it kept that goes where it points, on its own change (shared/from.ts#placeRoute).
 */
export function goBack(n: Pick<Note, "from" | "entry">, a?: Anchor) {
  const from = a?.from ?? n.from;
  if (from) {
    const to = routeOf(from);
    if ("tour" in to) {
      const k = Math.max(
        0,
        TOURS.findIndex((t) => t.name === to.tour)
      );
      void startTour(Math.min(to.step, TOURS[k]!.steps.length - 1), k);
    } else {
      go(to);
    }
  } else if (a) {
    go(
      placeRoute(a, n.entry, {
        review: n.entry ? reviews.value.get(n.entry) : undefined,
        flows: project.value?.catalog.flows,
      })
    );
  }
}

/**
 * A press on one of a note's places: back where it was added (goBack), then to the place itself there, its lines brought into view
 * and lit, its change or node opened when that view doesn't show it (modules/find/FindBar.tsx#showPlace).
 */
function goPlace(n: Pick<Note, "from" | "entry">, a?: Anchor) {
  goBack(n, a);
  if (a) {
    void showPlace(a);
  }
}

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
  const place = placesOf(n).find((a) => placeText(a));
  if (place || n.from) {
    goBack(n, place);
  }
  toast(
    `Note ${k + 1} of ${open.length}${n.kind ? `, a ${said(n.kind)}` : ""}: ${firstLine(n).slice(0, 80) || anchorWords(n.at)}`
  );
}

/** Where a note points: its place, then the others, those with somewhere to go. */
const placesOf = (n: Note) =>
  [n.at, ...(n.refs ?? [])].filter((a) => placeText(a) || a.quote);

/** The open notes as one prompt an agent acts on: the session, each note in order with its id, change, places, the words picked there and its images' paths. */
function asPrompt(id: string, open: Note[]) {
  const one = (n: Note, i: number) => {
    const places = placesOf(n).filter((a) => placeText(a));
    const where = [
      n.entry && `on ${n.entry}`,
      places.length > 0 &&
        `at ${places.map((a) => (a.text ? placeText(a) : anchorWords(a))).join("; ")}`,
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
      ...(n.images ?? []).map(
        (x) => `   Image to open: ${imageFolder.value}/${x}`
      ),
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
  // An image let go anywhere on the window goes in the note, the session opened for it when folded; never opened by the browser in the
  // app's place
  useEffect(() => {
    const drag = (e: DragEvent) => {
      if (e.dataTransfer?.types.includes("Files")) {
        e.preventDefault();
        over.value = true;
      }
    };
    // Left for another window: on its way from one element to the next, it names the next
    const leave = (e: DragEvent) => !e.relatedTarget && (over.value = false);
    const drop = (e: DragEvent) => {
      over.value = false;
      const files = [...(e.dataTransfer?.files ?? [])];
      if (files.length) {
        e.preventDefault();
        if (project.value) {
          dropped.value = files;
          sessionOpen.value = true;
        }
      }
    };
    addEventListener("dragover", drag);
    addEventListener("dragleave", leave);
    addEventListener("drop", drop);
    return () => {
      removeEventListener("dragover", drag);
      removeEventListener("dragleave", leave);
      removeEventListener("drop", drop);
    };
  }, []);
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
  return (
    <>
      <Dock />
      {large.value && (
        <Modal
          title="Image"
          icon={<PathIcon path={large.value} size={16} />}
          cls="nlarge"
          onClose={() => (large.value = undefined)}
        >
          <img
            src={src.value.noteImage?.(name.value, large.value)}
            alt="As pasted into the note"
          />
        </Modal>
      )}
    </>
  );
}

/** A note's images, small, a press on one showing it large; in the composer each with its way out (`onDrop`), and a place for each still on its way. */
function Images({
  list,
  coming = 0,
  onDrop,
}: {
  list: readonly string[];
  coming?: number;
  onDrop?: (image: string) => void;
}) {
  return list.length + coming ? (
    <div class="nimgs">
      {list.map((x, i) => (
        <span class="nimg" key={x}>
          <button
            type="button"
            class="nimg-open"
            onClick={() => (large.value = x)}
            aria-label={`Show image ${i + 1} large`}
          >
            <img
              src={src.value.noteImage?.(name.value, x)}
              alt={`Pasted, ${i + 1}`}
            />
          </button>
          {onDrop && (
            <button
              type="button"
              class="nimg-x"
              onClick={() => onDrop(x)}
              aria-label={`Take image ${i + 1} out`}
              title="Take it out"
            >
              <X size={11} />
            </button>
          )}
        </span>
      ))}
      {Array.from({ length: coming }, (_, i) => (
        <span class="nimg coming" key={`coming-${i}`} aria-hidden="true" />
      ))}
    </div>
  ) : null;
}

function Dock() {
  const list = notes.value;
  const id = sessionId.value;
  const refs = noteRefs.value;
  const s = sessionList.value.find((x) => x.id === id);
  const open = list.filter((n) => !n.resolved);
  const { text, images, fix } = composer.value;
  // Its images: each kept by the server as it comes, the note holding their names; how many are on their way, and whether the note
  // was sent before they came
  const [coming, setComing] = useState(0);
  const sent = useRef(false);
  const attach = async (files: readonly File[]) => {
    const { addImage } = src.value;
    if (!addImage) {
      return toast(
        "This page is a snapshot, with no server to keep an image: add it in treefy app"
      );
    }
    const at = name.value;
    setComing((n) => n + files.length);
    for (const f of files) {
      try {
        const x = await addImage(at, f);
        if (name.value === at) {
          compose({ images: [...composer.value.images, x] });
        } else {
          // Another project opened meanwhile: it waits with what's unsent there
          const was = unsent(at);
          keep.set(unsentKey(at), { ...was, images: [...was.images, x] });
        }
      } catch (e) {
        // A note sent before its images were here waits, now that one won't be
        sent.current = false;
        toast(
          `The image wasn't added: ${e instanceof Error ? e.message : String(e)}`
        );
      }
      setComing((n) => n - 1);
    }
  };
  // Files let go on the window, folded or not (SessionDock)
  const files = dropped.value;
  useEffect(() => {
    if (files.length) {
      dropped.value = [];
      void attach(files);
    }
  }, [files]);
  const [busy, setBusy] = useState(false);
  const [copied, setCopied] = useState(0);
  const [menu, setMenu] = useState(false);
  // Its sessions' menu, a layer over it
  const menuBox = useRef<HTMLDivElement>(null);
  const menuBtn = useRef<HTMLButtonElement>(null);
  useLayer(menu, () => setMenu(false), [menuBox, menuBtn]);
  // The lines the first chip names, which a fix can be suggested for; another there, and the one suggested goes
  const lines =
    refs[0]?.file && refs[0].lines && !refs[0].doc ? refs[0] : undefined;
  const forKey = lines ? `${lines.file}:${lines.lines!.join("-")}` : "";
  useEffect(() => {
    if (fix && fix.for !== forKey) {
      compose({ fix: undefined });
    }
  }, [forKey]);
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
    compose({ fix: { for: forKey, from, to: from } });
  };
  const box = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  // Its name: a double-click on it turns it into a field, Enter keeps it, Esc or a press outside leaves it; never F2, the settings'
  const [naming, setNaming] = useState(false);
  const [nameText, setNameText] = useState("");
  const nameBox = useRef<HTMLInputElement>(null);
  useLayer(naming, () => setNaming(false), [nameBox]);
  useEffect(() => nameBox.current?.select(), [naming]);
  const keepName = async () => {
    if (!naming || !id) {
      return;
    }
    const to = nameText;
    setNaming(false);
    await renameSession(id, to).catch((e: unknown) =>
      toast(
        `The name wasn't kept: ${e instanceof Error ? e.message : String(e)}`
      )
    );
  };
  const draft = editing.value;
  useEffect(() => {
    if (draft) {
      box.current?.focus();
    }
  }, [draft?.id]);
  const clear = () =>
    batch(() => {
      // A sent note's draft put away: what was being written before it is back
      const was = editing.value ? unsent() : { text: "", images: [] };
      editing.value = undefined;
      edits.delete(name.value);
      noteRefs.value = [];
      nextKind.value = undefined;
      compose({ text: was.text, images: was.images, fix: undefined });
    });
  // Its size, dragged from its top-left corner or its left or top edge, kept in this browser, within the window
  const [size, setSize] = useState<{ w: number; h: number } | undefined>(() =>
    keep.get("treefy:session-size", undefined)
  );
  useEffect(() => keep.set("treefy:session-size", size), [size]);
  const dock = useRef<HTMLElement>(null);
  const drag = (e: PointerEvent, x: boolean, y: boolean) => {
    const el = dock.current;
    if (!el || e.button !== 0) {
      return;
    }
    e.preventDefault();
    const r = el.getBoundingClientRect();
    const [sx, sy] = [e.clientX, e.clientY];
    const move = (m: PointerEvent) =>
      setSize(
        fitSize(
          x ? r.width + sx - m.clientX : r.width,
          y ? r.height + sy - m.clientY : r.height
        )
      );
    const up = () => {
      removeEventListener("pointermove", move);
      removeEventListener("pointerup", up);
      document.documentElement.classList.remove("resizing");
    };
    document.documentElement.classList.add("resizing");
    addEventListener("pointermove", move);
    addEventListener("pointerup", up);
  };
  // Not while the tour walks it: the field would take the keys that step the tour; nor under what covers the page, as the ask before
  // a verdict goes to GitHub, opened with it by Shift and R, whose field keeps the caret; nor as the page loads with the session left
  // open, so the page's keys work at once: opening it, or a place added to it, puts the caret there
  useEffect(() => {
    if (restored) {
      restored = false;
      return;
    }
    if (touring.value === undefined && !covered()) {
      box.current?.focus();
    }
  }, [refs.length]);
  useEffect(
    () => end.current?.scrollIntoView({ block: "end" }),
    [list.length, id]
  );
  // An agent answers while the session is open: read it again now and then
  useEffect(() => {
    const t = setInterval(() => void loadNotes(true), 15_000);
    return () => clearInterval(t);
  }, []);
  // Where the note is written, as it'll keep it: read with the route, so it follows you as you move
  const here = fromHere();
  const add = async () => {
    // Sent once its images are here
    sent.current = coming > 0;
    if (
      (!text.trim() && !refs.length && !images.length) ||
      busy ||
      sent.current
    ) {
      return;
    }
    setBusy(true);
    const at = name.value;
    const sending = composer.value;
    try {
      const entry = route.value.entry;
      // Written before the sessions were read: the note starts one
      const session = id ?? (sessionId.value = newSessionId());
      const kind = nextKind.value;
      const suggest =
        fix && fix.to !== fix.from ? { from: fix.from, to: fix.to } : undefined;
      // Where it's written, as each of its places keeps where it was added
      const from = fromHere();
      // A sent note edited back: its id, session, change and time kept, the rest as written now; the store marks it edited when your
      // agent read the session since (shared/notes.ts#saveNote)
      const was = editing.value;
      await putNote({
        id: was?.id ?? noteId(),
        session: was?.session ?? session,
        ...(was ? was.entry && { entry: was.entry } : entry && { entry }),
        at: refs[0] ?? {},
        ...(refs.length > 1 && { refs: refs.slice(1) }),
        text: text.trim(),
        ...(images.length && { images }),
        created: was?.created ?? new Date().toISOString(),
        ...(kind && { kind }),
        ...(suggest && { suggest }),
        ...((was ? was.from : from) && { from: was ? was.from : from }),
        ...(was?.edited && { edited: was.edited }),
      });
      if (!was) {
        used({
          t: "note",
          ...(entry && { change: entry }),
          ...(kind && { kind }),
          on: notedOn(refs[0]),
          images: images.length,
        });
      }
      if (name.value === at) {
        // What you wrote, pasted or picked while it was saved stays: the next note's, or more of an edit, which stays open
        const now = composer.value;
        if (
          now === sending &&
          noteRefs.value === refs &&
          nextKind.value === kind
        ) {
          clear();
        } else if (!was) {
          noteRefs.value = noteRefs.value.filter((a) => !refs.includes(a));
          nextKind.value = nextKind.value === kind ? undefined : nextKind.value;
          compose({
            text: now.text.startsWith(text)
              ? now.text.slice(text.length)
              : now.text,
            images: now.images.filter((x) => !images.includes(x)),
            fix: now.fix === fix ? undefined : now.fix,
          });
        }
      }
    } catch (err) {
      toast(
        `The note wasn't saved: ${err instanceof Error ? err.message : String(err)}`
      );
    } finally {
      setBusy(false);
    }
  };
  useEffect(() => {
    if (!coming && sent.current) {
      void add();
    }
  }, [coming]);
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
  // Alt and T or N starts a new session, Mod and Enter copies its open notes, in its field too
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
        void turnTo(() => (setMenu(false), setCopied(0)));
      }
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  });
  return (
    <section
      ref={dock}
      class={`dock ${over.value ? "over" : ""}`}
      role="dialog"
      aria-label="Review session"
      style={
        size && {
          width: `${fitSize(size.w, size.h).w}px`,
          height: `${fitSize(size.w, size.h).h}px`,
        }
      }
    >
      {/* Its top-left corner and its left and top edges resize it, as a window's do */}
      <div
        class="dock-grip top"
        aria-hidden="true"
        onPointerDown={(e) => drag(e, false, true)}
      />
      <div
        class="dock-grip left"
        aria-hidden="true"
        onPointerDown={(e) => drag(e, true, false)}
      />
      <div
        class="dock-grip corner"
        aria-hidden="true"
        onPointerDown={(e) => drag(e, true, true)}
      />
      <header class="dockh">
        <Message size={15} />
        {naming ? (
          <input
            ref={nameBox}
            class="input dname"
            value={nameText}
            maxLength={80}
            placeholder={s?.title || "Review session"}
            aria-label="The session's name: Enter keeps it, Esc leaves it"
            onInput={(e) => setNameText(e.currentTarget.value)}
            onKeyDown={(e) => {
              // An IME's Enter takes its word, not the name
              if (e.key === "Enter" && !e.isComposing) {
                e.preventDefault();
                void keepName();
              }
            }}
          />
        ) : (
          <button
            ref={menuBtn}
            type="button"
            class="dockt"
            onClick={() => setMenu(!menu)}
            onDblClick={() => (
              setMenu(false),
              setNameText(s?.name ?? ""),
              setNaming(true)
            )}
            aria-expanded={menu}
            title="Your review sessions; a double-click on its name renames it"
          >
            <b>{s?.name || "Review session"}</b>
            <span>
              {s?.started ? `started ${ago(s.started)}` : "new"} · {open.length}{" "}
              open of {list.length}
            </span>
          </button>
        )}
        <button
          type="button"
          class="iconbtn"
          onClick={() => void turnTo(() => setMenu(false))}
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
              onClick={() => void turnTo(() => setMenu(false), x.id)}
            >
              <span class="dmt">{x.name || x.title || "No notes yet"}</span>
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
            onClick={() => void turnTo(() => setCopied(0))}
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
      <div
        class="dockc"
        onPaste={(e) => {
          const c = e.clipboardData;
          const files = [...(c?.files ?? [])];
          // A spreadsheet's cells come as words, a table and a picture of it: the words are what was meant
          const cells = ["text/plain", "text/html"].every((t) =>
            c?.types.includes(t)
          );
          if (files.length && !cells) {
            e.preventDefault();
            void attach(files);
          }
        }}
      >
        {draft && (
          <div class="dedit">
            <Pencil size={13} />
            <span>Editing a sent note: send it again to replace it</span>
            <button type="button" class="btn small ghost" onClick={clear}>
              Cancel
            </button>
          </div>
        )}
        {refs.length > 0 && (
          <div class="dockat">
            {refs.map((a, i) => (
              <span
                class="dchip"
                key={i}
                title={`${a.quote ?? anchorWords(a)}${a.from ? `\nAdded in ${a.from.label}` : ""}`}
              >
                <PlaceMark a={a} />
                <span class="mono">{anchorWords(a)}</span>
                {a.quote && placeText(a) && (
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
        {/* The places the note will carry, as a sent note shows them: where each chip was added, else where it's written, which
            follows you as you move; each goes there */}
        {here && (
          <div class="dplaces lk-carry">
            <span class="faint">{refs.length ? "Added in" : "Written in"}</span>
            {(refs.length ? refs : [undefined]).map((a, i) => {
              const back = a?.from ?? here;
              return (
                <button
                  type="button"
                  key={i}
                  class="anchor linkish"
                  title={
                    a
                      ? `Back where you added ${anchorWords(a)}`
                      : "Where the note is written: it goes back here"
                  }
                  onClick={() =>
                    goPlace({ from: here, entry: route.peek().entry }, a)
                  }
                >
                  {back.label}
                </button>
              );
            })}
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
                onClick={() => compose({ fix: undefined })}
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
              onInput={(e) =>
                compose({ fix: { ...fix, to: e.currentTarget.value } })
              }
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
        </div>
        {/* The field and what it offers on the lines picked, one whole: Suggest a fix sits in it, as a code host's comment box holds its suggestion */}
        <div class="dfield">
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
            onInput={(e) => compose({ text: e.currentTarget.value })}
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
          <Images
            list={images}
            coming={coming}
            onDrop={(x) => compose({ images: images.filter((i) => i !== x) })}
          />
          {lines && !fix && !src.value.snapshot && (
            <div class="dfield-bar">
              <button
                type="button"
                class="dsugb"
                onClick={() => void suggest()}
                title="Edit those lines as they should read: the note carries the fix, which one press applies"
              >
                <Diff size={13} /> Suggest a fix…
              </button>
            </div>
          )}
        </div>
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
  // Yours, so the bell doesn't tell you of it as your agent's
  resolvedHere[on ? "add" : "delete"](id);
  const done = await src.value.resolve(name.value, id, on, reply);
  notes.value = notes.value.map((n) => (n.id === id ? done : n));
  void loadNotes(true);
}

function Item({ n }: { n: Note }) {
  const fail = (e: unknown) =>
    toast(e instanceof Error ? e.message : String(e));
  const places = placesOf(n);
  return (
    <div
      class={`dnote ${n.resolved ? "resolved" : ""} ${editing.value?.id === n.id ? "editing" : ""}`}
    >
      <div class="dnh">
        {!places.length && <span class="faint">To your agent</span>}
        {n.kind && (
          <span class={`nkind ${n.kind} on tag`} title={KIND_TIPS[n.kind]}>
            {KIND_WORDS[n.kind]}
          </span>
        )}
        <span class="faint">
          {ago(n.created)}
          {n.edited ? " · edited" : ""}
        </span>
        <span class="spacer" />
        {/* Back to the composer as a draft; one your agent resolved stays as it is, a new note going instead */}
        {!n.resolved && (
          <button
            type="button"
            class="iconbtn sm"
            {...tip(
              "Edit it: back to the composer as a draft, sent again in its place"
            )}
            aria-label="Edit the note"
            onClick={() => editNote(n)}
          >
            <Pencil size={14} />
          </button>
        )}
        {!n.resolved && (
          <button
            type="button"
            class="iconbtn sm"
            {...tip("Mark it resolved yourself; undo takes it back")}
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
          {...tip("Delete; undo brings it back")}
          aria-label="Delete the note"
          onClick={() =>
            void dropNote(n.id).then(
              (was) =>
                step(
                  "Note deleted",
                  () => putNote(was ?? n),
                  () => dropNote(n.id)
                ),
              fail
            )
          }
        >
          <Trash size={14} />
        </button>
      </div>
      {/* Each place by where it was added, which a press goes back to; a note on none, by where it was written */}
      {(places.length > 0 || n.from) && (
        <div class="dplaces">
          {places.map((a, i) => {
            const back = a.from ?? n.from;
            return (
              <button
                type="button"
                key={i}
                class={`anchor linkish ${back ? "" : "mono"}`}
                title={
                  back
                    ? `Back where you wrote it, on ${anchorWords(a)}`
                    : `Show ${anchorWords(a)}`
                }
                onClick={() => goPlace(n, a)}
              >
                <PlaceMark a={a} />
                {back?.label ?? anchorWords(a)}
              </button>
            );
          })}
          {!places.length && (
            <button
              type="button"
              class="anchor linkish"
              title="Back where you wrote it"
              onClick={() => goBack(n)}
            >
              {n.from!.label}
            </button>
          )}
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
      <Images list={n.images ?? []} />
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
            "Write it into the worktree's file, if those lines still read as they did; undo takes it back"
          )}
        >
          <Check size={13} /> Apply to the worktree
        </button>
      )}
    </div>
  );
}
