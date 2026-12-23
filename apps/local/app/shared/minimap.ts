import type { Call } from "../types";
import { numbered } from "./lines";

/** A part of a card as the minimap reads it: where its lines sit in the card, its lines, where they start, your agent's marks on them. */
export interface MapPart {
  /** Its top in the card's body, and its height, in pixels. */
  top: number;
  height: number;
  /** Its first line's number after the change. */
  start: number;
  /** Its lines, each with its sign: +, − or a space. */
  lines: readonly string[];
  calls: readonly { lines: readonly [number, number]; call: Call }[];
  doubts: readonly { lines: readonly [number, number] }[];
}

/**
 * What the minimap draws: a run of added or removed lines, your agent's mark by its call (a doubt's dq), or a line that holds a match
 * of the selection (sel), at a strip's y and height.
 */
export interface Mark {
  kind: "add" | "del" | "x" | "q" | "ok" | "dq" | "sel";
  y: number;
  h: number;
}

const CALL_KIND = { "✗": "x", "?": "q", "✓": "ok" } as const;

/** A mark's least height, in pixels: one line in thousands still shows. */
const LEAST = 3;

/**
 * The minimap's marks for a card body `height` px high drawn into a strip `strip` px high: each part's runs of added and removed lines,
 * and your agent's calls and doubts at the lines they're on after the change; a line as tall as its part shares out, so wrapped or
 * old-beside-new lines land near enough.
 */
export function mapMarks(
  parts: readonly MapPart[],
  height: number,
  strip: number
): Mark[] {
  const k = height > 0 ? strip / height : 0;
  const out: Mark[] = [];
  for (const p of parts) {
    const n = p.lines.length;
    if (!n) {
      continue;
    }
    const row = p.height / n;
    const at = (i: number, rows: number) => {
      const h = Math.max(LEAST, Math.round(rows * row * k));
      return { y: Math.min(Math.round((p.top + i * row) * k), strip - h), h };
    };
    for (let i = 0; i < n;) {
      const sign = p.lines[i]![0];
      let j = i;
      while (j < n && p.lines[j]![0] === sign) {
        j++;
      }
      if (sign === "+" || sign === "-") {
        out.push({ kind: sign === "+" ? "add" : "del", ...at(i, j - i) });
      }
      i = j;
    }
    // A mark on lines after the change: the rows those numbers are on
    const rows = numbered(p.lines, 0, p.start);
    const span = ([a, b]: readonly [number, number]) => {
      const ix = rows.flatMap((r, i) =>
        r.new !== undefined && r.new >= a && r.new <= b ? [i] : []
      );
      return ix.length ? at(ix[0]!, ix.at(-1)! - ix[0]! + 1) : undefined;
    };
    for (const c of p.calls) {
      const s = span(c.lines);
      if (s) {
        out.push({ kind: CALL_KIND[c.call], ...s });
      }
    }
    for (const d of p.doubts) {
      const s = span(d.lines);
      if (s) {
        out.push({ kind: "dq", ...s });
      }
    }
  }
  return out;
}

/**
 * The lines of a card body `height` px high that hold a match of `re`, a selection's, as marks on a strip `strip` px high: each run
 * of lines the card draws, its changes' or those opened around them, where it sits in the card and its lines' text, a line as tall
 * as its run shares out.
 */
export function matchMarks(
  runs: readonly { top: number; height: number; lines: readonly string[] }[],
  re: RegExp,
  height: number,
  strip: number
): Mark[] {
  const k = height > 0 ? strip / height : 0;
  const one = new RegExp(re.source, re.flags.replace("g", ""));
  return runs.flatMap((r) => {
    const row = r.height / Math.max(1, r.lines.length);
    return r.lines.flatMap((l, i) =>
      one.test(l)
        ? [
            {
              kind: "sel" as const,
              y: Math.round((r.top + i * row) * k),
              h: Math.max(LEAST, Math.round(row * k)),
            },
          ]
        : []
    );
  });
}

/**
 * Where each kind of mark sits across a strip `wide` px wide, its left and its width: the changes down its left, a selection's matches
 * beside them, your agent's marks down its right, a pixel between them where there's room.
 */
export function lanes(wide: number) {
  const edit = Math.round(wide * 0.36);
  const agent = Math.max(3, Math.round(wide * 0.3));
  const gap = wide < 12 ? 0 : 1;
  return {
    edit: [0, edit],
    sel: [edit + gap, wide - edit - agent - 2 * gap],
    agent: [wide - agent, agent],
  } satisfies Record<string, [left: number, wide: number]>;
}

/** The room a strip leaves at its pane's foot: the review session's button over the window's foot (session.css, 54 px, 18 px above it) and a gap. */
const FOOT = 88;

/**
 * How long a strip shows, its top `top` px down a pane whose part in sight is `foot` px high, on a card body `height` px high: down
 * to FOOT over the pane's foot, wherever its top sits (held under the card's header, lower with the card's top in sight, or as zen's
 * slide moves the page), so its foot stays put; 80 px at least, and never longer than its card, less 4 px. Not rounded: a pane on a
 * part of a pixel would put the foot that part off.
 */
export const reach = (top: number, foot: number, height: number) =>
  Math.min(height - 4, Math.max(80, foot - FOOT - top));

/** Whether a card is long enough for a minimap: more than about two screens of its pane. */
export const longEnough = (height: number, pane: number) => height > 2 * pane;

/** The view's place on the strip: the part of a card body (its top and height) a pane (its top and height) shows, in the strip's scale. */
export function viewBox(
  bodyTop: number,
  bodyHeight: number,
  paneTop: number,
  paneHeight: number,
  strip: number
) {
  const k = bodyHeight > 0 ? strip / bodyHeight : 0;
  const from = Math.max(0, paneTop - bodyTop);
  const to = Math.min(bodyHeight, paneTop + paneHeight - bodyTop);
  return {
    y: Math.round(from * k),
    h: Math.max(0, Math.round((to - from) * k)),
  };
}

/**
 * How far a strip `strip` px high, held at `top` in the window, goes up so its foot stays on its card, whose body ends at `bottom`:
 * as the card's end comes into view, it goes up with it, as a part held in place does, never past it.
 */
export const lift = (top: number, strip: number, bottom: number) =>
  Math.max(0, Math.round(top + strip - bottom));

/** Where in a card body a press at the strip's `y` goes, within the body. */
export const seek = (y: number, strip: number, bodyHeight: number) =>
  Math.round(Math.max(0, Math.min(bodyHeight, (y / strip) * bodyHeight)));
