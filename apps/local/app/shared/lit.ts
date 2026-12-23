/**
 * Every match of a pattern lit in the code the page shows, as VS Code lights a find's or a selection's matches: the code rows drawn
 * on screen (Review's, the Wizard's and Diff's cards, Files' file), each pattern its own CSS highlight, drawn again as rows draw
 * or scroll into view. Rows are drawn only near the view (shared/VList.tsx), so only those are read: a long file costs what it shows.
 */
import { signal } from "@preact/signals";
import { escapeRegExp } from "@treefy/core";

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

/** The patterns lit now, by their highlight's name, each with where it's lit. */
const lights = new Map<string, { re: RegExp; of: string }>();
let frame = 0;
let watching: MutationObserver | undefined;

/** The code rows, or what else `of` picks, on screen: drawn and within the window. */
const onScreen = (of: string) =>
  [...document.querySelectorAll(of)].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.bottom > 0 && r.top < innerHeight && r.height > 0;
  });

function draw() {
  frame = 0;
  if (!CSS.highlights) {
    return;
  }
  for (const [name, { re, of }] of lights) {
    CSS.highlights.set(name, new Highlight(...rangesOf(onScreen(of), re)));
  }
}
const soon = () => {
  frame ||= requestAnimationFrame(draw);
};

/**
 * Lights every match of `re` in the code on screen, or in what else `of` picks, under the highlight `name`, kept as rows draw and
 * scroll; none takes it away. The page's styles say how each looks (::highlight(name)).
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
  } else {
    lights.delete(name);
    CSS.highlights?.delete(name);
  }
  if (lights.size && !watching) {
    watching = new MutationObserver(soon);
    watching.observe(document.body, { childList: true, subtree: true });
    addEventListener("scroll", soon, { capture: true, passive: true });
  } else if (!lights.size && watching) {
    watching.disconnect();
    watching = undefined;
    removeEventListener("scroll", soon, { capture: true });
  }
  soon();
}

/**
 * A selection in code lights every other place its text appears in the code on screen, in any case, after a short pause, and a
 * long card's minimap marks them all: two characters or more, never whitespace alone; it goes when the selection does. Started
 * once, as the app starts.
 */
export function lightSelections() {
  let wait = 0;
  document.addEventListener("selectionchange", () => {
    clearTimeout(wait);
    wait = window.setTimeout(() => {
      const s = getSelection();
      const node = s?.anchorNode;
      const el = node instanceof Element ? node : node?.parentElement;
      const text =
        s && !s.isCollapsed && el?.closest(CODE)
          ? selected(s.toString())
          : undefined;
      selection.value = text ? literal(text) : undefined;
      light("sel-all", selection.value);
    }, 250);
  });
}
