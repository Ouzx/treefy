import { cloneElement } from "preact";
import type { ComponentChildren, RefObject, VNode } from "preact";
import { useLayoutEffect, useMemo, useRef, useState } from "preact/hooks";

import { rowHeight } from "../store";
import { scrollerOf } from "./scroll";
import { rowsIn, stretchFor, topsOf } from "./stretch";

type At = "top" | "third" | "center" | "near";
/** A list's way to bring a row into view: at the view's top, a third down, in its middle, or, near, no further than shows it whole. */
export interface VApi {
  show: (i: number, at?: At) => void;
}

/** Each list drawn, by its element: what finds a row by the page (modules/find/FindBar.tsx) brings it into view as the list's owner would. */
export const vlists = new WeakMap<Element, VApi>();

/** A list of this many rows or fewer draws them all while it is near the view. */
const FEW = 150;

/** A code row's height when lines don't wrap, as the page sets it (--row): the height of each row not drawn yet. */
export const rowPx = () => rowHeight.value;

/**
 * The lists in each pane that scrolls, each asked on the pane's scroll and when the size of what the pane holds changes (a card
 * above folds), every one read before any draws: Preact draws them together after, before the paint.
 */
const panes = new Map<Element, { lists: Set<() => void>; off: () => void }>();
function watch(pane: Element, own: boolean, check: () => void) {
  let p = panes.get(pane);
  if (!p) {
    const lists = new Set<() => void>();
    const all = () => {
      for (const l of lists) {
        l();
      }
    };
    pane.addEventListener("scroll", all, { passive: true });
    const sized = new ResizeObserver(all);
    sized.observe(pane);
    // What the pane holds, as it comes; a list that is its own pane holds only its rows, which it measures itself
    const kids = new MutationObserver((ms) => {
      for (const m of ms) {
        for (const n of m.addedNodes) {
          if (n instanceof Element) {
            sized.observe(n);
          }
        }
      }
    });
    if (!own) {
      for (const c of pane.children) {
        sized.observe(c);
      }
      kids.observe(pane, { childList: true });
    }
    p = {
      lists,
      off: () => {
        pane.removeEventListener("scroll", all);
        sized.disconnect();
        kids.disconnect();
      },
    };
    panes.set(pane, p);
  }
  const at = p;
  at.lists.add(check);
  return () => {
    at.lists.delete(check);
    if (!at.lists.size) {
      at.off();
      panes.delete(pane);
    }
  };
}

let pen: CanvasRenderingContext2D | null | undefined;
/** The width of a character of the monospaced font an element is set in. */
const chOf = (el: Element) => {
  pen ??= document.createElement("canvas").getContext("2d");
  if (!pen) {
    return 8;
  }
  pen.font = getComputedStyle(el).font;
  return pen.measureText("0000000000").width / 10 || 8;
};

/** The page's zoom, as a pane's rect measures it against the pane's own lengths, which scrolling and heights are in. */
const zoomIn = (pane: HTMLElement, r: DOMRect) =>
  r.height / pane.offsetHeight || 1;

/** How far down the view a row `to` px below its top is brought to: its top, a third down, its middle, or the end it comes from. */
const offOf = (at: At, pane: HTMLElement, h: number, to: number) =>
  at === "top" || (at === "near" && to < 0)
    ? 0
    : at === "third"
      ? pane.clientHeight / 3
      : (pane.clientHeight - h) / (at === "near" ? 1 : 2);

/** A row as drawn, its place in the list said (data-vi); its element kept while it stays, so Preact passes over it. */
const Row = ({ i, row }: { i: number; row: (i: number) => VNode }) =>
  cloneElement(row(i), { "data-vi": i });

/** Empty room for rows not drawn, as tall as they are. */
const gap = (key: string, h: number) => (
  <div key={key} class="vgap" style={{ height: `${h}px` }} aria-hidden="true" />
);

