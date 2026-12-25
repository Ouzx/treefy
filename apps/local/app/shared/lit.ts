/**
 * Every match of a pattern lit in the code the page shows, as VS Code lights a find's, a selection's or a word's matches: the code rows
 * drawn (Review's, the Wizard's and Diff's cards, Files' file), each pattern its own CSS highlight, drawn again as rows draw. Rows are
 * drawn only near the view (shared/VList.tsx), so only those are read: a long file costs what it shows.
 */
import { signal } from "@preact/signals";
import { chipOf, codeOf, escapeRegExp } from "@treefy/core";

/** The code drawn on the page: a change's lines, a gap's, Files' lines. */
const CODE = ".cl .src, .fl .src";

/** A text as itself: its characters as written, a dot or a bracket itself, in any case. */
export const literal = (text: string) => new RegExp(escapeRegExp(text), "gi");

/** The selection's pattern while one in code lights its other places: what a long card's minimap marks too (shared/Minimap.tsx). */
export const selection = signal<RegExp | undefined>(undefined);

/** What a selection lights the other places of: two characters or more, on one line, never whitespace alone. */
export const selected = (text: string) =>
  text.length >= 2 && !text.includes("\n") && text.trim() ? text : undefined;

/** Every match of `re` in some elements' text, as ranges, across the spans a line's colors split it into. */
export function rangesOf(els: Iterable<Element>, re: RegExp): Range[] {
  const ranges: Range[] = [];
  for (const el of els) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const texts: Text[] = [];
    const starts: number[] = [];
    let all = "";
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      starts.push(all.length);
      texts.push(t as Text);
      all += (t as Text).data;
    }
    const point = (i: number, end: boolean) => {
      let k = texts.length - 1;
      while (k > 0 && (end ? starts[k]! >= i : starts[k]! > i)) {
        k--;
      }
      return [texts[k]!, i - starts[k]!] as const;
    };
    for (const m of all.matchAll(re)) {
      if (!m[0]) {
        continue;
      }
      const r = new Range();
      r.setStart(...point(m.index, false));
      r.setEnd(...point(m.index + m[0].length, true));
      ranges.push(r);
    }
  }
  return ranges;
}

const WORD = /[\p{L}\p{N}_$]/u;

/** The name of code around a place in a line's text, read across the spans that color it: the word, its range, and its row. */
export function wordIn(
  node: Node,
  offset: number
): { word: string; range: Range; row: HTMLElement } | undefined {
  const code = node.parentElement?.closest<HTMLElement>(".src");
  const row = code?.closest<HTMLElement>(".fl, .cl, .pk-l");
  if (node.nodeType !== Node.TEXT_NODE || !code || !row) {
    return undefined;
  }
  const texts: Text[] = [];
  const walk = document.createTreeWalker(code, NodeFilter.SHOW_TEXT);
  let at = -1;
  for (let n = walk.nextNode(); n; n = walk.nextNode()) {
    if (n === node) {
      at = texts.reduce((sum, t) => sum + t.length, 0) + offset;
    }
    texts.push(n as Text);
  }
  const line = code.textContent ?? "";
  let [a, b] = [at, at];
  while (a > 0 && WORD.test(line[a - 1]!)) {
    a--;
  }
  while (b < line.length && WORD.test(line[b]!)) {
    b++;
  }
  const word = line.slice(a, b);
  if (at < 0 || !/^[\p{L}_$]/u.test(word)) {
    return undefined;
  }
  const point = (i: number): [Text, number] => {
    let p = 0;
    for (const t of texts) {
      if (i < p + t.length || t === texts.at(-1)) {
        return [t, Math.min(i - p, t.length)];
      }
      p += t.length;
    }
    return [texts[0]!, 0];
  };
  const range = document.createRange();
  range.setStart(...point(a));
  range.setEnd(...point(b));
  return { word, range, row };
}

/** The name of code under a point of the page, if it is over a line of code. */
export function wordAt(x: number, y: number) {
  if ("caretPositionFromPoint" in document) {
    const p = document.caretPositionFromPoint(x, y);
    return p ? wordIn(p.offsetNode, p.offset) : undefined;
  }
  const r = (
    document as Document & {
      caretRangeFromPoint?: (x: number, y: number) => Range | null;
    }
  ).caretRangeFromPoint?.(x, y);
  return r ? wordIn(r.startContainer, r.startOffset) : undefined;
}

/** A name of code as a whole word, wherever it stands. */
export const asWord = (word: string) =>
  new RegExp(
    `(?<![\\p{L}\\p{N}_$])${escapeRegExp(word)}(?![\\p{L}\\p{N}_$])`,
    "gu"
  );

/** The patterns lit now, by their highlight's name, each with where it's lit. */
const lights = new Map<string, { re: RegExp; of: string }>();
let watching: MutationObserver | undefined;

/** Lights a pattern in every place of its own drawn: a code row, or what else its `of` picks. */
function draw(name: string) {
  const { re, of } = lights.get(name)!;
  CSS.highlights?.set(
    name,
    new Highlight(...rangesOf(document.querySelectorAll(of), re))
  );
}

