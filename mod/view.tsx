import type {
  Elements,
  RenderChildren,
  RenderElement,
  TextProps,
} from "claude-code";

import {
  changed,
  chipOf,
  count,
  hueOf,
  markers,
  parse,
  titleOf,
} from "../packages/core/src";
import type { Diff, Node, Span } from "../packages/core/src";
import type { View } from "./state";

/** A tree draws whole at first: no line closed, none highlighted, no filter. */
export const START: View = { flip: [] };

/** One tree block: its fence as written, opener and closer included, and the key its elements carry. */
type Block = { src: string; k: string };
/** The elements a view draws with: the hook's table, the desktop's or the phone's. */
type Els = Pick<Elements["mobile"], "Box" | "Text" | "Button" | "Svg" | "Code">;
/** Changes the view's state: applied to the latest state, wherever it is kept. */
type Act = (fn: (s: View) => View) => void;

/** A node with its id (its path of child indexes), depth, and the hue of the nearest step or option at or above it. */
type Item = {
  id: string;
  node: Node;
  depth: number;
  hue?: string;
  kids: Item[];
};
/** One drawn line: a node, a note of it (`note`, its index), or a gap before it, after its rails as Tidy draws them. */
type Line = { rails: string; it: Item; note?: number; gap?: true };

type Look = Pick<
  TextProps,
  | "color"
  | "dimColor"
  | "italic"
  | "mono"
  | "size"
  | "strikethrough"
  | "tabular"
  | "weight"
>;
/** A stretch of a line in one look, and the kind of span it came from. */
type Run = { text: string; look: Look; kind?: Span["kind"] };
type Ref = Extract<Span, { kind: "coderef" }>;

/** A node row's first line in CSS pixels, its dot in the middle: room around a line of text. */
export const H = 32;
/** A note row's first line, and a gap's height. */
const HN = 22;
const HG = 10;
/** How far a row's lines run down: past the tallest row a wrapped line makes, cut at the row's foot. */
const T = 480;
/** One level's indent, and where its line runs within it. */
const TW = 18;
const TL = 9;
/** The room between a dot and the name after it, in its rails' picture: a note lines up with the name. */
const NAME = 6;
/**
 * The room one reply's drawing has, its trees taking it in order: Claude's apps refuse a drawing of more than 20,000 elements
 * and strings, and cut its texts (labels and alts too) past 100,000 characters; some of each stays for the rest of the reply.
 */
export const ROOM = { nodes: 19_000, chars: 95_000 };
export type Room = typeof ROOM;
/**
 * What a drawing takes of the room, as a surface counts it: its elements and strings, and the characters of its texts, labels,
 * alts, a Code's source and a Box's key, which is carried whole or not at all.
 */
const cost = (el: unknown): Room => {
  if (typeof el === "string") {
    return { nodes: 1, chars: el.length };
  }
  if (Array.isArray(el)) {
    return el.map(cost).reduce(sum, { nodes: 0, chars: 0 });
  }
  if (!el || typeof el !== "object") {
    return { nodes: 0, chars: 0 };
  }
  const {
    type,
    props = {},
    children = [],
  } = el as {
    type?: string;
    props?: Record<string, unknown>;
    children?: unknown[];
  };
  const own = [
    props.label,
    props.alt,
    type === "Code" && props.source,
    type === "Box" && props.key,
  ].reduce((n: number, v) => n + (typeof v === "string" ? v.length : 0), 0);
  return sum({ nodes: 1, chars: own }, cost(children));
};
const sum = (a: Room, b: Room) => ({
  nodes: a.nodes + b.nodes,
  chars: a.chars + b.chars,
});
/** Takes a drawing's cost from the room. */
const spend = (room: Room, el: unknown) => {
  const c = cost(el);
  room.nodes -= c.nodes;
  room.chars -= c.chars;
};

/** Claude's clay, on the row highlighted; the diff's green and red and a change's amber, toned to read on light and dark. */
export const ACCENT = "#d97757";
const GREEN = "#3fa55b";
const RED = "#e5484d";
const AMBER = "#d99a1e";
/** Tints over the page in either theme: the row highlighted, a row under the pointer, a picked filter. */
export const SEL = "#d977571f";
const HOVER = "#8080800f";
const CHIP = "#80808017";
/** In a diff tree, an added row and a removed one, in the theme's own diff colors. */
export const CHANGE: Record<Diff, string> = {
  "+": "diffAddedDimmed",
  "-": "diffRemovedDimmed",
};
/** A marker's hue, by its number: none of the diff's green, red or amber, nor the highlight's clay first. */
export const HUES = [
  "#4f86e0",
  "#9b6bd6",
  "#22998c",
  "#d0608f",
  "#c9774f",
  "#7b8798",
];
/**
 * A pull request, branch or repo by its notation (pr#42, branch#wt/upload, repo#owner/name; a pull request with its source branch,
 * pr#42@wt/upload): its icon and name, in one hue.
 */
export const REF_HUE = "#4f86e0";
const GH = /^(pr|branch|repo)#(.+)$/;
const isGh = (r: Run) => r.kind === "ref" && GH.test(r.text);
/** Drawn with a picture before it: a reference, or a chip. */
const pictured = (r: Run) => r.kind === "chip" || isGh(r);
/** An HTTP method's hue, one a method, none that says added, removed or changed: what only reads gray, what takes away in the ink itself. */
const METHOD: Record<string, string> = {
  POST: "#4f86e0",
  PUT: "#22998c",
  PATCH: "#9b6bd6",
};
/** The press under a row's words: figure spaces, more than the widest row holds, clipped by the row. */
const SPAN = "\u2007".repeat(160);

