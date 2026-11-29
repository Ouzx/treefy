import type {
  Elements,
  RenderChildren,
  RenderElement,
  TextProps,
} from "claude-code";

import {
  changed,
  count,
  hits as spots,
  markers,
  matches,
  parse,
  tidy,
} from "../packages/core/src";
import type { Diff, Node, Span } from "../packages/core/src";
import type { View } from "./state";

export const START: View = { depth: 2, flip: [], q: "", hit: -1, shut: [] };

/** One tree block: its fence as written, the key its elements carry, and the cells across it has, when the surface says. */
type Block = { src: string; k: string; columns?: number };
/** The elements a view draws with: the hook's table, the desktop's or the phone's. */
type Els = Pick<
  Elements["mobile"],
  "Box" | "Text" | "Button" | "Input" | "Svg" | "Code"
>;
/** Changes the view's state: applied to the latest state, wherever it is kept. */
type Act = (fn: (s: View) => View) => void;

/** A node with its id (its path of child indexes) and depth. */
type Item = { id: string; node: Node; depth: number; kids: Item[] };
/** One drawn line: a node, a note of it (`note`, its index), or a gap before it, after its rails as Tidy draws them. */
type Line = { rails: string; it: Item; note?: number; gap?: true };

type Look = Pick<
  TextProps,
  | "color"
  | "backgroundColor"
  | "dimColor"
  | "italic"
  | "weight"
  | "mono"
  | "size"
  | "strikethrough"
>;
/** A stretch of a line in one look. */
type Run = { text: string; look: Look };
type Ref = Extract<Span, { kind: "coderef" }>;

/** A node row's height in CSS pixels: taller than a line of text, so each row's rails meet the next row's. */
export const H = 28;
/** A note row's height, and a gap's. */
const HN = 20;
const HG = 10;
/** One level's indent, and where its line runs within it. */
const TW = 18;
const TL = 9;
/** How far a name's words sit inside its button: a note lines up with them. */
const NAME = 6;
/**
 * At most this many lines draw as rows, and at most this many elements and strings: a surface draws a tree of at most
 * 2,000, and the rest of the view takes some.
 */
export const MAX_LINES = 64;
const BUDGET = 1800;
/** How many elements and strings a drawing holds, as a surface counts them. */
const weight = (el: unknown): number =>
  typeof el === "string"
    ? 1
    : Array.isArray(el)
      ? el.reduce((n: number, c) => n + weight(c), 0)
      : el && typeof el === "object"
        ? 1 + weight((el as { children?: unknown }).children ?? [])
        : 0;

/** Claude's clay, on the picked line; the diff's green and red and a change's amber, toned to read on light and dark. */
export const ACCENT = "#d97757";
const GREEN = "#3fa55b";
const RED = "#e5484d";
const AMBER = "#d99a1e";
/** Tints over the page in either theme: the picked row, a search hit, a chip, a found stretch. */
export const SEL = "#d977571f";
export const HIT = "#e8b3221c";
export const CHIP = "#8080801f";
export const FOUND: Look = { backgroundColor: "#e8b32266" };
/** In a diff tree, an added row and a removed one, in the theme's own diff colors. */
export const CHANGE: Record<Diff, string> = {
  "+": "diffAddedDimmed",
  "-": "diffRemovedDimmed",
};

/** Code in a line: a quiet chip, upright even in a cross-link. */
const CODE: Look = {
  mono: true,
  size: "footnote",
  backgroundColor: CHIP,
  italic: false,
};
/** How marks look in a row: quiet, so the name leads. */
const QUIET: Partial<Record<Span["kind"], Look>> = {
  code: CODE,
  coderef: CODE,
  xref: { italic: true },
  marker: { color: "claude", weight: "semibold" },
};
/** How marks look in a line opened in full: its arrows and asides quieter than its words. */
const FULL: Partial<Record<Span["kind"], Look>> = {
  ...QUIET,
  alt: { color: "claude", weight: "semibold" },
  arrow: { dimColor: true },
  aside: { dimColor: true },
};
/** One line, cut at its end: a row never grows taller than its rails. */
const ONE = { wrap: "end", maxLines: 1 } as const;

const DEPTHS = [
  ["1", 1],
  ["2", 2],
  ["3", 3],
  ["All", 99],
] as const;

