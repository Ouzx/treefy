import { placeText } from "@treefy/core";
import { useEffect, useState } from "preact/hooks";

import { appWindow } from "../../shared/appwin";
import { CopyIcon, External, Message, Search } from "../../shared/icons";
import { hit } from "../../shared/keys";
import { useLayer } from "../../shared/Modal";
import { tip } from "../../shared/Tip";
import { copy, zoomOf } from "../../shared/util";
import { go, project, route, toast, writeNote } from "../../store";
import type { Anchor } from "../../types";
import { peekableAt, peekWord } from "../peek/Peek";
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
  '.dock, .scrim, .mpop, .mmenu, input, textarea, select, [contenteditable="true"]';
const elOf = (n: Node) => (n instanceof Element ? n : n.parentElement);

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

/** The words picked that offer to go into the review session, while they do: the key that adds to it adds them first. */
let wordsPicked: Anchor | undefined;

/** Adds the words picked to the review session, when some are offered; whether it did. */
export function notePicked() {
  if (!wordsPicked) {
    return false;
  }
  writeNote(wordsPicked);
  getSelection()?.removeAllRanges();
  return true;
}

/**
 * Mentions, on every page: words picked anywhere offer to go into the review session, as a quote from where they are, and a right-click
 * on anything with a place (a node, a change, lines of code, a file, a doc, a PR) adds it there as a chip, or copies it.
 * Shift with the right-click keeps the browser's menu, but in the app window, which has none.
 */
export function Mention() {
  const inApp = appWindow(location.search, !!window.TREEFY_SNAPSHOT);
  const [pop, setPop] = useState<{ x: number; y: number; at: Anchor }>();
  const [menu, setMenu] = useState<{
    x: number;
    y: number;
    at: Anchor;
    quote?: string;
    word?: ReturnType<typeof peekableAt>;
  }>();
  // Each is a layer while it shows: Esc closes it when it's on top
  useLayer(!!pop || !!menu, () => (setPop(undefined), setMenu(undefined)));
  wordsPicked = pop?.at;
  useEffect(() => {
    // Put away by Esc or by the peek of the word picked, they're offered again only once other words are: any key let go offers
    // them, Esc and F12 too, and the offer came back over the peek and took each Esc from it
    let put = false;
    const look = () =>
      setTimeout(() => {
        const p = !put && project.value ? picked() : undefined;
        const z = zoomOf();
        setPop(
          p && {
            x: Math.min(p.rect.right, innerWidth - 170 * z) / z,
            y:
              (p.rect.bottom + 40 * z > innerHeight
                ? p.rect.top - 40 * z
                : p.rect.bottom + 6 * z) / z,
            at: p.at,
          }
        );
      }, 0);
    const up = (e: Event) =>
      !(e.target as Element).closest?.(".mpop, .mmenu") && look();
    const key = (e: KeyboardEvent) => {
      if (hit(e, "close") || hit(e, "peek") || hit(e, "uses")) {
        put = true;
        setPop(undefined);
      } else if (e.type === "keyup") {
        up(e);
      }
    };
    const gone = () => {
      put = false;
      if (getSelection()?.isCollapsed) {
        setPop(undefined);
      }
    };
    const away = () => (setPop(undefined), setMenu(undefined));
    const down = (e: PointerEvent) =>
      !(e.target as Element).closest?.(".mmenu") && setMenu(undefined);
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
      setMenu({
        x: Math.min(e.clientX, innerWidth - 300 * z) / z,
        y: Math.min(e.clientY, innerHeight - (word ? 210 : 170) * z) / z,
        at,
        ...(quote && { quote }),
        ...(word && { word }),
      });
    };
    document.addEventListener("pointerup", up);
    document.addEventListener("keydown", key);
    document.addEventListener("keyup", key);
    document.addEventListener("selectionchange", gone);
    document.addEventListener("scroll", away, true);
    document.addEventListener("pointerdown", down);
    document.addEventListener("contextmenu", ctx);
    addEventListener("blur", away);
    return () => {
      document.removeEventListener("pointerup", up);
      document.removeEventListener("keydown", key);
      document.removeEventListener("keyup", key);
      document.removeEventListener("selectionchange", gone);
      document.removeEventListener("scroll", away, true);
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
  // Where it is, and the words a place quotes of itself, as a pre-review's call does
  const place = menu && anchorWords(menu.at);
  const said =
    menu?.at.quote && placeText(menu.at)
      ? ` ${anchorWords({ quote: menu.at.quote })}`
      : "";
  return (
    <>
      {pop && (
        // Pressing it mustn't drop the words picked
        <div
          class="mpop"
          style={{ left: `${pop.x}px`, top: `${pop.y}px` }}
          onMouseDown={(e) => e.preventDefault()}
        >
          <button
            type="button"
            onClick={done(() => writeNote(pop.at))}
            {...tip(
              `Add the words to the review session${placeText(pop.at) ? `, from ${anchorWords(pop.at)}` : ""}`,
              "note"
            )}
          >
            <Message size={14} /> Add to session
          </button>
        </div>
      )}
      {menu && (
        <div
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
          <button type="button" onClick={done(() => writeNote(menu.at))}>
            <Message size={14} /> Add to the review session
          </button>
          {menu.quote && (
            <button
              type="button"
              onClick={done(() => writeNote({ ...menu.at, quote: menu.quote }))}
            >
              <Message size={14} /> Add the selected words
            </button>
          )}
          {menu.at.file && (
            // The file in Files, at the line: from a change, after it; from a peek or the file itself, where it was
            <button
              type="button"
              onClick={done(() =>
                go({
                  view: "files",
                  file: menu.at.file,
                  line: menu.at.lines?.[0],
                  symbol: undefined,
                  entry: route.value.entry,
                  side: route.value.entry
                    ? (route.value.side ?? "head")
                    : undefined,
                })
              )}
            >
              <External size={14} /> Open the file
              {menu.at.lines ? ` at line ${menu.at.lines[0]}` : ""}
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