/** How marks look in a row: quiet, so the name leads. */
const QUIET: Partial<Record<Span["kind"], Look>> = {
  code: { mono: true, size: "footnote", italic: false },
  xref: { italic: true },
};

const item = (node: Node, id: string, depth: number, up?: string): Item => {
  const hue = hueOf(node.spans[0]) ?? up;
  return {
    id,
    node,
    depth,
    hue,
    kids: node.children.map((c, i) => item(c, `${id}.${i}`, depth + 1, hue)),
  };
};
const flat = (it: Item): Item[] => [it, ...it.kids.flatMap(flat)];

/** The ids of the lines above one, root first. */
const above = (id: string) => {
  const parts = id.split(".");
  return parts.slice(1).map((_, i) => parts.slice(0, i + 1).join("."));
};
const toggled = (list: string[], id: string) =>
  list.includes(id) ? list.filter((x) => x !== id) : [...list, id];

/** A tree block's lines as the view shows them now: folded by hand, kept to a marker's lines and the lines above them. */
function model(src: string, s: View) {
  const tree = parse(src);
  const roots = tree.roots.map((r, i) => item(r, `${i}`, 0));
  const all = roots.flatMap(flat);
  const hits = s.marker
    ? all.filter((it) => markers(it.node).includes(s.marker!))
    : [];
  const ids = new Set(hits.map((it) => it.id));
  const up = new Set(hits.flatMap((it) => above(it.id)));
  const shown = (it: Item) => !s.marker || ids.has(it.id) || up.has(it.id);
  const used = new Set(all.flatMap((it) => markers(it.node)));
  return {
    tree,
    // A legend's markers that some line carries: one no line uses would blank the tree
    legend: Object.entries(tree.legend)
      .filter(([mk]) => used.has(mk))
      .sort(([a], [b]) => (a < b ? -1 : 1)),
    up,
    shown,
    lines: layout(roots, (it) => !s.flip.includes(it.id), shown),
  };
}

/** The lines a tree shows, the shown ones with their closed lines folded, with the rails Tidy would draw them with. */
function layout(
  roots: Item[],
  open: (it: Item) => boolean,
  shown: (it: Item) => boolean
): Line[] {
  const out: Line[] = [];
  const notes = (it: Item, rail: string) =>
    it.node.notes.forEach((_, note) => out.push({ rails: rail, it, note }));
  const walk = (kids: Item[], prefix: string) => {
    const its = kids.filter(shown);
    its.forEach((it, i) => {
      const last = i === its.length - 1;
      if (it.node.gap) {
        out.push({ rails: `${prefix}│`, it, gap: true });
      }
      out.push({ rails: prefix + (last ? "└── " : "├── "), it });
      notes(it, prefix + (last ? "    " : "│   "));
      if (open(it)) {
        walk(it.kids, prefix + (last ? "    " : "│   "));
      }
    });
  };
  roots.filter(shown).forEach((root, i) => {
    if (i) {
      out.push({ rails: "", it: root, gap: true });
    }
    const bare = !root.node.spans.length;
    if (!bare) {
      out.push({ rails: "", it: root });
    }
    notes(root, "");
    if (bare || open(root)) {
      walk(root.kids, "");
    }
  });
  return out;
}

/** The columns whose line passes a row of these rails: four characters a column, │ where a line passes. */
const passing = (rails: string) =>
  (rails.match(/.{4}/g) ?? []).flatMap((c, k) => (c[0] === "│" ? [k] : []));

/** Spans as runs of one look each, a group's look under its own. */
const runs = (
  spans: Span[],
  table: Partial<Record<Span["kind"], Look>>,
  look: Look = {}
): Run[] =>
  spans.flatMap((s): Run[] => {
    const l = { ...look, ...table[s.kind] };
    return "spans" in s
      ? runs(s.spans, table, l)
      : [{ text: s.text, look: l, kind: s.kind }];
  });

/** A span that holds no words: what brackets or commas leave once the code they held is out. */
const bare = (s: Span) => !("spans" in s) && /^[\s(),;]*$/.test(s.text);
/** Spans with neighbouring text joined, runs of spaces made one, and the ends trimmed. */
const joined = (list: Span[]): Span[] => {
  const out: Span[] = [];
  for (const s of list) {
    const last = out.at(-1);
    if (s.kind === "text" && last?.kind === "text") {
      out[out.length - 1] = { kind: "text", text: last.text + s.text };
    } else {
      out.push(s);
    }
  }
  const edge = (i: number, re: RegExp) => {
    const s = out[i];
    if (s?.kind === "text") {
      out[i] = { kind: "text", text: s.text.replace(re, "") };
    }
  };
  edge(0, /^\s+/);
  edge(out.length - 1, /\s+$/);
  return out.flatMap((s): Span[] =>
    s.kind === "text"
      ? s.text
        ? [{ kind: "text", text: s.text.replaceAll(/\s{2,}/g, " ") }]
        : []
      : [s]
  );
};