const item = (node: Node, id: string, depth: number): Item => ({
  id,
  node,
  depth,
  kids: node.children.map((c, i) => item(c, `${id}.${i}`, depth + 1)),
});
const flat = (it: Item): Item[] => [it, ...it.kids.flatMap(flat)];

/** The ids of the lines above one, root first. */
const above = (id: string) => {
  const parts = id.split(".");
  return parts.slice(1).map((_, i) => parts.slice(0, i + 1).join("."));
};
const without = (list: string[], id: string) => list.filter((x) => x !== id);
const toggled = (list: string[], id: string) =>
  list.includes(id) ? without(list, id) : [...list, id];

const isOpen = (s: View, id: string) =>
  id.split(".").length - 1 < s.depth !== s.flip.includes(id);
const flip = (s: View, id: string): View => ({
  ...s,
  flip: toggled(s.flip, id),
});
/** Selects a line and opens every line above it. */
const jump = (s: View, id: string) =>
  above(id).reduce<View>((v, a) => (isOpen(v, a) ? v : flip(v, a)), {
    ...s,
    sel: id,
    shut: s.shut.filter((x) => !above(id).includes(x)),
  });
const search = (s: View, q: string): View => ({ ...s, q, hit: -1, shut: [] });
const clear = (s: View): View => ({ ...search(s, ""), marker: undefined });

/** A tree block's lines as the view shows them now: folded, opened where a search or marker found something, filtered. */
function model(src: string, s: View) {
  const tree = parse(src);
  const roots = tree.roots.map((r, i) => item(r, `${i}`, 0));
  const all = roots.flatMap(flat);
  const filtered = s.q !== "" || s.marker !== undefined;
  const hits = all.filter(
    (it) =>
      filtered &&
      (it.node.spans.length || it.node.notes.length) &&
      matches(it.node, s.q) &&
      (!s.marker || markers(it.node).includes(s.marker))
  );
  const found = new Set(hits.flatMap((it) => above(it.id)));
  const ids = new Set(hits.map((it) => it.id));
  /** A marker keeps only its lines and the lines above them. */
  const shown = (it: Item) => !s.marker || ids.has(it.id) || found.has(it.id);
  const open = (id: string) =>
    found.has(id) ? !s.shut.includes(id) : isOpen(s, id);
  /** Opens or closes a line: one the search opened stays its own business. */
  const fold = (v: View, id: string): View =>
    found.has(id) ? { ...v, shut: toggled(v.shut, id) } : flip(v, id);
  /** Selects the next match, as Enter does in the search; the search keeps the lines above it open. */
  const next = (v: View): View => {
    if (!hits.length) {
      return v;
    }
    const hit = (v.hit + 1) % hits.length;
    const id = hits[hit]!.id;
    return {
      ...v,
      hit,
      sel: id,
      shut: v.shut.filter((x) => !above(id).includes(x)),
    };
  };
  const legend = [
    ...new Set([
      ...Object.keys(tree.legend),
      ...all.flatMap((it) => markers(it.node)),
    ]),
  ].sort();
  return {
    tree,
    legend: legend.map((m) => [m, tree.legend[m] || "unnamed"] as const),
    all,
    hits,
    found,
    open,
    fold,
    next,
    shown,
    lines: layout(roots, (it) => open(it.id), shown),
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
    return "spans" in s ? runs(s.spans, table, l) : [{ text: s.text, look: l }];
  });
const plain = (spans: Span[]) =>
  runs(spans, {})
    .map((r) => r.text)
    .join("");

/** Runs with every stretch that matches the search, in any case, in the found look. */
function mark(list: Run[], q: string): Run[] {
  const text = list.map((r) => r.text).join("");
  const hit = new Array<boolean>(text.length).fill(false);
  for (const [a, b] of spots(text, q)) {
    hit.fill(true, a, b);
  }
  const out: Run[] = [];
  let at = 0;
  for (const r of list) {
    // Cut the run wherever it goes in or out of a match.
    let from = 0;
    for (let j = 1; j <= r.text.length; j++) {
      if (j < r.text.length && hit[at + j] === hit[at + from]) {
        continue;
      }
      out.push({
        text: r.text.slice(from, j),
        look: hit[at + from] ? { ...r.look, ...FOUND } : r.look,
      });
      from = j;
    }
    at += r.text.length;
  }
  return out;
}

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

/**
 * A line read as the app's drawn style reads it (apps/local/app/lib/tree.ts#parts): its step, its markers, its name up to
 * its leader dots or first arrow, what it says after them, and the code it names, taken out of both with the brackets that
 * only held code. A name that is only code stays code.
 */
