/** A subsequence match of `q` in `s`, case-insensitive: a score (higher is better) and the matched places; null when it doesn't match. */
export function fuzzy(
  q: string,
  s: string
): { score: number; hits: number[] } | null {
  if (!q) {
    return { score: 0, hits: [] };
  }
  const a = q.toLowerCase();
  const b = s.toLowerCase();
  const whole = b.indexOf(a);
  if (whole !== -1) {
    return {
      score:
        1000 -
        whole * 2 -
        (b.length - a.length) * 0.1 +
        (whole === 0 || /[\s/._-]/.test(b[whole - 1]!) ? 200 : 0),
      hits: [...a].map((_, i) => whole + i),
    };
  }
  const hits: number[] = [];
  let score = 0;
  let j = 0;
  for (let i = 0; i < b.length && j < a.length; i++) {
    if (b[i] !== a[j]) {
      continue;
    }
    const start = i === 0 || /[\s/._-]/.test(b[i - 1]!);
    score += start ? 12 : hits.length && hits.at(-1) === i - 1 ? 8 : 1;
    hits.push(i);
    j++;
  }
  return j === a.length ? { score: score - b.length * 0.05, hits } : null;
}

/** "just now", "5m ago", "3h ago", "2d ago", then a date. */
export function ago(iso?: string) {
  if (!iso) {
    return "";
  }
  const t = Date.parse(iso);
  if (Number.isNaN(t)) {
    return "";
  }
  const s = Math.max(0, (Date.now() - t) / 1000);
  if (s < 60) {
    return "just now";
  }
  if (s < 3600) {
    return `${Math.floor(s / 60)}m ago`;
  }
  if (s < 86_400) {
    return `${Math.floor(s / 3600)}h ago`;
  }
  if (s < 86_400 * 14) {
    return `${Math.floor(s / 86_400)}d ago`;
  }
  return new Date(t).toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: s > 86_400 * 300 ? "numeric" : undefined,
  });
}

/** A list in runs: the items in a row that `same` joins, each run in order. */
export const runs = <T>(xs: readonly T[], same: (a: T, b: T) => boolean) =>
  xs.reduce<T[][]>((out, x) => {
    const last = out.at(-1);
    if (last && same(last.at(-1)!, x)) {
      last.push(x);
    } else {
      out.push([x]);
    }
    return out;
  }, []);

/** A set with one of its items turned: in it when it wasn't, out of it when it was. */
export const toggle = (set: ReadonlySet<string>, id: string) => {
  const s = new Set(set);
  if (!s.delete(id)) {
    s.add(id);
  }
  return s;
};

/** A path split for display: its folder (with the slash) and its name. */
export const splitPath = (p: string) => {
  const i = p.lastIndexOf("/");
  return {
    dir: i === -1 ? "" : p.slice(0, i + 1),
    name: i === -1 ? p : p.slice(i + 1),
  };
};

/** A value kept in this browser, read and written safely: private windows and blocked storage just forget. */
export const store = {
  get<T>(key: string, fallback: T): T {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : (JSON.parse(raw) as T);
    } catch {
      return fallback;
    }
  },
  set(key: string, value: unknown) {
    try {
      localStorage.setItem(key, JSON.stringify(value));
    } catch {}
  },
};

/** A colour for a name, stable across renders, from a small palette of hues. */
export function hue(name: string) {
  let h = 0;
  for (const c of name) {
    h = (h * 31 + c.charCodeAt(0)) >>> 0;
  }
  // One lightness for every hue, so its white initial reads at 4.5:1 or more on any of them
  return `oklch(53% 0.14 ${h % 360})`;
}

/**
 * How much the app is zoomed (the Size setting, CSS zoom on the page): pointer positions and bounding boxes are in screen pixels,
 * while a length the app sets is in its own, so a place taken from the pointer is divided by it.
 */
export const zoomOf = () =>
  Number(getComputedStyle(document.documentElement).zoom) || 1;

/** Copies text; resolves whether the clipboard took it. */
export async function copy(text: string) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export { plural } from "@treefy/core";

/** `run`, called at most once every `ms` however often it's asked for: at once, then the asks since together, as an agent writing fast tells a change a second. */
export function paced(run: () => void, ms: number) {
  let last = 0;
  let queued: ReturnType<typeof setTimeout> | undefined;
  const now = () => {
    last = Date.now();
    queued = undefined;
    run();
  };
  return () => {
    const wait = ms - (Date.now() - last);
    if (wait <= 0) {
      now();
    } else {
      queued ??= setTimeout(now, wait);
    }
  };
}