/** Spans without their markers, which draw as badges, kept in `into`, nor the words of a part of the code; a group left with no words goes. */
const unmarked = (list: Span[], into: string[]): Span[] =>
  list.flatMap((s): Span[] => {
    if (s.kind === "marker") {
      return (into.push(s.text), []);
    }
    // Where in the code its part is says nothing with no code beside it
    if (s.kind === "part") {
      return [];
    }
    if (!("spans" in s)) {
      return [s];
    }
    const inner = unmarked(s.spans, into);
    return inner.every(bare) ? [] : [{ ...s, spans: inner }];
  });

/**
 * A line read as the app's drawn style reads it (apps/local/app/shared/tree.ts#parts): its step or option, its markers, its name up to
 * its leader dots or first arrow, what it says after them, and the code it names, taken out of both with the brackets that
 * only held code. A name that is only code stays code.
 */
function parts(spans: Span[]) {
  const refs: Ref[] = [];
  const marks: string[] = [];
  const strip = (list: Span[], into: Ref[]): Span[] =>
    unmarked(list, marks).flatMap((s): Span[] => {
      if (s.kind === "coderef") {
        return (into.push(s), []);
      }
      if (!("spans" in s)) {
        return [s];
      }
      const inner = strip(s.spans, into);
      return inner.every(bare) ? [] : [{ ...s, spans: inner }];
    });
  const [first] = spans;
  const option = first?.kind === "option";
  const step =
    first?.kind === "step" || option
      ? first.text.replace(/\.$/, "")
      : undefined;
  const rest = step === undefined ? spans : spans.slice(1);
  const cut = rest.findIndex((s) => s.kind === "leader" || s.kind === "arrow");
  const head = cut === -1 ? rest : rest.slice(0, cut);
  const own: Ref[] = [];
  const named = joined(strip(head, own));
  const code = named.every(bare);
  refs.push(...(code ? [] : own));
  // An arrow stays only between words: not first, not last, not after another
  const desc: Span[] = [];
  for (const s of strip(cut === -1 ? [] : rest.slice(cut + 1), refs)) {
    if (s.kind !== "arrow" || (desc.length && desc.at(-1)!.kind !== "arrow")) {
      desc.push(s);
    }
  }
  while (desc.at(-1)?.kind === "arrow") {
    desc.pop();
  }
  const said = joined(desc);
  const name = code ? joined(unmarked(head, [])) : named;
  // A line with nothing before its first arrow is all name, as written.
  return name.length
    ? { step, option, marks, name, desc: said.every(bare) ? [] : said, refs }
    : { step, option, marks: [], name: joined(rest), desc: [], refs: [] };
}

/** What a node's dot is. */
type Dot = "root" | "add" | "del" | "node";
/** One row's rails and dot, as the pictures draw them; columns count from the root's. */
type Rails = {
  w: number;
  /** The row's first line: its dot sits in the middle of it. */
  h: number;
  /** The gutter left of the root's column: the highlight's bar, a diff's signs. */
  g: number;
  /** Columns whose line runs top to bottom. */
  pass: number[];
  /** A node's dot, its column, the line it hangs from (the column left of it), and how it sits. */
  dot?: {
    col: number;
    kind: Dot;
    /** Closed over children; and a change inside them. */
    shut: boolean;
    inside: boolean;
    /** Its step's or option's hue, on its ring. */
    hue?: string;
  };
  /** The column whose line runs down from the dot (or the top, where there is none) to the bottom. */
  down?: number;
  /** The row highlighted. */
  on?: boolean;
  sign?: Diff;
};

const DOT: Record<Dot, string> = {
  root: "the root",
  add: "added",
  del: "removed",
  node: "a node",
};

/** A step badge's width for its text, and its height; an option's is square. */
const badge = (step: string) => Math.max(18, 7 * [...step].length + 8);
const BH = 18;
/** Escapes text for the picture's markup. */
const esc = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/**
 * A picture: its lines and plain marks take `currentColor`, which the desktop sets to its text color; elsewhere the
 * picture's own style picks one by the color scheme.
 */
const picture = (w: number, h: number, body: string) =>
  [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">`,
    "<style>svg:not([color]){color:#141413}@media (prefers-color-scheme:dark){svg:not([color]){color:#faf9f5}}",
    "svg:not([font-family]){font-family:system-ui,sans-serif}</style>",
    body,
    "</svg>",
  ].join("");

/**
 * A row's lines, from its top down to `to`: those that pass it, the elbow from its parent's line, the line down to its
 * children. One group faded as a whole, so a line keeps one weight where strokes meet; a change's colour is on its branch
 * alone, the turn and the run to the dot, never on the parent's line.
 */
function ink(r: Rails, to: number): string {
  const cy = r.h / 2;
  const x = (col: number) => r.g + col * TW + TL + 0.5;
  const v = (col: number, y1: number, y2: number) =>
    `<line x1="${x(col)}" y1="${y1}" x2="${x(col)}" y2="${y2}"/>`;
  const out = r.pass.map((c) => v(c, 0, to));
  if (r.dot) {
    const { col, kind } = r.dot;
    const edge = (kind === "root" ? 5 : 4) + 2;
    if (col > 0) {
      // A last branch's parent line ends at its turn; a middle one's passes, drawn once above
      if (!r.pass.includes(col - 1)) {
        out.push(v(col - 1, 0, cy - 6));
      }
      const xp = x(col - 1);
      const color = r.sign ? ` stroke="${r.sign === "+" ? GREEN : RED}"` : "";
      out.push(
        `<path d="M${xp} ${cy - 6}A6 6 0 0 0 ${xp + 6} ${cy}H${x(col) - edge}"${color}/>`
      );
    }
    if (r.down !== undefined) {
      out.push(v(r.down, cy + edge, to));
    }
  } else if (r.down !== undefined) {
    out.push(v(r.down, 0, to));
  }
  return `<g fill="none" stroke="currentColor" opacity=".32">${out.join("")}</g>`;
}

