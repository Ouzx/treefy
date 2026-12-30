import { effect } from "@preact/signals";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";

import { Arrow, ArrowLeft } from "../../shared/icons";
import { controlOf, hit, inField, stepTo, which } from "../../shared/keys";
import { asWord, wordAt, wordIn } from "../../shared/lit";
import { useLayer } from "../../shared/Modal";
import { peek, peeking } from "../../shared/named";
import type { Peeked, Peeking } from "../../shared/named";
import { scrollPane, sliding } from "../../shared/scroll";
import { tip } from "../../shared/Tip";
import { popRoom, zoomOf } from "../../shared/util";
import { go, isFilling, route, toHash, writeNote } from "../../store";
import type { Side } from "../../types";
import { goLinked } from "../settings/LinkedRepos";
import { InFile, Named } from "./Code";
import type { Use } from "./Code";
import { InDoc } from "./InDoc";
import { InGit } from "./InGit";
import { FileName, noted, Step } from "./Step";
import type { At, Doc, File as FileAt, Frame, Word } from "./Step";

export { marked } from "./Code";

/** Where a row of code is: its file and line, and the side of the review it's on; a change's removed line is on its base. */
function placeOf(
  row: HTMLElement
): { path: string; line?: number; at?: At } | undefined {
  const line = Number(row.dataset.line) || undefined;
  if (row.classList.contains("pk-l")) {
    const path = row.closest<HTMLElement>(".pk-code")?.dataset.path;
    return path
      ? { path, line, at: peeking.peek()?.steps.at(-1)?.at }
      : undefined;
  }
  const inFile = row.classList.contains("fl");
  const box = row.closest<HTMLElement>(inFile ? ".vbody" : ".chg[data-at]");
  const { file } = JSON.parse(box?.dataset.at ?? "{}") as { file?: string };
  const entry = inFile ? box?.dataset.entry : route.value.entry;
  const side = inFile
    ? (box?.dataset.side as Side)
    : row.classList.contains("del")
      ? "base"
      : "head";
  return file
    ? { path: file, line, at: entry ? { entry, side } : undefined }
    : undefined;
}

/** The name of code under a point of the page where a peek opens, as a Ctrl+click there would read it; our right-click menu offers it. */
export function peekableAt(x: number, y: number) {
  const w = wordAt(x, y);
  const place = w && placeOf(w.row);
  return w && place ? { word: w.word, range: w.range, place } : undefined;
}

/** Opens the peek a Ctrl+click on that name opens: where it is defined, or its uses when asked from its definition. */
export const peekWord = (
  { word, range, place }: NonNullable<ReturnType<typeof peekableAt>>,
  mode: Word["mode"] = "defs"
) => peek({ word, mode, ...place }, range);

/** The peek a use was opened in Files from, as it was, and the step of history it was on: there again as you come back to that. */
let left: { p: Peeking; step?: number; at: string } | undefined;
const stepNow = () => (history.state as { id?: number } | null)?.id;

// A move elsewhere closes it: what it opened at may be gone. The page saying in the address what you read on it is none, as Review
// does once a scroll rests: a name pressed right after one had its peek closed by it
let page = "";
effect(() => {
  const r = route.value;
  const at = toHash(r);
  const was = page;
  page = `${r.view} ${r.entry ?? ""}`;
  if (isFilling() && page === was) {
    return;
  }
  peeking.value = undefined;
  if (left && left.at === at && left.step === stepNow()) {
    const { p } = left;
    left = undefined;
    void again(p, at);
  }
});

/** Opens a peek again at the name it was asked on, once the page has drawn that and its scroll is back; with that gone, near the middle. */
async function again(p: Peeking, at: string) {
  const [s] = p.steps;
  let on: Range | undefined;
  let y: number | undefined;
  for (let i = 0; i < 90; i++) {
    await new Promise((done) => requestAnimationFrame(done));
    if (toHash(route.peek()) !== at || peeking.peek()) {
      return;
    }
    on = s && "word" in s ? nameAt(s) : undefined;
    const now = on?.getBoundingClientRect().top;
    // Where it was the frame before: the scroll is back
    if (now !== undefined && now === y && i > 12) {
      break;
    }
    y = now;
  }
  peeking.value = { ...p, on };
}

/** The name a peek was asked on, on the page: in the row of its file and line. */
function nameAt(s: Word): Range | undefined {
  const row = [
    ...document.querySelectorAll<HTMLElement>(
      `main [data-line="${s.line ?? 0}"]`
    ),
  ].find((x) => placeOf(x)?.path === s.path && x.textContent?.includes(s.word));
  if (!row) {
    return undefined;
  }
  const words = document.createTreeWalker(
    row.querySelector(".src") ?? row,
    NodeFilter.SHOW_TEXT
  );
  for (let n = words.nextNode(); n; n = words.nextNode()) {
    const i = n.textContent!.search(asWord(s.word));
    if (i !== -1) {
      const r = document.createRange();
      r.setStart(n, i);
      r.setEnd(n, i + s.word.length);
      return r;
    }
  }
  return undefined;
}

