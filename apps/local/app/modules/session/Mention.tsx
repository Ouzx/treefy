import { placeText } from "@treefy/core";
import type { Review } from "@treefy/core";
import type { ComponentChildren } from "preact";
import { useEffect, useLayoutEffect, useRef, useState } from "preact/hooks";

import { appWindow } from "../../shared/appwin";
import {
  Book,
  Code,
  Columns,
  CopyIcon,
  Diff,
  External,
  Message,
  Search,
  Wand,
} from "../../shared/icons";
import { hit } from "../../shared/keys";
import { afterOf } from "../../shared/lines";
import { useLayer } from "../../shared/Modal";
import { peek } from "../../shared/named";
import { yourMove } from "../../shared/nav";
import { tip } from "../../shared/Tip";
import { copy, zoomOf } from "../../shared/util";
import {
  go,
  noting,
  project,
  reviews,
  route,
  toast,
  writeNote,
} from "../../store";
import type { Anchor } from "../../types";
import { findable } from "../find/FindBar";
import { peekableAt, peekWord } from "../peek/Peek";
import { whyOf } from "../peek/why";
import { holds, inFiles, isRead, openOn, READ, reads } from "../shell/pages";
import type { Place, Read } from "../shell/pages";
import { anchorWords } from "./Session";

/**
 * The place an element stands for: the nearest one with a data-at, the node of its tree it's in, and in code the lines a range covers,
 * else the line it's on. A range that ends at the very start of a line, as a triple-click leaves it, doesn't take that line.
 */
export function placeOf(el: Element, range?: Range): Anchor | undefined {
  const box = el.closest<HTMLElement | SVGElement>("[data-at]");
  if (!box) {
    return undefined;
  }
  const at = JSON.parse(box.dataset.at!) as Anchor;
  const node = el.closest<HTMLElement>("[data-name]");
  if ((at.doc || at.text) && !at.node && node && box.contains(node)) {
    at.node = node.dataset.name;
  }
  if (at.file) {
    const rows = range
      ? [...box.querySelectorAll<HTMLElement>("[data-line]")].filter(
          (r) =>
            range.intersectsNode(r) &&
            !(
              range.endOffset === 0 &&
              r.contains(range.endContainer) &&
              !r.contains(range.startContainer)
            )
        )
      : [el.closest<HTMLElement>("[data-line]")].filter(
          (r): r is HTMLElement => !!r && box.contains(r)
        );
    const ns = rows.map((r) => Number(r.dataset.line));
    if (ns.length) {
      at.lines = [Math.min(...ns), Math.max(...ns)];
    }
  }
  return at;
}

const QUIET =
  '.dock, .scrim, .mpop, .mmenu, .notebox, input, textarea, select, [contenteditable="true"]';
const elOf = (n: Node) => (n instanceof Element ? n : n.parentElement);

const VIEWS: Record<Read, { name: string; icon: ComponentChildren }> = {
  review: { name: "Review", icon: <Columns size={14} /> },
  wizard: { name: "Wizard", icon: <Wand size={14} /> },
  diff: { name: "Diff", icon: <Diff size={14} /> },
  files: { name: "Files", icon: <Code size={14} /> },
};

/** The words picked in something with a place, with where they are, unless they're in the session or a field. */
function picked(): { at: Anchor; rect: DOMRect } | undefined {
  const s = getSelection();
  const text = s?.toString().trim();
  if (
    !s ||
    s.isCollapsed ||
    !s.rangeCount ||
    !text ||
    document.activeElement?.closest(QUIET)
  ) {
    return undefined;
  }
  const r = s.getRangeAt(0);
  const el = elOf(r.commonAncestorContainer);
  if (!el || el.closest(QUIET)) {
    return undefined;
  }
  // Only what has a place: code, a tree, a doc, a PR; the app's own words, labels and help, are no mention
  const at = placeOf(el, r);
  if (!at) {
    return undefined;
  }
  const rects = r.getClientRects();
  return {
    at: { ...at, quote: text.slice(0, 20_000) },
    rect: rects[rects.length - 1] ?? r.getBoundingClientRect(),
  };
}

/** The words picked that offer a note, while they do: the note's key takes them first. */
let wordsPicked: Anchor | undefined;

/** Writes a note on the words picked, when some are offered; whether it did. */
export function notePicked() {
  if (!wordsPicked) {
    return false;
  }
  writeNote(wordsPicked);
  return true;
}

/** The number a line the change took away had before it, the first on its row in a card. */
const wasAt = (el: Element) =>
  Number(el.closest(".cl.del")?.querySelector(".ln")?.textContent) || undefined;