/**
 * A row's lines as a picture taller than any row, laid under the row and cut at its foot: they run down beside wrapped
 * words. The highlighted row's clay bar runs beside them.
 */
const linesSvg = (r: Rails) =>
  picture(
    r.w,
    T,
    ink(r, T) +
      (r.on
        ? `<rect x="0" y="${r.dot ? 3 : 0}" width="3" height="${T}" rx="1.5" fill="${ACCENT}"/>`
        : "")
  );

/** A row's dot and its diff sign, in a picture as tall as its first line. */
function dotSvg(r: Rails): string {
  const cy = r.h / 2;
  const out: string[] = [];
  if (r.dot) {
    const { col, kind, shut, inside, hue } = r.dot;
    const ink = hue ?? "currentColor";
    const cx = r.g + col * TW + TL + 0.5;
    const rad = kind === "root" ? 5 : 4;
    const fill =
      kind === "root"
        ? `fill="currentColor"`
        : kind === "add"
          ? `fill="${GREEN}"`
          : kind === "del"
            ? `fill="none" stroke="${RED}" stroke-width="1.5"`
            : inside
              ? `fill="${AMBER}"`
              : `fill="none" stroke="${ink}" stroke-opacity="${hue ? 1 : 0.55}" stroke-width="1.5"`;
    if (shut) {
      out.push(
        `<circle cx="${cx}" cy="${cy}" r="${rad + 3.5}" fill="none" stroke="${ink}" stroke-opacity=".2" stroke-width="2"/>`
      );
    }
    out.push(`<circle cx="${cx}" cy="${cy}" r="${rad}" ${fill}/>`);
  }
  if (r.sign) {
    out.push(
      `<text x="${r.g / 2}" y="${cy}" text-anchor="middle" dominant-baseline="central" font-size="12" font-weight="600" fill="${r.sign === "+" ? GREEN : RED}">${r.sign === "+" ? "+" : "−"}</text>`
    );
  }
  return picture(r.w, r.h, out.join(""));
}

/** A step's number or an option's letter: a rounded square tinted in its hue, the number or letter in it; solid on the row highlighted. */
const badgeSvg = (text: string, hue: string, on: boolean) => {
  const w = badge(text);
  const y = (H - BH) / 2;
  return picture(
    w,
    H,
    [
      `<rect x=".5" y="${y + 0.5}" width="${w - 1}" height="${BH - 1}" rx="5" fill="${hue}" fill-opacity="${on ? 1 : 0.16}" stroke="${hue}" stroke-opacity="${on ? 1 : 0.45}"/>`,
      `<text x="${w / 2}" y="${H / 2}" text-anchor="middle" dominant-baseline="central" font-size="11" font-weight="700" fill="${on ? "#fff" : hue}">${esc(text)}</text>`,
    ].join("")
  );
};

/** A marker's number: ① is 1. */
const numberOf = (marker: string) => marker.codePointAt(0)! - 0x24_5f;
/** A legend's name as the view shows it: its first letter in upper case. */
const cap = (name: string) => name.charAt(0).toUpperCase() + name.slice(1);
/**
 * A marker's badge: a pill tinted and ringed in its hue, a dot and its number in the host's ink, so it reads in light and
 * dark; solid when it filters the tree. In the middle of a picture `h` tall: a row's first line, so it lines up with the
 * row's dot. A `title` is the tooltip a desktop shows over it.
 */
const PH = 18;
const pillWidth = (n: number) => 22 + 7 * String(n).length;
const pillSvg = (marker: string, on = false, h = PH, title?: string) => {
  const n = numberOf(marker);
  const hue = HUES[(n - 1) % HUES.length]!;
  const w = pillWidth(n);
  const y = (h - PH) / 2;
  return picture(
    w,
    h,
    [
      title ? `<title>${esc(title)}</title>` : "",
      on
        ? `<rect x="0" y="${y}" width="${w}" height="${PH}" rx="${PH / 2}" fill="${hue}"/>`
        : `<rect x=".5" y="${y + 0.5}" width="${w - 1}" height="${PH - 1}" rx="${(PH - 1) / 2}" fill="${hue}" fill-opacity=".2" stroke="${hue}" stroke-opacity=".7"/>`,
      `<circle cx="8" cy="${h / 2}" r="2.5" fill="${on ? "#fff" : hue}"/>`,
      `<text x="${(w + 12) / 2}" y="${h / 2}" text-anchor="middle" dominant-baseline="central" font-size="11" font-weight="700" fill="${on ? "#fff" : "currentColor"}">${n}</text>`,
    ].join("")
  );
};

/** A code reference's mark: brackets, in the host's ink. */
const REF = picture(
  12,
  12,
  `<path d="M4.5 3L1.5 6L4.5 9M7.5 3L10.5 6L7.5 9" fill="none" stroke="currentColor" stroke-opacity=".5" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>`
);