/**
 * The peek (ADR-157), and the keys that ask for one of code: a reference pressed anywhere opens what it names right there
 * (shared/named.ts#peek); in any code, Ctrl or Cmd and a click, or F12, on a name opens where it is defined, with Shift its uses.
 * Holding Ctrl or Cmd underlines the name under the pointer.
 */
export function PeekKeys() {
  useEffect(() => {
    let last: { x: number; y: number } | undefined;
    const hl =
      typeof Highlight === "undefined" || !("highlights" in CSS)
        ? undefined
        : CSS.highlights;
    const lit = (r?: Range) =>
      r ? hl?.set("treefy-name", new Highlight(r)) : hl?.delete("treefy-name");
    const ready = (on: boolean) =>
      document.documentElement.classList.toggle("pk-ready", on);
    const ask = (w: ReturnType<typeof wordIn>, mode: Word["mode"]) => {
      const place = w && placeOf(w.row);
      if (!w || !place) {
        return false;
      }
      peekWord({ word: w.word, range: w.range, place }, mode);
      return true;
    };
    const move = (e: PointerEvent) => {
      last = { x: e.clientX, y: e.clientY };
      const on = e.ctrlKey || e.metaKey;
      ready(on);
      lit(on ? wordAt(e.clientX, e.clientY)?.range : undefined);
    };
    const click = (e: MouseEvent) => {
      // A PR, a branch, a repo or a commit named in words: its card, right there, whatever the words are on
      const git = (e.target as Element).closest<HTMLElement>("[data-git]");
      if (git && !e.ctrlKey && !e.metaKey) {
        e.preventDefault();
        e.stopPropagation();
        peek({ git: git.dataset.git! }, git);
        return;
      }
      if (
        (e.ctrlKey || e.metaKey) &&
        e.button === 0 &&
        ask(wordAt(e.clientX, e.clientY), e.shiftKey ? "uses" : "defs")
      ) {
        e.preventDefault();
        e.stopPropagation();
      }
    };
    const down = (e: KeyboardEvent) => {
      if (e.key === "Control" || e.key === "Meta") {
        ready(true);
        if (last) {
          lit(wordAt(last.x, last.y)?.range);
        }
      } else if ((hit(e, "peek") || hit(e, "uses")) && !inField(e)) {
        // The word picked, else the one under the pointer
        const s = getSelection();
        const w =
          s && !s.isCollapsed && s.anchorNode
            ? wordIn(s.anchorNode, s.anchorOffset)
            : last && wordAt(last.x, last.y);
        if (ask(w, e.shiftKey ? "uses" : "defs")) {
          e.preventDefault();
        }
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === "Control" || e.key === "Meta") {
        (ready(false), lit());
      }
    };
    const away = () => (ready(false), lit());
    addEventListener("pointermove", move, { passive: true });
    addEventListener("click", click, true);
    addEventListener("keydown", down, true);
    addEventListener("keyup", up);
    addEventListener("blur", away);
    return () => {
      removeEventListener("pointermove", move);
      removeEventListener("click", click, true);
      removeEventListener("keydown", down, true);
      removeEventListener("keyup", up);
      removeEventListener("blur", away);
    };
  }, []);
  const p = peeking.value;
  return p ? <Peek key={p.id} p={p} /> : null;
}

/** Where a step's place is on a page of its own: its file in Files, its doc in Docs. */
const pageOf = (s: FileAt | Doc) =>
  "doc" in s
    ? { view: "docs" as const, doc: s.doc }
    : {
        view: "files" as const,
        file: s.path,
        line: s.line,
        symbol: s.symbol,
        ...(s.at?.entry && { entry: s.at.entry, side: s.at.side }),
      };
/** The page's keys, which do nothing under a peek: what's picked there and its marks stay as they are. */
const UNDER = [
  "up",
  "down",
  "out",
  "in",
  "open",
  "act",
  "scrollUp",
  "scrollDown",
  "scrollLeft",
  "scrollRight",
  "pageUp",
  "pageDown",
] as const;
/** The keys that still do what they do anywhere: another page or dialog, the note, undo. */
const PASS = [
  "close",
  "overview",
  "review",
  "wizard",
  "diff",
  "prs",
  "files",
  "docs",
  "box",
  "help",
  "settings",
  "session",
  "note",
  "undo",
  "redo",
  "back",
  "forward",
  "peek",
  "uses",
  "zen",
] as const;

/** From what it opened at, and from the window's edges. */
const GAP = 6;
const EDGE = 8;