function parts(spans: Span[]) {
  const refs: Ref[] = [];
  const marks: string[] = [];
  const strip = (list: Span[], name: boolean, into: Ref[]): Span[] =>
    list.flatMap((s): Span[] => {
      if (s.kind === "coderef") {
        return (into.push(s), []);
      }
      if (name && s.kind === "marker") {
        return (marks.push(s.text), []);
      }
      if (!("spans" in s)) {
        return [s];
      }
      const inner = strip(s.spans, name, into);
      return inner.every(bare) ? [] : [{ ...s, spans: inner }];
    });
  const [first] = spans;
  const step =
    first?.kind === "step" ? first.text.replace(/\.$/, "") : undefined;
  const rest = step === undefined ? spans : spans.slice(1);
  const cut = rest.findIndex((s) => s.kind === "leader" || s.kind === "arrow");
  const head = cut === -1 ? rest : rest.slice(0, cut);
  const own: Ref[] = [];
  const named = joined(strip(head, true, own));
  const code = named.every(bare);
  refs.push(...(code ? [] : own));
  // An arrow stays only between words: not first, not last, not after another
  const desc: Span[] = [];
  for (const s of strip(cut === -1 ? [] : rest.slice(cut + 1), false, refs)) {
    if (s.kind !== "arrow" || (desc.length && desc.at(-1)!.kind !== "arrow")) {
      desc.push(s);
    }
  }
  while (desc.at(-1)?.kind === "arrow") {
    desc.pop();
  }
  const said = joined(desc);
  const name = code ? joined(head.filter((s) => s.kind !== "marker")) : named;
  // A line with nothing before its first arrow is all name, as written.
  return name.length
    ? { step, marks, name, desc: said.every(bare) ? [] : said, refs }
    : { step, marks: [], name: joined(rest), desc: [], refs: [] };
}

/** A line's words for the path: leader dots as an ellipsis, cut at a word near 44 characters. */
const short = (spans: Span[]) => {
  const text = plain(
    spans.map((s) => (s.kind === "leader" ? { kind: "text", text: " … " } : s))
  );
  return text.length > 44
    ? `${text.slice(0, 44).replace(/\s+\S*$/, "")}…`
    : text;
};

/** What a node's dot is. */
type Dot = "root" | "add" | "del" | "node";
/** One row's rails and dot, as the picture draws them; columns count from the root's. */
type Rails = {
  w: number;
  h: number;
  /** The gutter left of the root's column: the picked line's bar, a diff's signs. */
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
  };
  /** The column whose line runs down from the dot (or the top, where there is none) to the bottom. */
  down?: number;
  step?: string;
  sel?: boolean;
  sign?: Diff;
  faded?: boolean;
};

const DOT: Record<Dot, string> = {
  root: "the root",
  add: "added",
  del: "removed",
  node: "a node",
};

/** A badge's width for a step's text. */
const badge = (step: string) => Math.max(18, 7 * [...step].length + 8);
/** Escapes text for the picture's markup. */
const esc = (s: string) =>
  s.replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

/**
 * A row's rails and dot as SVG. Lines and the plain dot take `currentColor`, which the desktop sets to its text color;
 * elsewhere the picture's own style picks one by the color scheme.
 */