/** Whether what a page's change touched holds such a place: a row drawn, or its words colored. */
const touches = (m: MutationRecord, of: string) =>
  !!(m.target as Element).closest?.(of) ||
  [...m.addedNodes].some(
    (n) => n instanceof Element && (n.matches(of) || n.querySelector(of))
  );

/**
 * Lights every match of `re` in the code drawn, or in what else `of` picks, under the highlight `name`, at once; none takes it away. Kept as rows draw, before the
 * frame that shows them, and past the view as rows are, so a scroll brings lines lit, never a flash. The page's styles say how each
 * looks (::highlight(name)).
 */
export function light(name: string, re: RegExp | undefined, of = CODE) {
  if (typeof document === "undefined") {
    return;
  }
  if (re) {
    lights.set(name, {
      of,
      re: re.global ? re : new RegExp(re.source, `${re.flags}g`),
    });
    draw(name);
  } else {
    lights.delete(name);
    CSS.highlights?.delete(name);
  }
  if (lights.size && !watching) {
    watching = new MutationObserver((ms) => {
      for (const [n, { of }] of lights) {
        if (ms.some((m) => touches(m, of))) {
          draw(n);
        }
      }
    });
    watching.observe(document.body, { childList: true, subtree: true });
  } else if (!lights.size && watching) {
    watching.disconnect();
    watching = undefined;
  }
}

/**
 * What you pick in code lights its other places in the code drawn, in the frame you pick it, as VS Code does: a selection its text, in
 * any case, while you still drag it (two characters or more, never whitespace alone), and a press on a word, with nothing selected,
 * that word, whole and as written. It goes with the selection, or with a press elsewhere; scrolled so far that the line picked is
 * drawn no more, it stays. A long card's minimap marks them a moment after, as it draws the whole card again. Started once, as the
 * app starts.
 */
export function lightSelections() {
  let lit = "";
  let from: Node | null | undefined;
  let wait = 0;
  const pick = (re?: RegExp) => {
    const now = re ? `${re.flags} ${re.source}` : "";
    if (now === lit) {
      return;
    }
    lit = now;
    light("sel-all", re);
    clearTimeout(wait);
    wait = window.setTimeout(() => (selection.value = re), 120);
  };
  const look = () => {
    const s = getSelection();
    if (s && !s.isCollapsed) {
      from = s.anchorNode;
      const el = from instanceof Element ? from : from?.parentElement;
      const text = el?.closest(CODE) ? selected(s.toString()) : undefined;
      pick(text ? literal(text) : undefined);
    } else if (from?.isConnected) {
      // Let go by you, not lost with a line drawn no more
      from = undefined;
      pick();
    }
  };
  document.addEventListener("selectionchange", look);
  // The page hears of a selection a frame after it moved: while it's dragged, it's read in the frame itself
  addEventListener(
    "pointermove",
    (e) => e.buttons === 1 && requestAnimationFrame(look),
    { passive: true }
  );
  addEventListener(
    "click",
    (e) => {
      if (e.button || e.ctrlKey || e.metaKey || !getSelection()?.isCollapsed) {
        return;
      }
      const w = wordAt(e.clientX, e.clientY);
      // On the word itself: past a line's end, the nearest place in the text is its last word's
      const on =
        w?.row.matches(".cl, .fl") &&
        [...w.range.getClientRects()].some(
          (r) =>
            r.left <= e.clientX &&
            e.clientX <= r.right &&
            r.top <= e.clientY &&
            e.clientY <= r.bottom
        );
      from = undefined;
      pick(w && on ? asWord(w.word) : undefined);
    },
    true
  );
}

/**
 * The chip under the pointer lit wherever it stands in what's drawn, the same kind and value, and its word in the code beside it, so one
 * follows a state through an algorithm (ADR-165). It goes with the pointer, and nothing lights by itself. One listener for all, however many are drawn. Started once, as the app starts.
 */
export function lightChips() {
  let on: Element | null = null;
  const look = (at: EventTarget | null) => {
    const chip = (at as Element | null)?.closest?.<HTMLElement>(".s-chip");
    if ((chip ?? null) === on) {
      return;
    }
    on = chip ?? null;
    const { is = "", v = "" } = chip?.dataset ?? {};
    // A file has no word in the code: its other chips alone
    const { word, value } = (is === "code" ? codeOf : chipOf)(
      (is === "code" ? v : chip?.textContent) ?? ""
    );
    light(
      "chip",
      chip ? asWord(word || value) : undefined,
      `${word ? `${CODE}, ` : ""}.s-chip[data-is="${is}"][data-v="${CSS.escape(v)}"]`
    );
  };
  document.addEventListener("pointerover", (e) => look(e.target), {
    passive: true,
  });
  document.documentElement.addEventListener("pointerleave", () => look(null));
  // One that opens code is pressed as a button is, which it can't be (shared/bits.tsx#CodeChip)
  document.addEventListener("keydown", (e) => {
    const chip = e.target as HTMLElement;
    if (/^(?:Enter| )$/.test(e.key) && chip.matches?.(".s-chip[role=button]")) {
      e.preventDefault();
      chip.click();
    }
  });
}