/** A pull request's, branch's and repo's icon, drawn as the app draws them (apps/local/app/shared/icons.tsx), a repo as a book. */
const GH_ICON: Record<string, string> = {
  pr: `<circle cx="6" cy="5" r="2.2"/><circle cx="6" cy="19" r="2.2"/><circle cx="18" cy="19" r="2.2"/><path d="M6 7.2v9.6M18 16.8V9a3 3 0 0 0-3-3h-4m2-2.5L10.5 6 13 8.5"/>`,
  branch: `<circle cx="6" cy="5" r="2.2"/><circle cx="6" cy="19" r="2.2"/><circle cx="18" cy="7" r="2.2"/><path d="M6 7.2v9.6M18 9.2c0 5-6 4-11.2 8"/>`,
  repo: `<path d="M4 19.5v-15A2.5 2.5 0 0 1 6.5 2H20v20H6.5a2.5 2.5 0 0 1 0-5H20M9 2v7l2.5-2L14 9V2"/>`,
};
/** A chip's sign, by its kind, as the app and the site draw it (packages/look/marks.css), in the host's ink. */
const CHIP_ICON: Record<string, string> = {
  state: `<path d="M12 3.5 20.5 12 12 20.5 3.5 12z"/>`,
  http: `<path d="M20 5v6a4 4 0 0 1-4 4H4M9 10l-5 5 5 5"/>`,
  event: `<path d="M13 3 5 14h6l-1 7 8-11h-6z"/>`,
  table: `<path d="M4 5h16v14H4zM4 10h16M10 10v9"/>`,
  role: `<circle cx="8" cy="15" r="4.5"/><path d="M11.5 11.5 20 3M16 7l3 3"/>`,
  env: `<path d="M4 7h9M19 7h1M4 17h1M11 17h9"/><circle cx="16" cy="7" r="2.6"/><circle cx="8" cy="17" r="2.6"/>`,
  job: `<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>`,
  tag: `<path d="M4 4h8l8.5 8.5-8 8L4 12z"/><path d="M8.5 8.5h.01"/>`,
};
const chipSvg = (kind: string, size: number) =>
  picture(
    size,
    size,
    `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-opacity=".6" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${CHIP_ICON[kind]}</svg>`
  );
const ghSvg = (kind: string, size: number) =>
  picture(
    size,
    size,
    `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="${REF_HUE}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round">${GH_ICON[kind]}</svg>`
  );
const GH_ALT: Record<string, string> = {
  pr: "pull request",
  branch: "branch",
  repo: "repo",
};