/** The edges of what a peek opened at: a word's or a reference's last line; undefined once it's drawn no more. */
function edgesOf(on: Element | Range | undefined) {
  // A name that fills its span ends at the next text's start, an empty box after its own
  const r = [...(on?.getClientRects() ?? [])].findLast((x) => x.width);
  return r
    ? { left: r.left, top: r.top, bottom: Math.min(r.bottom, r.top + 40) }
    : undefined;
}

/**
 * The card itself: under what was pressed, or over it where there's more room, never on it; as tall as what it shows needs, its own
 * scroll the rest. A reference in it goes a step on in it, and A or its arrow a step back. Esc or a press outside closes it, and the
 * page has its keys, its scroll and its pick as they were.
 */
function Peek({ p }: { p: Peeking }) {
  const box = useRef<HTMLDivElement>(null);
  const [out, setOut] = useState(false);
  const s = p.steps.at(-1)!;
  // The place picked among a name's: what Open and a note take
  const [place, setPlace] = useState<Use>();
  const at = "word" in s ? place : "git" in s ? undefined : s;
  // A change being read is never left from here, but for a use picked, which Back brings back as it was (ADR-171); nor a doc for itself
  const { view, doc } = route.value;
  const leaves =
    at &&
    (!["review", "wizard", "diff"].includes(view) || place?.use) &&
    !("doc" in at && at.doc === doc);
  // Which way the last step went, for its slide
  const was = useRef(p.steps.length);
  const way =
    p.steps.length === was.current
      ? ""
      : p.steps.length > was.current
        ? "on"
        : "back";
  useEffect(() => void (was.current = p.steps.length));

  const close = () => {
    setOut(true);
    setTimeout(() => {
      if (peeking.peek() === p) {
        peeking.value = undefined;
      }
    }, 120);
  };
  const back = () => {
    if (p.steps.length > 1) {
      peeking.value = { ...p, steps: p.steps.slice(0, -1) };
    } else {
      close();
    }
  };
  const repo = at?.at?.repo;
  const open = () => {
    if (!at) {
      return;
    }
    if (repo) {
      return void goLinked(repo, pageOf(at));
    }
    if ("word" in s && place) {
      left = {
        p: {
          ...p,
          steps: [
            ...p.steps.slice(0, -1),
            {
              ...s,
              mode: place.use ? "uses" : "defs",
              pick: { path: place.path, line: place.line! },
            },
          ],
        },
        step: stepNow(),
        at: toHash(route.peek()),
      };
    }
    go(pageOf(at));
  };
  useLayer(!out, close, box);

  useLayoutEffect(() => {
    const el = box.current!;
    // What it's about stays lit under it, where your eye comes back to
    if (p.on && CSS.highlights) {
      const r = p.on instanceof Range ? p.on : document.createRange();
      if (p.on instanceof Element) {
        r.selectNodeContents(p.on);
      }
      CSS.highlights.set("peeked", new Highlight(r));
    }
    let last = edgesOf(p.on);
    let over = false;
    const put = (fresh: boolean) => {
      const z = zoomOf();
      last = edgesOf(p.on) ??
        last ?? {
          left: innerWidth / 3,
          top: innerHeight / 4,
          bottom: innerHeight / 4,
        };
      if (fresh) {
        el.style.maxHeight = "";
        const it = popRoom(
          last,
          last.bottom,
          el.offsetHeight * z,
          innerHeight,
          GAP,
          EDGE
        );
        over = it.at === "over";
        el.style.maxHeight = `min(var(--pk-cap), ${Math.max(it.room / z, 160)}px)`;
      }
      const [w, h] = [el.offsetWidth * z, el.offsetHeight * z];
      const x = Math.max(EDGE, Math.min(last.left - 12, innerWidth - EDGE - w));
      const y = Math.max(
        EDGE,
        Math.min(
          over ? last.top - GAP - h : last.bottom + GAP,
          innerHeight - EDGE - h
        )
      );
      el.style.left = `${x / z}px`;
      el.style.top = `${y / z}px`;
      el.style.transformOrigin = `${Math.max(0, last.left - x) / z}px ${over ? "100%" : "0"}`;
    };
    put(true);
    // What it shows grew or a step changed it: placed anew; the page under it scrolled: along with what it's about
    const grown = new ResizeObserver(() => put(true));
    grown.observe(el);
    const scrolled = (e: Event) =>
      !(e.target instanceof Node && el.contains(e.target)) && put(false);
    const sized = () => put(true);
    // Zen's slide moves the page with no scroll to say so (modules/shell/zen.ts#slide): along with it, each frame till it ends
    let frame = 0;
    const unslide = sliding.subscribe((on) => {
      cancelAnimationFrame(frame);
      const step = () => {
        put(false);
        frame = on ? requestAnimationFrame(step) : 0;
      };
      step();
    });
    addEventListener("scroll", scrolled, { capture: true, passive: true });
    addEventListener("resize", sized);
    return () => {
      CSS.highlights?.delete("peeked");
      grown.disconnect();
      unslide();
      cancelAnimationFrame(frame);
      removeEventListener("scroll", scrolled, { capture: true });
      removeEventListener("resize", sized);
    };
  }, [p.on]);
  // It has the keys: the control under it keeps no Enter or Space, and closing gives them back (shared/Modal.tsx#useLayer)
  useLayoutEffect(() => box.current!.focus({ preventScroll: true }), []);
  useLayoutEffect(() => {
    const keys = (e: KeyboardEvent) => {
      const el = box.current;
      // What opened over it has its own: a note's box, a dialog, a menu
      if (
        !el ||
        out ||
        inField(e) ||
        e.key === "Tab" ||
        document.querySelector(".scrim, .menu, .mmenu, :popover-open")
      ) {
        return;
      }
      if (hit(e, "note") && getSelection()?.isCollapsed !== false && at) {
        e.preventDefault();
        e.stopImmediatePropagation();
        return writeNote(noted(at), el);
      }
      if (which(e, PASS) || e.ctrlKey || e.metaKey) {
        return;
      }
      e.stopImmediatePropagation();
      const k = which(e, UNDER);
      if (
        !k ||
        ((k === "open" || k === "act") &&
          controlOf(e.target, document.documentElement) &&
          // A use pressed has the keys: Enter opens it, as a second press does
          !(k === "open" && (e.target as Element).closest(".pk-rl")))
      ) {
        return;
      }
      e.preventDefault();
      if (k === "out") {
        back();
      } else if (k === "open") {
        if (leaves) {
          open();
        }
      } else if (k !== "act" && k !== "in") {
        const pane = el.querySelector(".pk-lines, .pk-doc");
        const dir = /up$/i.test(k)
          ? "up"
          : /left$/i.test(k)
            ? "left"
            : /right$/i.test(k)
              ? "right"
              : "down";
        // Down a list of places, one after another; else down what's shown
        if ((k === "up" || k === "down") && "word" in s) {
          walkPlaces(el, k === "down");
        } else if (pane) {
          scrollPane(pane, dir, k === "pageUp" || k === "pageDown", e.repeat);
        }
      }
    };
    addEventListener("keydown", keys, true);
    return () => removeEventListener("keydown", keys, true);
  });
  return (
    <div
      ref={box}
      class={`pk ${"word" in s ? "wide" : "git" in s ? "small" : ""} ${out ? "out" : ""}`}
      data-repo={repo}
      role="dialog"
      aria-label={
        "word" in s
          ? `${s.mode === "defs" ? "Where" : "Uses of"} ${s.word}`
          : "git" in s
            ? s.git
            : "doc" in s
              ? (s.node ?? s.doc)
              : (s.symbol ?? s.path)
      }
      tabIndex={-1}
    >
      <Shown
        // A step is a view of its own: its folds, its scroll
        key={`${p.steps.length} ${JSON.stringify(s)}`}
        s={s}
        way={way}
        onPlace={setPlace}
        onOpen={() => leaves && open()}
        lead={
          p.steps.length > 1 && (
            <button
              type="button"
              class="iconbtn sm"
              aria-label="Back"
              {...tip("Back to what it showed before", "out")}
              onClick={back}
            >
              <ArrowLeft size={14} />
            </button>
          )
        }
        end={
          leaves && (
            <button
              type="button"
              class="iconbtn sm"
              aria-label={"doc" in at ? "Open it in Docs" : "Open it in Files"}
              {...tip(
                "doc" in at ? "Open it in Docs" : "Open it in Files",
                "open"
              )}
              onClick={open}
            >
              <Arrow size={14} />
            </button>
          )
        }
      />
    </div>
  );
}

/** W and S over the places of a name: the next one picked, and in sight. */
function walkPlaces(el: Element, down: boolean) {
  const all = [...el.querySelectorAll<HTMLElement>(".pk-rl")];
  const i = all.findIndex((x) => x.getAttribute("aria-selected") === "true");
  const to = all[stepTo(all.length, i, down) ?? -1];
  to?.click();
  to?.scrollIntoView({ block: "nearest" });
}

function Shown({
  s,
  onPlace,
  onOpen,
  ...frame
}: Frame & {
  s: Peeked;
  onPlace: (p: Use) => void;
  onOpen: () => void;
}) {
  return "word" in s ? (
    <Named s={s} onPlace={onPlace} onOpen={onOpen} {...frame} />
  ) : "git" in s ? (
    <InGit s={s} {...frame} />
  ) : "doc" in s ? (
    <InDoc s={s} {...frame} />
  ) : (
    <Step title={<FileName path={s.path} symbol={s.symbol} />} {...frame}>
      <InFile s={s} />
    </Step>
  );
}