function svg(r: Rails): string {
  const cy = r.h / 2;
  const x = (col: number) => r.g + col * TW + TL + 0.5;
  const v = (col: number, y1: number, y2: number) =>
    `<line x1="${x(col)}" y1="${y1}" x2="${x(col)}" y2="${y2}"/>`;
  const out: string[] = [];
  const ink = r.pass.map((c) => v(c, 0, r.h));
  let dot = "";
  if (r.dot) {
    const { col, kind, shut, inside } = r.dot;
    const rad = kind === "root" ? 5 : 4;
    const edge = rad + 2;
    if (col > 0) {
      // The elbow: down its parent's line, round the corner, along to the dot.
      const xp = x(col - 1);
      const color = r.sign && ` stroke="${r.sign === "+" ? GREEN : RED}"`;
      ink.push(
        `<path d="M${xp} 0V${cy - 6}A6 6 0 0 0 ${xp + 6} ${cy}H${x(col) - edge}"${color || ""}/>`
      );
    }
    if (r.down !== undefined) {
      ink.push(v(r.down, cy + edge, r.h));
    }
    const fill =
      kind === "root"
        ? `fill="currentColor"`
        : kind === "add"
          ? `fill="${GREEN}"`
          : kind === "del"
            ? `fill="none" stroke="${RED}" stroke-width="1.5"`
            : inside
              ? `fill="${AMBER}"`
              : `fill="none" stroke="currentColor" stroke-opacity=".55" stroke-width="1.5"`;
    dot = [
      shut &&
        `<circle cx="${x(col)}" cy="${cy}" r="${rad + 3.5}" fill="none" stroke="currentColor" stroke-opacity=".2" stroke-width="2"/>`,
      `<circle cx="${x(col)}" cy="${cy}" r="${rad}" ${fill}/>`,
    ]
      .filter(Boolean)
      .join("");
  } else if (r.down !== undefined) {
    ink.push(v(r.down, 0, r.h));
  }
  out.push(
    `<g fill="none" stroke="currentColor" stroke-opacity=".32">${ink.join("")}</g>`,
    dot
  );
  if (r.step !== undefined && r.dot) {
    const bx = r.g + (r.dot.col + 1) * TW - 1;
    const bw = badge(r.step);
    out.push(
      `<rect x="${bx}" y="${cy - 9}" width="${bw}" height="18" rx="5" fill="${r.sel ? ACCENT : "currentColor"}"${r.sel ? "" : ` fill-opacity=".09"`}/>`,
      `<text x="${bx + bw / 2}" y="${cy}" text-anchor="middle" dominant-baseline="central" font-size="11" font-weight="600" fill="${r.sel ? "#fff" : "currentColor"}"${r.sel ? "" : ` fill-opacity=".75"`}>${esc(r.step)}</text>`
    );
  }
  if (r.sel) {
    out.push(
      `<rect x="0" y="${r.dot ? 3 : 0}" width="3" height="${r.dot ? r.h - 6 : r.h}" rx="1.5" fill="${ACCENT}"/>`
    );
  }
  if (r.sign) {
    out.push(
      `<text x="${r.g / 2}" y="${cy}" text-anchor="middle" dominant-baseline="central" font-size="12" font-weight="600" fill="${r.sign === "+" ? GREEN : RED}">${r.sign === "+" ? "+" : "−"}</text>`
    );
  }
  const body = out.join("");
  return [
    `<svg xmlns="http://www.w3.org/2000/svg" width="${r.w}" height="${r.h}">`,
    "<style>svg:not([color]){color:#141413}@media (prefers-color-scheme:dark){svg:not([color]){color:#faf9f5}}",
    "svg:not([font-family]){font-family:system-ui,sans-serif}</style>",
    r.faded ? `<g opacity=".35">${body}</g>` : body,
    "</svg>",
  ].join("");
}