const isDiff = (src: string) => /^\s*(?:`{3,}|~{3,})\s*diff(?!\S)/.test(src);
/** A diff tree as one unified-diff hunk, so a code block draws its added and removed lines. */
const hunk = (text: string) => {
  const list = text.split("\n").map((l) => (/^[-+ ]/.test(l) ? l : ` ${l}`));
  const n = (mark: string) =>
    list.filter((l) => l[0] === " " || l[0] === mark).length;
  return [`@@ -1,${n("-")} +1,${n("+")} @@`, ...list].join("\n");
};

/**
 * A tree block as an interactive view, as much of it as the reply's room has left, which it takes; `open` draws it on a page of
 * its own in the treefy app, where it can.
 */
export function view(
  els: Els,
  { src, k }: Block,
  s: View,
  act: Act,
  room: Room,
  open?: () => unknown
): RenderElement {
  const { Box, Text, Button, Svg, Code } = els;
  const m = model(src, s);
  const diff = isDiff(src);
  const inner = src.split("\n").slice(1, -1).join("\n");
  const g = diff ? 16 : 4;
  const title = titleOf(src);
  const legend = new Map(m.legend);

  // A marker taken out between two spaces leaves one
  const texts = (list: Run[]) =>
    list.map((r, i) => (
      <Text {...r.look}>
        {/\s$/.test(list[i - 1]?.text ?? "")
          ? r.text.replace(/^\s+/, "")
          : r.text}
      </Text>
    ));
  /**
   * A row's words in one Text; with a pull request, branch, repo or chip in them, each word an item that wraps as words do, a
   * space apart, and the reference its icon and its name in their hue, no chip under them.
   */
  const prose = (list: Run[], look: Look = {}) => {
    if (!list.some(pictured)) {
      return <Text {...look}>{texts(list)}</Text>;
    }
    const words: Run[][] = [[]];
    for (const r of list) {
      if (r.kind === "chip") {
        words.at(-1)!.push({ ...r, look: { ...look, ...r.look } });
        continue;
      }
      for (const w of r.text.split(/(\s+)/)) {
        if (/^\s+$/.test(w)) {
          words.push([]);
        } else if (w) {
          words.at(-1)!.push({ ...r, text: w, look: { ...look, ...r.look } });
        }
      }
    }
    const piece = (r: Run) => {
      if (r.kind === "chip") {
        const { is, parts, says } = chipOf(r.text);
        const size = r.look.size === "footnote" ? 11 : 12;
        const look = { ...r.look, dimColor: false, mono: true };
        // What parts two methods is a space here
        const words = parts.map((p) => (
          <Text
            {...look}
            {...(p.is === "method" && {
              color:
                METHOD[p.text] ?? (p.text === "DELETE" ? undefined : "#7b8798"),
              weight: "semibold" as const,
            })}
            {...(p.is === "param" && { italic: true })}
          >
            {p.is === "gap" ? " " : p.text}
          </Text>
        ));
        // A route's method is its sign
        return parts.some((p) => p.is) ? (
          <Text>{words}</Text>
        ) : (
          <Box flexDirection="row" alignItems="center" columnGap={0.25}>
            <Svg
              source={chipSvg(is, size)}
              alt={says}
              width={size}
              height={size}
            />
            {words}
          </Box>
        );
      }
      const [, kind = "", name = ""] = isGh(r) ? GH.exec(r.text)! : [];
      if (!kind) {
        return <Text {...r.look}>{r.text}</Text>;
      }
      const size = r.look.size === "footnote" ? 12 : 14;
      // A pull request with its source branch, pr#42@wt/upload: its number, then the branch's icon and name (round 17)
      const [ref = "", from] = kind === "pr" ? name.split("@") : [name];
      const icon = (k: string) => (
        <Svg
          source={ghSvg(k, size)}
          alt={GH_ALT[k]!}
          width={size}
          height={size}
        />
      );
      return (
        <Box flexDirection="row" alignItems="center" columnGap={0.25}>
          {icon(kind)}
          <Text {...r.look} dimColor={false} color={REF_HUE} weight="medium">
            {kind === "pr" ? `#${ref}` : ref}
          </Text>
          {from && (
            <Box
              flexDirection="row"
              alignItems="center"
              columnGap={0.25}
              paddingLeft={0.5}
            >
              {icon("branch")}
              <Text {...r.look} dimColor={false} color={REF_HUE}>
                {from}
              </Text>
            </Box>
          )}
        </Box>
      );
    };
    return (
      <Box
        flexDirection="row"
        flexWrap="wrap"
        alignItems="center"
        columnGap={0.5}
        flexShrink={1}
        minWidth={0}
      >
        {words
          .filter((w) => w.length)
          .map((w) =>
            w.some(pictured) ? (
              <Box flexDirection="row" alignItems="center">
                {w.map(piece)}
              </Box>
            ) : w.length > 1 ? (
              <Text>{w.map(piece)}</Text>
            ) : (
              piece(w[0]!)
            )
          )}
      </Box>
    );
  };
  /** A picture with a press over it, the press drawn as nothing but the pointer's tint. */
  const pressable = (
    pic: RenderElement,
    key: string,
    press: () => void,
    side: "center" | "flex-end"
  ) => (
    <Box position="relative" flexShrink={0}>
      {pic}
      <Box
        position="absolute"
        top={0}
        left={0}
        right={0}
        bottom={0}
        flexDirection="row"
        alignItems="center"
        justifyContent={side}
      >
        <Button key={key} plain onPress={press}>
          {" "}
        </Button>
      </Box>
    </Box>
  );
  /**
   * A marker's pill; in a row, its legend name a tooltip on the desktop, which draws a picture's title only in a frame of
   * its own (`isInteractive`). `h` is JSX's own: a picture's height is `tall`.
   */
  const pill = (mk: string, on = false, tall = PH) => {
    const n = numberOf(mk);
    const name = legend.get(mk);
    const tip = tall !== PH && name !== undefined;
    return (
      <Svg
        source={pillSvg(mk, on, tall, tip ? cap(name) : undefined)}
        alt={`marker ${n}${name ? `: ${name}` : ""}`}
        width={pillWidth(n)}
        height={tall}
        {...(tip && { isInteractive: true })}
      />
    );
  };
  /** A row's markers, lined up with its first line, above the row's press so the pointer reaches their tooltips. */
  const pills = (marks: string[], tall: number, extra?: object) =>
    marks.length > 0 && (
      <Box
        flexDirection="row"
        alignSelf="flex-start"
        flexShrink={0}
        columnGap={0.5}
        position="relative"
        {...extra}
      >
        {marks.map((mk) => pill(mk, false, tall))}
      </Box>
    );
  /** A row's lines, laid under it from its top and cut at its foot. */
  const under = (r: Omit<Rails, "h">) => (
    <Box position="absolute" top={0} left={0}>
      <Svg
        source={linesSvg({ ...r, h: H })}
        alt="its lines"
        width={r.w}
        height={T}
      />
    </Box>
  );
  /** A code reference: its mark, then its path in mono, the folder and the line or symbol quieter than the file. */
  const chip = (r: Ref, key: string) => {
    const [, dir = "", file = "", at = ""] =
      /^(.*\/)?([^/#:]*)(.*)$/.exec(r.text) ?? [];
    return (
      <Box
        key={key}
        flexDirection="row"
        alignItems="center"
        columnGap={0.5}
        minWidth={0}
        paddingX={0.5}
        backgroundColor={CHIP}
      >
        <Svg source={REF} alt="code reference" width={12} height={12} />
        <Text mono size="caption">
          {dir && <Text dimColor>{dir}</Text>}
          <Text>{file}</Text>
          {at && <Text dimColor>{at}</Text>}
        </Text>
      </Box>
    );
  };

  const header = (extra?: RenderElement) =>
    (title !== undefined || open || extra) && (
      <Box
        key={`${k}/head`}
        flexDirection="row"
        alignItems="center"
        justifyContent="space-between"
        columnGap={2}
      >
        {title === undefined ? (
          <Box />
        ) : (
          <Box key={`${k}/title`} flexShrink={1} minWidth={0}>
            <Text weight="semibold" underline>
              {title}
            </Text>
          </Box>
        )}
        <Box
          flexDirection="row"
          alignItems="center"
          flexShrink={0}
          columnGap={1}
        >
          {extra}
          {open && (
            <Button key={`${k}/open`} plain dimColor onPress={() => open()}>
              Open in treefy
            </Button>
          )}
        </Box>
      </Box>
    );

  // A tree too long to draw whole reads as its text: Claude's own code block, a diff tree as a diff.
  if (s.text) {
    const whole = (
      <Box flexDirection="column" rowGap={0.5}>
        {header(
          <Button
            key={`${k}/tree`}
            plain
            dimColor
            onPress={() => act((v) => ({ ...v, text: false }))}
          >
            Back to the tree
          </Button>
        )}
        {diff ? (
          <Code source={hunk(inner)} format="diff" />
        ) : (
          <Code source={inner} />
        )}
      </Box>
    );
    spend(room, whole);
    return whole;
  }

  /** How wide a node's rails are: its levels. */
  const reach = (it: Item) => g + (it.depth + 1) * TW;
  /** How wide a node row's rails are: its levels, and room before a name with no badge. */
  const railsOf = (it: Item, step?: string) =>
    reach(it) + (step === undefined ? NAME : 0);
  /** Where a note's words start: under the name, past the step's badge. */
  const indent = (it: Item) => {
    const { step } = parts(it.node.spans);
    return railsOf(it, step) + (step === undefined ? 0 : badge(step) + 8);
  };

  const tint = (it: Item, diffOf?: Diff) =>
    s.on === it.id ? SEL : diffOf ? CHANGE[diffOf] : undefined;

  const nodeRow = (line: Line) => {
    const { it } = line;
    const n = it.node;
    const p = parts(n.spans);
    const depth = it.depth;
    const own = depth > 0 && line.rails.slice(-4)[0] === "├";
    const kids = it.kids.some(m.shown);
    const open = kids && !s.flip.includes(it.id);
    const shut = kids && !open;
    const inside = shut && changed(n);
    const on = s.on === it.id;
    const kind: Dot =
      n.diff === "+" ? "add" : n.diff === "-" ? "del" : depth ? "node" : "root";
    const w = railsOf(it, p.step);
    const alt = [
      DOT[kind],
      p.step !== undefined && `${p.option ? "option" : "step"} ${p.step}`,
      shut && `${count(n)} line${count(n) > 1 ? "s" : ""} folded`,
      inside && "changes inside",
    ]
      .filter(Boolean)
      .join(", ");
    const gone = n.diff === "-" ? { strikethrough: true } : {};
    const fold = () => act((v) => ({ ...v, flip: toggled(v.flip, it.id) }));
    const r = {
      w,
      g,
      pass: [...passing(line.rails.slice(0, -4)), ...(own ? [depth - 1] : [])],
      dot: { col: depth, kind, shut, inside, hue: it.hue },
      down: open ? depth : undefined,
      on,
      sign: n.diff,
    };
    const tinted = tint(it, n.diff);
    const dot = (
      <Svg source={dotSvg({ ...r, h: H })} alt={alt} width={w} height={H} />
    );
    const step = p.step !== undefined && (
      <Svg
        source={badgeSvg(p.step, it.hue!, on)}
        alt={`${p.option ? "option" : "step"} ${p.step}`}
        width={badge(p.step)}
        height={H}
      />
    );
    return (
      <Box
        key={`${k}/r:${it.id}`}
        flexDirection="row"
        alignItems="center"
        position="relative"
        overflow="hidden"
        backgroundColor={tinted}
        hover={tinted ? undefined : { backgroundColor: HOVER }}
      >
        {under(r)}
        {/* A click on the row beside its words highlights it, beneath what's drawn after it: a badge or a dot still folds, and the words can be selected, to copy or to quote. */}
        <Box
          position="absolute"
          top={0}
          left={0}
          bottom={0}
          flexDirection="row"
          alignItems="stretch"
        >
          {/* No label: the desktop draws a Button's label, across the row's words */}
          <Button
            key={`${k}/n:${it.id}`}
            plain
            onPress={() =>
              act((v) => ({ ...v, on: v.on === it.id ? undefined : it.id }))
            }
          >
            {SPAN}
          </Button>
        </Box>
        {/* Only a number folds its node, or the dot of one with none. */}
        <Box alignSelf="flex-start" flexShrink={0}>
          {kids && !step
            ? pressable(dot, `${k}/f:${it.id}`, fold, "flex-end")
            : dot}
        </Box>
        {step && (
          <Box marginRight={1} flexShrink={0} alignSelf="flex-start">
            {kids ? pressable(step, `${k}/f:${it.id}`, fold, "center") : step}
          </Box>
        )}
        {pills(p.marks, H, {
          marginLeft: step ? 0 : 0.25,
          marginRight: 0.75,
        })}
        {/* The words wrap, the rails running down beside them; code follows them, or the line under them when there's no room. Placed, so
            they're over the row's press, and no wider than they are, so the rest of the row still takes it. */}
        <Box
          position="relative"
          flexDirection="row"
          flexWrap="wrap"
          alignItems="center"
          flexShrink={1}
          minWidth={0}
          columnGap={1.25}
          rowGap={0.25}
          paddingY={0.25}
        >
          {prose([
            ...runs(p.name, QUIET, gone),
            // What a fold hides sits by the name.
            ...(shut
              ? [
                  {
                    text: ` +${count(n)}`,
                    look: { dimColor: true, size: "footnote", tabular: true },
                  } as const,
                ]
              : []),
            ...(inside
              ? [
                  {
                    text: " ±",
                    look: { color: "warning", weight: "semibold" },
                  } as const,
                ]
              : []),
            ...(p.desc.length > 0
              ? [
                  { text: " · ", look: { dimColor: true } },
                  ...runs(p.desc, QUIET, { dimColor: true, ...gone }),
                ]
              : []),
          ])}
          {p.refs.map((ref, i) => chip(ref, `${k}/c:${it.id}:${i}`))}
        </Box>
      </Box>
    );
  };

  const noteRow = (line: Line, i: number) => {
    const { it } = line;
    const note = it.node.notes[i]!;
    const open = it.kids.some(m.shown) && !s.flip.includes(it.id);
    const marks: string[] = [];
    const words = joined(unmarked(note.spans, marks));
    const r = {
      w: indent(it),
      g,
      pass: passing(line.rails),
      down: open ? it.depth : undefined,
      on: s.on === it.id,
      sign: note.diff,
    };
    return (
      <Box
        key={`${k}/note:${it.id}:${i}`}
        flexDirection="row"
        alignItems="center"
        position="relative"
        overflow="hidden"
        backgroundColor={tint(it, note.diff)}
        columnGap={0.5}
      >
        {under(r)}
        <Box alignSelf="flex-start" flexShrink={0}>
          <Svg
            source={dotSvg({ ...r, h: HN })}
            alt="its rails"
            width={r.w}
            height={HN}
          />
        </Box>
        {pills(marks, HN)}
        <Box flexGrow={1} flexShrink={1} minWidth={0} paddingY={0.125}>
          {prose(runs(words, QUIET), {
            dimColor: true,
            size: "footnote",
            ...(note.diff === "-" && { strikethrough: true }),
          })}
        </Box>
      </Box>
    );
  };

  const gapRow = (line: Line) =>
    line.rails ? (
      <Svg
        source={picture(
          g + line.it.depth * TW,
          HG,
          ink(
            {
              w: 0,
              h: HG,
              g,
              pass: passing(`${line.rails.slice(0, -1)}│   `),
            },
            HG
          )
        )}
        alt="its rails"
        width={g + line.it.depth * TW}
        height={HG}
      />
    ) : (
      <Text> </Text>
    );

  /** A legend's marker as a filter: it keeps its lines and opens the lines above them. */
  const pick = (mk: string) =>
    act((v) => {
      const marker = v.marker === mk ? undefined : mk;
      const up = marker ? model(src, { ...v, marker }).up : new Set<string>();
      return { ...v, marker, flip: v.flip.filter((id) => !up.has(id)) };
    });

  const head = header();
  const filters = m.legend.length > 0 && (
    <Box
      key={`${k}/legend`}
      flexDirection="row"
      flexWrap="wrap"
      alignItems="center"
      columnGap={1.5}
      rowGap={0.5}
    >
      {/* A filter's chip: tinted when picked, under the pointer when not; its names never faded. */}
      <Box
        key={`${k}/chip:all`}
        backgroundColor={s.marker ? undefined : CHIP}
        hover={s.marker ? { backgroundColor: HOVER } : undefined}
      >
        <Button
          key={`${k}/m:all`}
          plain
          onPress={() => act((v) => ({ ...v, marker: undefined }))}
        >
          All
        </Button>
      </Box>
      {m.legend.map(([mk, name]) => (
        <Box
          key={`${k}/chip:${mk}`}
          flexDirection="row"
          alignItems="center"
          columnGap={0.25}
          paddingLeft={0.5}
          backgroundColor={s.marker === mk ? CHIP : undefined}
          hover={s.marker === mk ? undefined : { backgroundColor: HOVER }}
        >
          {pressable(
            pill(mk, s.marker === mk),
            `${k}/mp:${mk}`,
            () => pick(mk),
            "center"
          )}
          <Button key={`${k}/m:${mk}`} plain onPress={() => pick(mk)}>
            {cap(name)}
          </Button>
        </Box>
      ))}
    </Box>
  );

  // The header and the filters take their room first, and some stays for the line that says what is left. Then rows while the
  // room lasts: the rest is a press away as text.
  spend(room, [head, filters]);
  const keep = { nodes: 8, chars: 40 };
  const body: RenderChildren[] = [];
  for (const line of m.lines) {
    const row = line.gap
      ? gapRow(line)
      : line.note === undefined
        ? nodeRow(line)
        : noteRow(line, line.note);
    const c = cost(row);
    if (
      c.nodes > room.nodes - keep.nodes ||
      c.chars > room.chars - keep.chars
    ) {
      break;
    }
    spend(room, row);
    body.push(row);
  }
  const rest = m.lines.length - body.length;
  if (rest > 0) {
    const more = (
      <Box
        key={`${k}/rest`}
        flexDirection="row"
        alignItems="center"
        columnGap={1}
        marginTop={0.5}
      >
        <Text dimColor size="footnote">{`${rest} more lines`}</Text>
        <Button
          key={`${k}/more`}
          plain
          onPress={() => act((v) => ({ ...v, text: true }))}
        >
          Read them as text
        </Button>
      </Box>
    );
    spend(room, more);
    body.push(more);
  }

  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      paddingX={1.5}
      paddingY={1}
      rowGap={1}
    >
      {head}
      {filters}
      <Box flexDirection="column">{body}</Box>
    </Box>
  );
}