/** The node that explains the line of a change right-clicked in Diff, for a peek; null where none does. */
function explained(review: Review, at: Anchor, el: Element, line?: number) {
  const place = reads("review", at, review, line);
  const gone = el.closest(".cl.del");
  const its = gone ? wasAt(el) : line;
  return (
    (typeof place === "object" &&
      whyOf(review, route.value.entry!, place, its, !!gone)) ||
    null
  );
}

/**
 * On a page a change is read on: the place on each of its pages, or why it has none, of what was right-clicked, `line` as its page
 * numbers it; that line as the change has it, and whether it took it away; and in Diff the node that explains it, null for none.
 */
function waysOn(at: Anchor, el: Element, line?: number) {
  const { view, entry, commits } = route.value;
  // The other pages have the whole change, whatever commits of it are picked here: a change has another number in it
  const review =
    isRead(view) &&
    (reviews.value.get(entry ?? "") ?? reviews.value.get(`commit:${commits}`));
  // Files has the whole repo: what the change leaves alone is on none of the others
  if (!review || (view === "files" && !(at.file && holds(review, at.file)))) {
    return undefined;
  }
  // Files' lines before the change are found on the other pages by where the change has them
  const f =
    el.closest('[data-side="base"]') &&
    (review.files.find((x) => x.path === at.file) ??
      review.files.find((x) => x.from === at.file));
  const its =
    f && line
      ? afterOf(f.hunks, line)
      : { line, gone: !!el.closest(".cl.del") };
  return {
    ...its,
    to: Object.fromEntries(
      READ.map((x) => [x, reads(x, at, review, its.line)])
    ) as Record<Read, Place | string>,
    ...(view === "diff" && { why: explained(review, at, el, its.line) }),
  };
}

/** The file a place names, at its line: right there over a change you read, else in Files. */
function openFile({ at, on, was }: { at: Anchor; on: Element; was?: number }) {
  const { entry, side = "head" } = route.value;
  const line = was ?? at.lines?.[0];
  if (entry && findable()) {
    // A line the change took away is in the file as it was before, by the name it had
    const gone = on.closest(".cl.del") ? (line ?? 0) : undefined;
    const review = reviews.value.get(entry);
    peek(
      {
        path: inFiles({ file: at.file }, review, line, gone).file!,
        line,
        at: { entry, side: gone === undefined ? "head" : "base" },
      },
      on
    );
  } else {
    go({
      view: "files",
      file: at.file,
      line,
      symbol: undefined,
      ...(entry && { entry, side }),
    });
  }
}

/**
 * Mentions, on every page: words picked anywhere offer a note on them, quoted from where they are, and a right-click on anything with a
 * place (a node, a change, lines of code, a file, a doc, a PR) notes that, or copies it; the note's box opens there (NoteBox.tsx).
 * Shift with the right-click keeps the browser's menu, but in the app window, which has none.
 */