/** The code sizes the settings offer, whole pixels as the type scale's are. */
export const CODE_SIZES = [12, 13, 14, 15];
/** A code size kept from before, on the scale: a half pixel reads as the whole one above it, a size out of range as its nearer end. */
export const codeSize = (px: number) =>
  Math.min(Math.max(Math.round(px), CODE_SIZES[0]!), CODE_SIZES.at(-1)!);

/** How wide a card's minimap is at each size its setting offers, in pixels: the page's --mmw, which its styles and its drawing read. */
export const MINIMAP_WIDE = { s: 8, m: 14, l: 22, xl: 32 };

/** The app's size on a screen this wide, in CSS pixels, at 100% zoom: a laptop's at 100%, a 27-inch 2560-wide one at 120%. */
export const autoSize = (width: number) =>
  width < 1800 ? 1 : width < 2200 ? 1.1 : width < 3000 ? 1.2 : 1.4;

/**
 * A code row's height in CSS pixels, its lines `code` pixels and spaced by `space`: whole device pixels at the app's `zoom` and the
 * screen's density `dpr`, so a list of rows has no seams where a fraction of a pixel falls between two of them.
 */
export const rowOf = (code: number, space: number, zoom: number, dpr: number) =>
  Math.round(code * 1.6 * space * zoom * dpr) / (zoom * dpr);

/** The size the settings ask for: the one picked, else auto by the screen's width. */
export const sizeOf = (size: number | "auto", width: number) =>
  size === "auto" ? autoSize(width) : size;

/**
 * Where Review's line between the flow's tree and the code goes, `a` pixels from the tree's left and `b` from the code's right: past
 * both panes' least widths, the tree's share as a fraction of the code's; dragged all the way narrow, the tree folds to its strip;
 * between, it stays where it was.
 */
export function flowDrag(a: number, b: number): { fr?: number; fold?: true } {
  if (a < 140) {
    return { fold: true };
  }
  return a > 220 && b > 280 ? { fr: Math.min(3, Math.max(0.3, a / b)) } : {};
}

/** A side panel's width as its inner edge is dragged or moved by the keys: a whole pixel, between the panel's least and most. */
export const sideWidth = (w: number, min: number, max: number) =>
  Math.round(Math.min(max, Math.max(min, w)));

/**
 * How far a pane scrolls to bring what the keys picked (`el`, its top and bottom) into its open part (`pane`, under its held header):
 * `top` puts it a little under the header wherever it is (a card, read from its top); else only when it's out of view, a quarter of
 * the pane down (a tree's row, its parents still in sight). In view is whole, or its top with half the pane of it below, as a long
 * card's. A move within the pane's height eases; a farther one jumps, so what is drawn on the way can't throw it off.
 */
export function aim(
  el: { top: number; bottom: number },
  pane: { top: number; bottom: number },
  top: boolean
) {
  const h = pane.bottom - pane.top;
  const seen =
    el.top >= pane.top &&
    (el.bottom <= pane.bottom || el.top <= pane.bottom - h / 2);
  const by =
    !top && seen ? 0 : el.top - pane.top - (top ? 12 : Math.min(96, h / 4));
  return { by: Math.abs(by) < 1 ? 0 : by, seen, ease: Math.abs(by) <= h };
}

/** How far a menu `width` wide, its left edge at `left`, moves sideways to sit a `gutter` inside both edges of a screen `view` wide; the left gutter wins when it can't fit. */
export function inView(
  left: number,
  width: number,
  view: number,
  gutter: number
) {
  const shift = Math.min(0, view - gutter - (left + width));
  return Math.max(shift, gutter - left);
}

/**
 * Where what a mark opens goes in a window `view` high, and the room it has there: under the lines the mark speaks of (`end`, their
 * foot), else over the mark, else right under it, over those lines; with room for all `need` px of it nowhere, over or under the mark
 * by which has more. Everything in the same pixels, `gap` between it and the mark, `gutter` from the window's edge.
 */
export function popRoom(
  mark: { top: number; bottom: number },
  end: number,
  need: number,
  view: number,
  gap: number,
  gutter: number
): { at: "end" | "over" | "under"; room: number } {
  const under = view - gutter - mark.bottom - gap;
  const over = mark.top - gap - gutter;
  const room = view - gutter - end - gap;
  if (room >= need) {
    return { at: "end", room };
  }
  return over >= need || (under < need && over > under)
    ? { at: "over", room: over }
    : { at: end > mark.bottom ? "under" : "end", room: under };
}

/** A list as an ask of an agent names it: its first 20, then how many more and the command that lists them all, as a note has a longest length. */
export const few = (items: readonly string[], command: string) =>
  items.length > 20
    ? [
        ...items.slice(0, 20),
        `and ${items.length - 20} more: \`${command}\` lists them`,
      ]
    : [...items];