/**
 * Many rows of code, drawn only near the view of the pane that scrolls them, so a file of thousands opens, scrolls and folds at
 * once; the rest stand as empty room of their height. A row is measured once drawn; one not drawn yet is a line high, or, where
 * lines wrap, as many lines as its text (`lens`, in characters) fills. Rows are drawn on the scroll itself, past the view either way
 * by more than a fast frame scrolls (shared/stretch.ts#stretchFor), never a frame late; a list the view left far behind draws none, so a
 * long page read to its end holds no more rows than its top. A short list draws whole while near the view. A row a peek hangs in
 * stays drawn. The list scrolls in the pane around it, else, `own`, it is its own pane.
 */
export function VList({
  count,
  row,
  cls,
  own,
  wrap,
  lens,
  api,
  head,
  style,
  onTop,
  keyOf,
}: {
  count: number;
  /** Row i, one element. */
  row: (i: number) => VNode;
  /** Row i's key, when a row's place can change as lines come before it; its place, else. */
  keyOf?: (i: number) => number;
  cls: string;
  own?: boolean;
  wrap?: boolean;
  lens?: ArrayLike<number>;
  api?: RefObject<VApi | undefined>;
  /** What sits in the list out of its rows' flow (a grip). */
  head?: ComponentChildren;
  style?: Record<string, string>;
  /** Told the row at the view's top as it changes, from the scroll, with no element read. */
  onTop?: (i: number) => void;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [drawn, setDrawn] = useState<[number, number]>();
  const [version, measured] = useState(0);
  // What the list knows between renders, changed in place: what drew it, what it measured, where it was asked to go
  const [st] = useState(() => ({
    base: rowPx(),
    cols: 0,
    width: 0,
    drawn: undefined as [number, number] | undefined,
    top: -1,
    want: undefined as { i: number; at: At } | undefined,
    pane: undefined as HTMLElement | undefined,
    tops: new Float64Array(1),
    check: () => {},
  }));
  // Each row's height once drawn; the rows a peek hangs in, kept drawn; and each row drawn, as last drawn, so Preact passes over it
  // and a scroll draws only the rows it brings
  const heights = useMemo(() => new Float64Array(count), [count]);
  const keep = useMemo(() => new Set<number>(), [count]);
  const made = useMemo(() => new Map<number, VNode>(), [count, row]);
  const tops = useMemo(
    () =>
      topsOf(
        count,
        (i) =>
          heights[i] ||
          (wrap && lens && st.cols
            ? st.base * Math.max(1, Math.ceil(lens[i]! / st.cols))
            : st.base)
      ),
    [heights, version, wrap, lens]
  );
  st.tops = tops;
  const total = tops[count]!;
  const whole = count <= FEW && !!drawn && drawn[1] > drawn[0];

  // The stretch the pane's view needs; a new one draws in the same frame, before the paint. A pane not shown (display:none, as a
  // narrow window's other panes) is 0 high, and its lists draw nothing: its size, as it shows, asks again
  st.check = () => {
    const el = box.current;
    const pane = st.pane;
    const high = pane?.clientHeight;
    if (!el || !pane || !high) {
      return;
    }
    let top = pane.scrollTop;
    if (!own) {
      const p = pane.getBoundingClientRect();
      const z = zoomIn(pane, p);
      top = (p.top + pane.clientTop * z - el.getBoundingClientRect().top) / z;
    }
    // A row a peek was opened in since it drew stays drawn, wherever the view goes (modules/peek/Peek.tsx#openPeek)
    for (const host of el.querySelectorAll(":scope > [data-vi] > .pk-host")) {
      keep.add(Number((host.parentElement as HTMLElement).dataset.vi));
    }
    if (onTop) {
      const [i] = rowsIn(st.tops, top, top + 1);
      if (i !== st.top) {
        st.top = i;
        onTop(Math.min(i, st.tops.length - 2));
      }
    }
    const next = stretchFor(
      [top, top + high],
      st.drawn,
      st.tops[st.tops.length - 1]!
    );
    if (next) {
      st.drawn = next;
      setDrawn(next);
    }
  };
  useLayoutEffect(() => {
    const el = box.current!;
    const pane = own ? el : scrollerOf(el);
    st.pane = pane;
    // With no pane that scrolls it, all of it
    if (!pane) {
      st.drawn = [0, Number.MAX_VALUE];
      return void setDrawn(st.drawn);
    }
    const off = watch(pane, !!own, () => st.check());
    st.check();
    return off;
  }, []);

  // Each row drawn, measured: a height that changed redraws the room around them; a row a peek hangs in is kept drawn
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) {
      return;
    }
    let moved = false;
    let least = Infinity;
    for (const r of el.children as HTMLCollectionOf<HTMLElement>) {
      const vi = r.dataset.vi;
      if (vi === undefined) {
        continue;
      }
      const i = Number(vi);
      const h = r.offsetHeight;
      // A row not shown measures 0, never its height
      if (!h) {
        continue;
      }
      least = Math.min(least, h);
      // Only a height other than the one the room was drawn with redraws it
      if (h !== tops[i + 1]! - tops[i]!) {
        moved = true;
      }
      heights[i] = h;
      // A peek hangs as a row's last child (modules/peek/Peek.tsx#openPeek)
      if (r.lastElementChild?.classList.contains("pk-host")) {
        keep.add(i);
      } else {
        keep.delete(i);
      }
    }
    if (least < Infinity && least !== st.base) {
      st.base = least;
      moved = true;
    }
    const src = wrap && el.clientWidth !== st.width && el.querySelector(".src");
    if (src) {
      st.width = el.clientWidth;
      st.cols = Math.max(8, Math.floor(src.clientWidth / chOf(src)));
      moved = true;
    }
    if (moved) {
      measured((n) => n + 1);
    }
    const w = st.want;
    const r = w && el.querySelector<HTMLElement>(`:scope > [data-vi="${w.i}"]`);
    if (w && r) {
      st.want = undefined;
      align(r, w.at);
    }
  });

  /** Scrolls the pane so a drawn row stands where asked. */
  const align = (r: HTMLElement, at: At) => {
    const pane = st.pane;
    if (at === "near") {
      r.scrollIntoView({ block: "nearest" });
    } else if (pane) {
      const p = pane.getBoundingClientRect();
      const to = (r.getBoundingClientRect().top - p.top) / zoomIn(pane, p);
      pane.scrollTop += to - offOf(at, pane, r.offsetHeight, to);
    }
  };
  useLayoutEffect(() => {
    const it: VApi = {
      show(i, at = "top") {
        const el = box.current;
        const pane = st.pane;
        if (!el || !pane || i < 0 || i >= st.tops.length - 1) {
          return;
        }
        const r = el.querySelector<HTMLElement>(`:scope > [data-vi="${i}"]`);
        if (r) {
          return align(r, at);
        }
        // Not drawn yet: as near as its height so far says, then, once drawn, exactly
        st.want = { i, at };
        const p = pane.getBoundingClientRect();
        const listTop = own
          ? -pane.scrollTop
          : (el.getBoundingClientRect().top - p.top) / zoomIn(pane, p);
        const to = listTop + st.tops[i]!;
        pane.scrollTop += to - offOf(at, pane, st.base, to);
        st.check();
      },
    };
    if (api) {
      api.current = it;
    }
    vlists.set(box.current!, it);
  });

  // The rows to draw: the stretch's, all of a short list's, and those kept; empty room of their height between them
  const out: ComponentChildren[] = [];
  if (drawn) {
    const [a, b] = whole ? [0, count] : rowsIn(tops, drawn[0], drawn[1]);
    const rows = [...keep].filter((i) => i < count && (i < a || i >= b));
    for (let i = a; i < b; i++) {
      rows.push(i);
    }
    rows.sort((x, y) => x - y);
    let at = 0;
    for (const i of rows) {
      if (tops[i]! > at) {
        out.push(gap(`g${i}`, tops[i]! - at));
      }
      let v = made.get(i);
      if (!v) {
        v = <Row key={keyOf ? keyOf(i) : i} i={i} row={row} />;
        made.set(i, v);
      }
      out.push(v);
      at = tops[i + 1]!;
    }
    if (total > at) {
      out.push(gap("end", total - at));
    }
    // Rows drawn no more are forgotten
    if (made.size > rows.length * 2) {
      const on = new Set(rows);
      for (const i of made.keys()) {
        if (!on.has(i)) {
          made.delete(i);
        }
      }
    }
  } else if (total) {
    out.push(gap("end", total));
  }
  return (
    <div ref={box} class={`vlist ${cls}`} style={style}>
      {head}
      {out}
    </div>
  );
}