export function Mention() {
  const inApp = appWindow(location.search, !!window.TREEFY_SNAPSHOT);
  const [pop, setPop] = useState<{
    x: number;
    y: number;
    at: Anchor;
    /** Your agent's words they're in, a popover, over all the page: the offer goes in it, or it would lie under it. */
    over?: Element;
  }>();
  // In a place of its own on the page, which nothing else is drawn before: it alone goes into the popover, and back
  const home = useRef<HTMLDivElement>(null);
  const offer = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (offer.current) {
      // First in it: at its end, words picked down to the last would hold its own
      (pop?.over ?? home.current!).prepend(offer.current);
    }
    // Closed, its words are out of sight, and no longer offered
    const shut = (e: Event) =>
      (e as ToggleEvent).newState === "closed" && setPop(undefined);
    const { over } = pop ?? {};
    over?.addEventListener("toggle", shut);
    return () => over?.removeEventListener("toggle", shut);
  }, [!pop, pop?.over]);
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    at: Anchor;
    /** What was right-clicked, where a note on it opens. */
    on: Element;
    quote?: string;
    word?: ReturnType<typeof peekableAt>;
    /** The line it's on, as its page numbers it, and, one the change took away, its number before. */
    line?: number;
    was?: number;
  }>();
  // Up as far as it takes to be whole in the window, once it's drawn: a grey entry says why, on lines of its own
  const box = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = box.current;
    if (el && menu) {
      const most = innerHeight / zoomOf() - 8 - el.offsetHeight;
      el.style.top = `${Math.max(8, Math.min(menu.y, most))}px`;
    }
  }, [menu]);
  // Each is a layer while it shows: Esc closes it when it's on top
  useLayer(!!pop || !!menu, () => (setPop(undefined), setMenu(undefined)));
  wordsPicked = pop?.at;
  useEffect(() => {
    // Put away by Esc or by the peek of the word picked, they're offered again only once other words are: any key let go offers
    // them, Esc and F12 too, and the offer came back over the peek and took each Esc from it
    let put: string | undefined;
    const words = () => String(getSelection() ?? "");
    // The note's box closed, its words given back: they're offered as they were before it, and the key that closed it, let go, puts
    // nothing away
    let back = false;
    let was = false;
    const look = () =>
      setTimeout(() => {
        const p = project.value && words() !== put ? picked() : undefined;
        const z = zoomOf();
        setPop(
          p && {
            x: Math.min(p.rect.right, innerWidth - 170 * z) / z,
            y:
              (p.rect.bottom + 40 * z > innerHeight
                ? p.rect.top - 40 * z
                : p.rect.bottom + 6 * z) / z,
            at: p.at,
            over:
              getSelection()?.anchorNode?.parentElement?.closest(".cpop") ??
              undefined,
          }
        );
      }, 0);
    const up = (e: Event) =>
      !(e.target as Element).closest?.(".mpop, .mmenu") && look();
    const key = (e: KeyboardEvent) => {
      const own = back && e.type === "keyup";
      back = false;
      if (own) {
        return;
      }
      if (hit(e, "close") || hit(e, "peek") || hit(e, "uses")) {
        put = words();
        setPop(undefined);
      } else if (e.type === "keyup") {
        up(e);
      }
    };
    // By touch the system's own handles pick, and let go with no event but the selection's: offered once it holds still
    let touch = false;
    let still = 0;
    const gone = () => {
      clearTimeout(still);
      if (getSelection()?.isCollapsed) {
        put = undefined;
        setPop(undefined);
      } else if (touch) {
        still = window.setTimeout(look, 400);
      }
    };
    const shut = noting.subscribe((n) => {
      if (was && !n) {
        put = undefined;
        back = true;
        look();
      }
      was = !!n;
    });
    const away = () => (setPop(undefined), setMenu(undefined));
    // The app scrolls too, as it puts a page back in its place after Back: only your own scroll closes the menu
    let yours = yourMove();
    const scrolled = () => {
      setPop(undefined);
      if (yours()) {
        setMenu(undefined);
      }
    };
    const down = (e: PointerEvent) => {
      touch = e.pointerType === "touch";
      if (!(e.target as Element).closest?.(".mmenu")) {
        setMenu(undefined);
      }
    };
    const ctx = (e: MouseEvent) => {
      const el = e.target as Element;
      if (
        (e.shiftKey && !inApp) ||
        !project.value ||
        el.closest(`${QUIET}, a[href]`)
      ) {
        return;
      }
      const s = getSelection();
      const r =
        s && !s.isCollapsed && s.rangeCount ? s.getRangeAt(0) : undefined;
      // A right-click on the words picked: the place they span, and the words
      const on =
        r && el.closest("[data-at]")?.contains(r.commonAncestorContainer)
          ? r
          : undefined;
      const at = placeOf(el, on);
      if (!at) {
        return;
      }
      e.preventDefault();
      setPop(undefined);
      const quote = on ? s!.toString().trim().slice(0, 20_000) : undefined;
      // On a name in code: what Ctrl+click on it opens
      const word = peekableAt(e.clientX, e.clientY);
      const z = zoomOf();
      // A line the change took away has no number after it: it goes by where it stood
      const row = el.closest<HTMLElement>("[data-line], [data-pos]");
      const line = Number(row?.dataset.line ?? row?.dataset.pos) || undefined;
      const was = wasAt(el);
      yours = yourMove();
      setMenu({
        x: Math.min(e.clientX, innerWidth - 300 * z) / z,
        y: e.clientY / z,
        at,
        on: el,
        ...(quote && { quote }),
        ...(word && { word }),
        ...(line && { line }),
        ...(was && { was }),
      });
    };
    document.addEventListener("pointerup", up);
    document.addEventListener("keydown", key);
    document.addEventListener("keyup", key);
    document.addEventListener("selectionchange", gone);
    document.addEventListener("scroll", scrolled, true);
    document.addEventListener("pointerdown", down);
    document.addEventListener("contextmenu", ctx);
    addEventListener("blur", away);
    return () => {
      shut();
      clearTimeout(still);
      document.removeEventListener("pointerup", up);
      document.removeEventListener("keydown", key);
      document.removeEventListener("keyup", key);
      document.removeEventListener("selectionchange", gone);
      document.removeEventListener("scroll", scrolled, true);
      document.removeEventListener("pointerdown", down);
      document.removeEventListener("contextmenu", ctx);
      removeEventListener("blur", away);
    };
  }, []);
  const done = (run: () => void) => () => {
    run();
    getSelection()?.removeAllRanges();
    setPop(undefined);
    setMenu(undefined);
  };
  // The words stay picked: the note's box gives them back
  const note = (at: Anchor, on?: Element) => () => {
    setPop(undefined);
    setMenu(undefined);
    writeNote(at, on);
  };
  const { view } = route.value;
  // As the page draws, not as it was pressed: a change still on its way then brings them once it's in
  const ways = menu && waysOn(menu.at, menu.on, menu.line);
  // Where it is, and the words a place quotes of itself, as a pre-review's call does
  const place = menu && anchorWords(menu.at);
  const said =
    menu?.at.quote && placeText(menu.at)
      ? ` ${anchorWords({ quote: menu.at.quote })}`
      : "";
  return (
    <>
      <div ref={home} class="mphome">
        {pop && (
          // Pressing it mustn't drop the words picked
          <div
            ref={offer}
            class="mpop"
            style={{ left: `${pop.x}px`, top: `${pop.y}px` }}
            onMouseDown={(e) => e.preventDefault()}
          >
            <button
              type="button"
              onClick={note(pop.at)}
              {...tip(
                `A note for your agent on these words${placeText(pop.at) ? `, from ${anchorWords(pop.at)}` : ""}`,
                "note"
              )}
            >
              <Message size={14} /> Add to session
            </button>
          </div>
        )}
      </div>
      {menu && (
        <div
          ref={box}
          class="mmenu"
          style={{ left: `${menu.x}px`, top: `${menu.y}px` }}
          onMouseDown={(e) => e.preventDefault()}
          onContextMenu={(e) => e.preventDefault()}
        >
          <div class="mmh mono">
            {place}
            {said}
          </div>
          {menu.word && (
            <button
              type="button"
              onClick={done(() => peekWord(menu.word!))}
              {...tip(
                `Where ${menu.word.word} is defined, and where it's used`,
                "peek",
                "uses"
              )}
            >
              <Search size={14} /> See references and uses
            </button>
          )}
          <button type="button" onClick={note(menu.at, menu.on)}>
            <Message size={14} /> Add to the review session
          </button>
          {menu.quote && (
            <button
              type="button"
              onClick={note({ ...menu.at, quote: menu.quote })}
            >
              <Message size={14} /> Add the selected words
            </button>
          )}
          {ways?.why !== undefined && (
            // Its words beside the line, with Diff as it is under them
            <button
              type="button"
              disabled={!ways.why}
              onClick={done(() => ways.why && peek(ways.why, menu.on))}
            >
              <Book size={14} /> Explain here
              {!ways.why && <span class="why">No node explains it</span>}
            </button>
          )}
          {ways &&
            READ.filter((x) => x !== view).map((x) => {
              const its = VIEWS[x];
              const to = ways.to[x];
              return (
                <button
                  key={x}
                  type="button"
                  disabled={typeof to !== "object"}
                  onClick={done(
                    () =>
                      typeof to === "object" &&
                      openOn(x, to, ways.line, ways.gone, menu.was)
                  )}
                >
                  {its.icon} Open in {its.name}
                  {typeof to === "string" && <span class="why">{to}</span>}
                </button>
              );
            })}
          {menu.at.file && (
            // The file at the line: in a card over a change you read, as after it or, on a line it took away, before it; elsewhere in
            // Files. Its words say which, apart from Open in Files, which goes there
            <button type="button" onClick={done(() => openFile(menu))}>
              <External size={14} />{" "}
              {findable()
                ? "Peek at the file"
                : view === "files" && menu.at.lines
                  ? "Go to"
                  : "Open the file"}
              {menu.at.lines
                ? `${findable() ? "," : view === "files" ? "" : " at"} line ${menu.was ?? menu.at.lines[0]}`
                : ""}
            </button>
          )}
          <button
            type="button"
            onClick={done(
              () =>
                void copy(menu.quote ?? place!).then((ok) =>
                  toast(
                    ok
                      ? "Copied"
                      : "Copy failed: your browser blocked the clipboard"
                  )
                )
            )}
          >
            <CopyIcon size={14} />{" "}
            {menu.quote ? "Copy the selected words" : "Copy where it is"}
          </button>
          {!inApp && (
            <div class="mmf faint">
              Shift and right-click for the browser's menu
            </div>
          )}
        </div>
      )}
    </>
  );
}