const isDiff = (src: string) => /^\s*(?:`{3,}|~{3,})\s*diff(?!\S)/.test(src);
/** A diff tree as one unified-diff hunk, so a code block draws its added and removed lines. */
const hunk = (text: string) => {
  const list = text.split("\n").map((l) => (/^[-+ ]/.test(l) ? l : ` ${l}`));
  const n = (mark: string) =>
    list.filter((l) => l[0] === " " || l[0] === mark).length;
  return [`@@ -1,${n("-")} +1,${n("+")} @@`, ...list].join("\n");
};

/** A tree block as an interactive view; `copy` puts text on the clipboard of the surface it draws on. */
export function view(
  els: Els,
  { src, k, columns }: Block,
  s: View,
  act: Act,
  copy: (text: string) => unknown,
  review?: () => unknown
): RenderElement {
  const { Box, Text, Button, Input, Svg, Code } = els;
  const m = model(src, s);
  const diff = isDiff(src);
  const inner = src.split("\n").slice(1, -1).join("\n");
  const byId = new Map(m.all.map((it) => [it.id, it]));
  const hits = new Set(m.hits.map((it) => it.id));
  const g = diff ? 16 : 4;

  const texts = (list: Run[]) =>
    list.map((r) => <Text {...r.look}>{r.text}</Text>);
  const found = (list: Run[], it: Item) =>
    s.q && hits.has(it.id) ? mark(list, s.q) : list;
  const chip = (text: string) => (
    <Text mono dimColor size="caption" backgroundColor={CHIP} {...ONE}>
      {` ${text} `}
    </Text>
  );

  const tools = [
    review && (
      <Button key={`${k}/review`} plain onPress={() => review()}>
        Review in treefy
      </Button>
    ),
    <Button
      key={`${k}/text`}
      plain
      dimColor={!s.text || undefined}
      onPress={() => act((v) => ({ ...v, text: !v.text, tidy: false }))}
    >
      {s.text ? "Tree" : "Text"}
    </Button>,
    // Tidy takes plain trees: a diff fence's tree stays as written.
    !diff && (
      <Button
        key={`${k}/tidy`}
        plain
        dimColor={!s.tidy || undefined}
        onPress={() => act((v) => ({ ...v, text: true, tidy: !v.tidy }))}
      >
        Tidy
      </Button>
    ),
    <Button
      key={`${k}/copy`}
      plain
      dimColor
      onPress={() => copy(s.tidy ? tidy(m.tree) : `${inner}\n`)}
    >
      Copy
    </Button>,
  ];
  const card = (body: RenderChildren[]) => (
    <Box
      flexDirection="column"
      borderStyle="round"
      paddingX={1}
      paddingY={1}
      rowGap={1}
    >
      {body}
    </Box>
  );

  // The text view is Claude's own code block, which frames itself: the tools sit above it, unframed.
  if (s.text) {
    return (
      <Box flexDirection="column" rowGap={0.5}>
        <Box flexDirection="row" justifyContent="flex-end" columnGap={1}>
          {tools}
        </Box>
        {diff ? (
          <Code source={hunk(inner)} format="diff" />
        ) : (
          <Code source={s.tidy ? tidy(m.tree).trimEnd() : inner} />
        )}
      </Box>
    );
  }

  /** How a node sits now: its words, whether it shows its children, whether a search fades or finds it. */
  const facts = (it: Item) => {
    const kids = it.kids.some(m.shown);
    const open = kids && m.open(it.id);
    return {
      kids,
      open,
      sel: s.sel === it.id,
      faded: s.q !== "" && !hits.has(it.id) && !m.found.has(it.id),
      hit: s.q !== "" && hits.has(it.id),
    };
  };
  /** How wide a node's rails are: its levels, and its step's badge. */
  const reach = (it: Item, step = parts(it.node.spans).step) =>
    g + (it.depth + 1) * TW + (step === undefined ? 0 : badge(step) + 5);
  const tint = (it: Item, diffOf?: Diff) => {
    const f = facts(it);
    return f.sel ? SEL : diffOf ? CHANGE[diffOf] : f.hit ? HIT : undefined;
  };

  const nodeRow = (line: Line) => {
    const { it } = line;
    const n = it.node;
    const f = facts(it);
    const p = parts(n.spans);
    const depth = it.depth;
    const own = depth > 0 && line.rails.slice(-4)[0] === "├";
    const shut = f.kids && !f.open;
    const inside = shut && changed(n);
    const kind: Dot =
      n.diff === "+" ? "add" : n.diff === "-" ? "del" : depth ? "node" : "root";
    const w = reach(it, p.step);
    const alt = [
      DOT[kind],
      p.step !== undefined && `step ${p.step}`,
      shut && `${count(n)} lines folded`,
      inside && "changes inside",
    ]
      .filter(Boolean)
      .join(", ");
    const gone = n.diff === "-" ? { strikethrough: true } : {};
    const press = () =>
      act((v) =>
        f.kids ? m.fold({ ...v, sel: it.id }, it.id) : { ...v, sel: it.id }
      );
    return (
      <Box
        key={`${k}/r:${it.id}`}
        flexDirection="row"
        alignItems="center"
        backgroundColor={tint(it, n.diff)}
      >
        <Svg
          source={svg({
            w,
            h: H,
            g,
            pass: [
              ...passing(line.rails.slice(0, -4)),
              ...(own ? [depth - 1] : []),
            ],
            dot: { col: depth, kind, shut, inside },
            down: f.open ? depth : undefined,
            step: p.step,
            sel: f.sel,
            sign: n.diff,
            faded: f.faded,
          })}
          alt={alt}
          width={w}
          height={H}
        />
        <Box
          flexDirection="row"
          alignItems="center"
          flexGrow={1}
          flexShrink={1}
          minWidth={0}
          columnGap={0.75}
          overflow="hidden"
        >
          {p.marks.map((mk) => (
            <Text color="claude" weight="semibold" {...ONE}>
              {mk}
            </Text>
          ))}
          <Button
            key={`${k}/n:${it.id}`}
            plain
            dimColor={f.faded || undefined}
            onPress={press}
          >
            <Text weight="semibold" {...gone}>
              {texts(found(runs(p.name, QUIET), it))}
            </Text>
          </Button>
          {/* What a fold hides sits by the name and never gives way, so a narrow row keeps it. */}
          {shut && (
            <Box
              flexDirection="row"
              alignItems="center"
              flexShrink={0}
              columnGap={0.5}
            >
              <Text dimColor size="caption" backgroundColor={CHIP}>
                {` +${count(n)} `}
              </Text>
              {inside && (
                <Text color="warning" weight="semibold">
                  ±
                </Text>
              )}
            </Box>
          )}
          {/* What it says gives way before the name and its count do. */}
          {p.desc.length > 0 && (
            <Box
              flexDirection="row"
              alignItems="center"
              flexShrink={10}
              minWidth={0}
              columnGap={0.75}
            >
              <Text dimColor>·</Text>
              <Text dimColor {...ONE} {...gone}>
                {texts(found(runs(p.desc, QUIET), it))}
              </Text>
            </Box>
          )}
          {/* Code goes last and gives way first: what the line says matters more than where it lives. */}
          {p.refs.length > 0 && (
            <Box
              flexDirection="row"
              flexShrink={20}
              minWidth={0}
              overflow="hidden"
              columnGap={0.75}
            >
              {p.refs.map((r) => chip(r.text))}
            </Box>
          )}
        </Box>
      </Box>
    );
  };

  const noteRow = (line: Line, i: number) => {
    const { it } = line;
    const note = it.node.notes[i]!;
    const f = facts(it);
    return (
      <Box
        key={`${k}/note:${it.id}:${i}`}
        flexDirection="row"
        alignItems="center"
        backgroundColor={tint(it, note.diff)}
      >
        <Svg
          source={svg({
            w: reach(it) + NAME,
            h: HN,
            g,
            pass: passing(line.rails),
            down: f.open ? it.depth : undefined,
            sel: f.sel,
            sign: note.diff,
            faded: f.faded,
          })}
          alt="its rails"
          width={reach(it) + NAME}
          height={HN}
        />
        <Text
          dimColor
          size="footnote"
          {...ONE}
          {...(note.diff === "-" && { strikethrough: true })}
        >
          {texts(found(runs(note.spans, QUIET), it))}
        </Text>
      </Box>
    );
  };

  const gapRow = (line: Line) =>
    line.rails ? (
      <Svg
        source={svg({
          w: g + line.it.depth * TW,
          h: HG,
          g,
          pass: passing(`${line.rails.slice(0, -1)}│   `),
          faded: s.q !== "",
        })}
        alt="its rails"
        width={g + line.it.depth * TW}
        height={HG}
      />
    ) : (
      <Text> </Text>
    );

  /** The picked line in full, under its row, when one row may not hold it: its words, its notes, its code. */
  const full = (it: Item) => {
    const n = it.node;
    const p = parts(n.spans);
    const room = (columns ?? 80) - Math.ceil(reach(it, p.step) / 8) - 6;
    const long =
      plain(n.spans).length > room ||
      n.notes.some((x) => plain(x.spans).length > room) ||
      p.refs.length > 0;
    if (!long) {
      return null;
    }
    return (
      <Box
        key={`${k}/card`}
        flexDirection="column"
        borderStyle="round"
        backgroundColor={CHIP}
        paddingX={1}
        paddingY={0.5}
        rowGap={0.5}
      >
        <Text>
          {p.step !== undefined && (
            <Text dimColor weight="semibold">{`${p.step}. `}</Text>
          )}
          {p.marks.map((mk) => (
            <Text color="claude" weight="semibold">{`${mk} `}</Text>
          ))}
          <Text weight="semibold">{texts(runs(p.name, FULL))}</Text>
          {p.desc.length > 0 && <Text dimColor> · </Text>}
          {texts(runs(p.desc, FULL))}
        </Text>
        {n.notes.map((x) => (
          <Text dimColor size="footnote">
            {texts(runs(x.spans, FULL))}
          </Text>
        ))}
        {p.refs.length > 0 && (
          <Box flexDirection="row" flexWrap="wrap" columnGap={1} rowGap={0.5}>
            {p.refs.map((r) => chip(r.text))}
          </Box>
        )}
      </Box>
    );
  };

  // Rows until the lines or the room run out: whatever is left is a press away as text.
  const body: RenderChildren[] = [];
  let used = 0;
  let drawn = 0;
  for (const [i, line] of m.lines.slice(0, MAX_LINES).entries()) {
    const row = line.gap
      ? gapRow(line)
      : line.note === undefined
        ? nodeRow(line)
        : noteRow(line, line.note);
    // The card goes after the picked line's notes.
    const after = m.lines[i + 1];
    const extra =
      line.it.id === s.sel &&
      !line.gap &&
      (after?.it !== line.it || after.gap) &&
      full(line.it);
    const cost = weight(row) + weight(extra);
    if (used + cost > BUDGET) {
      break;
    }
    used += cost;
    drawn++;
    body.push(row, extra);
  }
  const rest = m.lines.length - drawn;
  if (rest > 0) {
    body.push(
      <Box
        key={`${k}/rest`}
        flexDirection="row"
        alignItems="center"
        columnGap={1}
      >
        <Text dimColor size="footnote">{`${rest} more lines`}</Text>
        <Button
          key={`${k}/more`}
          plain
          onPress={() => act((v) => ({ ...v, text: true, tidy: false }))}
        >
          Read them as text
        </Button>
      </Box>
    );
  }

  const sel = s.sel === undefined ? undefined : byId.get(s.sel);
  const path = sel
    ? [...above(sel.id), sel.id]
        .map((id) => byId.get(id)!)
        .filter((it) => it.node.spans.length)
    : [];
  const status = s.q
    ? m.hits.length
      ? `${s.hit < 0 ? `${m.hits.length} match${m.hits.length > 1 ? "es" : ""}` : `${s.hit + 1} of ${m.hits.length}`} · Enter: next`
      : "No matches"
    : "";

  return card([
    // Two groups that wrap whole on a narrow screen: what to show, and what to do with it.
    <Box
      flexDirection="row"
      flexWrap="wrap"
      alignItems="center"
      justifyContent="space-between"
      columnGap={1}
      rowGap={1}
    >
      <Box
        flexDirection="row"
        flexWrap="wrap"
        alignItems="center"
        columnGap={1}
        rowGap={1}
      >
        <Text dimColor size="footnote">
          Open to
        </Text>
        {DEPTHS.map(([label, depth]) => (
          <Button
            key={`${k}/open:${label}`}
            plain
            dimColor={s.depth !== depth || undefined}
            onPress={() => act((v) => ({ ...v, depth, flip: [] }))}
          >
            {label}
          </Button>
        ))}
        <Input
          key={`${k}/q`}
          placeholder="Search"
          value={s.q}
          onInput={(q) => act((v) => search(v, q))}
          onSubmit={(q) =>
            act((v) => {
              const w = v.q === q ? v : search(v, q);
              return model(src, w).next(w);
            })
          }
        />
        {status && (
          <Text dimColor size="footnote">
            {status}
          </Text>
        )}
        {(s.q || s.marker) && (
          <Button key={`${k}/clear`} plain dimColor onPress={() => act(clear)}>
            ×
          </Button>
        )}
      </Box>
      <Box flexDirection="row" alignItems="center" columnGap={1}>
        {tools}
      </Box>
    </Box>,
    m.legend.length > 0 && (
      <Box flexDirection="row" flexWrap="wrap" columnGap={1}>
        {m.legend.map(([marker, name]) => (
          <Button
            key={`${k}/m:${marker}`}
            plain
            dimColor={s.marker !== marker || undefined}
            onPress={() =>
              act((v) => ({
                ...search(v, v.q),
                marker: v.marker === marker ? undefined : marker,
              }))
            }
          >
            <Text color="claude" weight="semibold">
              {marker}
            </Text>{" "}
            {name}
          </Button>
        ))}
      </Box>
    ),
    path.length > 0 && (
      <Box flexDirection="row" flexWrap="wrap" alignItems="center">
        {path.map((it, i) => [
          i > 0 && <Text dimColor> › </Text>,
          <Button
            key={`${k}/p:${it.id}`}
            plain
            dimColor={it.id !== s.sel || undefined}
            onPress={() => act((v) => jump(v, it.id))}
          >
            {short(it.node.spans)}
          </Button>,
        ])}
      </Box>
    ),
    <Box flexDirection="column">{body}</Box>,
  ]);
}
