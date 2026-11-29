import type {
  Elements,
  RenderChildren,
  RenderElement,
  TextProps,
} from "claude-code";

import { changed, count, markers, parse } from "../packages/core/src";
import type { Diff, Node, Span } from "../packages/core/src";
import { opener } from "../packages/core/src/fences";
import type { View } from "./state";

/** A tree draws whole at first: no line closed, none marked, no filter. */
export const START: View = { flip: [] };

/** One tree block: its fence as written, opener and closer included, and the key its elements carry. */
type Block = { src: string; k: string };
/** The elements a view draws with: the hook's table, the desktop's or the phone's. */
type Els = Pick<Elements["mobile"], "Box" | "Text" | "Button" | "Svg" | "Code">;
/** Changes the view's state: applied to the latest state, wherever it is kept. */
type Act = (fn: (s: View) => View) => void;

/** A node with its id (its path of child indexes) and depth. */
type Item = { id: string; node: Node; depth: number; kids: Item[] };
/** One drawn line: a node, a note of it (`note`, its index), or a gap before it, after its rails as Tidy draws them. */
type Line = { rails: string; it: Item; note?: number; gap?: true };

type Look = Pick<
  TextProps,
  "color" | "dimColor" | "italic" | "mono" | "size" | "strikethrough"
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
/** The room between a dot and the name after it, in its rails' picture: a note lines up with the name. */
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

/** Claude's clay, on the line marked as where you read; the diff's green and red and a change's amber, toned to read on light and dark. */
export const ACCENT = "#d97757";
const GREEN = "#3fa55b";
const RED = "#e5484d";
const AMBER = "#d99a1e";
/** Tints over the page in either theme: the marked row, a row under the pointer. */
export const SEL = "#d977571f";
const HOVER = "#8080800f";
const CHIP = "#80808017";
/** In a diff tree, an added row and a removed one, in the theme's own diff colors. */
export const CHANGE: Record<Diff, string> = {
  "+": "diffAddedDimmed",
  "-": "diffRemovedDimmed",
};
/** A marker's hue, by its number: none of the diff's green, red or amber, nor the reading mark's clay first. */
const HUES = ["#4f86e0", "#9b6bd6", "#22998c", "#d0608f", "#c9774f", "#7b8798"];
/** An option's hue, by its letter, A to H: none of the diff's green, red or amber, nor Claude's clay. */
export const OPTION_HUES = [
  "#4f86e0",
  "#9b6bd6",
  "#22998c",
  "#d0608f",
  "#2b9fc9",
  "#b55fc0",
  "#6b7bd6",
  "#7b8798",
];
/** The press over a whole row: figure spaces, more than the widest row holds, clipped by the row. */
const SPAN = "\u2007".repeat(160);

/** How marks look in a row: quiet, so the name leads. */
const QUIET: Partial<Record<Span["kind"], Look>> = {
  code: { mono: true, size: "footnote", italic: false },
  xref: { italic: true },
};
/** One line, cut at its end: a row never grows taller than its rails. */
const ONE = { wrap: "end", maxLines: 1 } as const;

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
    return "spans" in s ? runs(s.spans, table, l) : [{ text: s.text, look: l }];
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

/** Spans without their markers, which draw as badges, kept in `into`; a group left with no words goes. */
const unmarked = (list: Span[], into: string[]): Span[] =>
  list.flatMap((s): Span[] => {
    if (s.kind === "marker") {
      return (into.push(s.text), []);
    }
    if (!("spans" in s)) {
      return [s];
    }
    const inner = unmarked(s.spans, into);
    return inner.every(bare) ? [] : [{ ...s, spans: inner }];
  });

/**
 * A line read as the app's drawn style reads it (apps/local/app/lib/tree.ts#parts): its step or option, its markers, its name up to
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
/** One row's rails and dot, as the picture draws them; columns count from the root's. */
type Rails = {
  w: number;
  h: number;
  /** The gutter left of the root's column: the marked line's bar, a diff's signs. */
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
  at?: boolean;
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

/** A row's rails and dot as SVG. */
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
  if (r.at) {
    out.push(
      `<rect x="0" y="${r.dot ? 3 : 0}" width="3" height="${r.dot ? r.h - 6 : r.h}" rx="1.5" fill="${ACCENT}"/>`
    );
  }
  if (r.sign) {
    out.push(
      `<text x="${r.g / 2}" y="${cy}" text-anchor="middle" dominant-baseline="central" font-size="12" font-weight="600" fill="${r.sign === "+" ? GREEN : RED}">${r.sign === "+" ? "+" : "−"}</text>`
    );
  }
  return picture(r.w, r.h, out.join(""));
}

/** A step's badge: a rounded square, in Claude's clay on the marked line. */
const stepSvg = (step: string, at: boolean) => {
  const w = badge(step);
  return picture(
    w,
    BH,
    [
      `<rect x="0" y="0" width="${w}" height="${BH}" rx="5" fill="${at ? ACCENT : "currentColor"}"${at ? "" : ` fill-opacity=".09"`}/>`,
      `<text x="${w / 2}" y="${BH / 2}" text-anchor="middle" dominant-baseline="central" font-size="11" font-weight="600" fill="${at ? "#fff" : "currentColor"}"${at ? "" : ` fill-opacity=".75"`}>${esc(step)}</text>`,
    ].join("")
  );
};

/** An option's chip: a square tinted in its letter's hue, the letter in it; solid on the marked line. */
const optionSvg = (letter: string, at: boolean) => {
  const hue = OPTION_HUES[letter.charCodeAt(0) - 65]!;
  return picture(
    BH,
    BH,
    [
      `<rect x=".5" y=".5" width="${BH - 1}" height="${BH - 1}" rx="5" fill="${hue}" fill-opacity="${at ? 1 : 0.16}" stroke="${hue}" stroke-opacity="${at ? 1 : 0.45}"/>`,
      `<text x="${BH / 2}" y="${BH / 2}" text-anchor="middle" dominant-baseline="central" font-size="11" font-weight="700" fill="${at ? "#fff" : hue}">${letter}</text>`,
    ].join("")
  );
};

/** A marker's number: ① is 1. */
const numberOf = (marker: string) => marker.codePointAt(0)! - 0x24_5f;
/** A marker's badge: a pill in its hue, a dot and its number; solid when it filters the tree. */
const PH = 16;
const pillWidth = (n: number) => 21 + 6 * String(n).length;
const pillSvg = (marker: string, on = false) => {
  const n = numberOf(marker);
  const hue = HUES[(n - 1) % HUES.length]!;
  const w = pillWidth(n);
  return picture(
    w,
    PH,
    [
      `<rect x="0" y="0" width="${w}" height="${PH}" rx="${PH / 2}" fill="${hue}"${on ? "" : ` fill-opacity=".16"`}/>`,
      `<circle cx="7.5" cy="${PH / 2}" r="2.5" fill="${on ? "#fff" : hue}"/>`,
      `<text x="${(w + 11) / 2}" y="${PH / 2}" text-anchor="middle" dominant-baseline="central" font-size="10.5" font-weight="700" fill="${on ? "#fff" : hue}">${n}</text>`,
    ].join("")
  );
};

/** A code reference's mark: brackets, in the host's ink. */
const REF = picture(
  12,
  12,
  `<path d="M4.5 3L1.5 6L4.5 9M7.5 3L10.5 6L7.5 9" fill="none" stroke="currentColor" stroke-opacity=".5" stroke-width="1.3" stroke-linecap="round" stroke-linejoin="round"/>`
);

const isDiff = (src: string) => /^\s*(?:`{3,}|~{3,})\s*diff(?!\S)/.test(src);
/** A diff tree as one unified-diff hunk, so a code block draws its added and removed lines. */
const hunk = (text: string) => {
  const list = text.split("\n").map((l) => (/^[-+ ]/.test(l) ? l : ` ${l}`));
  const n = (mark: string) =>
    list.filter((l) => l[0] === " " || l[0] === mark).length;
  return [`@@ -1,${n("-")} +1,${n("+")} @@`, ...list].join("\n");
};
/** A tree's name: the words after `tree` on its fence line (FORMAT.md). */
const titleOf = (src: string) =>
  /^tree\s+(.+)$/.exec(opener(src.split("\n")[0] ?? "")?.info ?? "")?.[1];

/** A tree block as an interactive view; `review` opens the treefy app at the session's change, where it can. */
export function view(
  els: Els,
  { src, k }: Block,
  s: View,
  act: Act,
  review?: () => unknown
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
  const pill = (mk: string, on = false) => {
    const n = numberOf(mk);
    const name = legend.get(mk);
    return (
      <Svg
        source={pillSvg(mk, on)}
        alt={`marker ${n}${name ? `: ${name}` : ""}`}
        width={pillWidth(n)}
        height={PH}
      />
    );
  };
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
        <Text mono size="caption" {...ONE}>
          {dir && <Text dimColor>{dir}</Text>}
          <Text>{file}</Text>
          {at && <Text dimColor>{at}</Text>}
        </Text>
      </Box>
    );
  };

  const header = (extra?: RenderElement) =>
    (title !== undefined || review || extra) && (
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
            <Text weight="semibold" underline {...ONE}>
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
          {review && (
            <Button key={`${k}/review`} plain dimColor onPress={() => review()}>
              Review in treefy
            </Button>
          )}
        </Box>
      </Box>
    );

  // A tree too long to draw whole reads as its text: Claude's own code block, a diff tree as a diff.
  if (s.text) {
    return (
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
    s.at === it.id ? SEL : diffOf ? CHANGE[diffOf] : undefined;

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
    const at = s.at === it.id;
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
    const rails = (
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
          down: open ? depth : undefined,
          at,
          sign: n.diff,
        })}
        alt={alt}
        width={w}
        height={H}
      />
    );
    const step = p.step !== undefined && (
      <Svg
        source={p.option ? optionSvg(p.step, at) : stepSvg(p.step, at)}
        alt={`${p.option ? "option" : "step"} ${p.step}`}
        width={badge(p.step)}
        height={BH}
      />
    );
    const tinted = tint(it, n.diff);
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
        {/* A press anywhere on the row marks it, beneath the fold presses drawn after it, so a badge or a dot still folds. */}
        <Box
          position="absolute"
          top={0}
          left={0}
          bottom={0}
          flexDirection="row"
          alignItems="stretch"
        >
          <Button
            key={`${k}/n:${it.id}`}
            label={at ? "Clear the mark" : "Mark as where you read"}
            plain
            onPress={() =>
              act((v) => ({ ...v, at: v.at === it.id ? undefined : it.id }))
            }
          >
            {SPAN}
          </Button>
        </Box>
        {/* Only a number folds its node, or the dot of one with none. */}
        {kids && !step
          ? pressable(rails, `${k}/f:${it.id}`, fold, "flex-end")
          : rails}
        {step && (
          <Box marginRight={1} flexShrink={0}>
            {kids ? pressable(step, `${k}/f:${it.id}`, fold, "center") : step}
          </Box>
        )}
        <Box
          flexDirection="row"
          alignItems="center"
          flexGrow={1}
          flexShrink={1}
          minWidth={0}
          columnGap={0.75}
          overflow="hidden"
        >
          {p.marks.length > 0 && (
            <Box
              flexDirection="row"
              alignItems="center"
              flexShrink={0}
              columnGap={0.5}
              marginLeft={step ? 0 : 0.25}
            >
              {p.marks.map((mk) => pill(mk))}
            </Box>
          )}
          <Text {...ONE} {...gone}>
            {texts(runs(p.name, QUIET))}
          </Text>
          {/* What a fold hides sits by the name and never gives way, so a narrow row keeps it. */}
          {shut && (
            <Box
              flexDirection="row"
              alignItems="center"
              flexShrink={0}
              columnGap={0.5}
            >
              <Text dimColor size="footnote" tabular>
                {`+${count(n)}`}
              </Text>
              {inside && (
                <Text color="warning" weight="semibold">
                  ±
                </Text>
              )}
            </Box>
          )}
          {/* What it says and its code take only the room the name and its count leave: the name gives way last. */}
          {(p.desc.length > 0 || p.refs.length > 0) && (
            <Box
              flexDirection="row"
              alignItems="center"
              width={0}
              flexGrow={1}
              minWidth={0}
              overflow="hidden"
              columnGap={0.75}
            >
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
                    {texts(runs(p.desc, QUIET))}
                  </Text>
                </Box>
              )}
              {/* Code goes last and gives way first: what the line says matters more than where it lives. */}
              {p.refs.length > 0 && (
                <Box
                  flexDirection="row"
                  alignItems="center"
                  flexShrink={100}
                  minWidth={0}
                  overflow="hidden"
                  columnGap={1.25}
                  marginLeft={0.5}
                >
                  {p.refs.map((r, i) => chip(r, `${k}/c:${it.id}:${i}`))}
                </Box>
              )}
            </Box>
          )}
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
    const tinted = tint(it, note.diff);
    return (
      <Box
        key={`${k}/note:${it.id}:${i}`}
        flexDirection="row"
        alignItems="center"
        backgroundColor={tinted}
        columnGap={0.5}
      >
        <Svg
          source={svg({
            w: indent(it),
            h: HN,
            g,
            pass: passing(line.rails),
            down: open ? it.depth : undefined,
            at: s.at === it.id,
            sign: note.diff,
          })}
          alt="its rails"
          width={indent(it)}
          height={HN}
        />
        {marks.map((mk) => pill(mk))}
        <Text
          dimColor
          size="footnote"
          {...ONE}
          {...(note.diff === "-" && { strikethrough: true })}
        >
          {texts(runs(words, QUIET))}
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
        })}
        alt="its rails"
        width={g + line.it.depth * TW}
        height={HG}
      />
    ) : (
      <Text> </Text>
    );

  // Rows until the lines or the room run out: whatever is left is a press away as text.
  const body: RenderChildren[] = [];
  let used = 0;
  let drawn = 0;
  for (const line of m.lines.slice(0, MAX_LINES)) {
    const row = line.gap
      ? gapRow(line)
      : line.note === undefined
        ? nodeRow(line)
        : noteRow(line, line.note);
    const cost = weight(row);
    if (used + cost > BUDGET) {
      break;
    }
    used += cost;
    drawn++;
    body.push(row);
  }
  const rest = m.lines.length - drawn;
  if (rest > 0) {
    body.push(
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
  }

  /** A legend's marker as a filter: it keeps its lines and opens the lines above them. */
  const pick = (mk: string) =>
    act((v) => {
      const marker = v.marker === mk ? undefined : mk;
      const up = marker ? model(src, { ...v, marker }).up : new Set<string>();
      return { ...v, marker, flip: v.flip.filter((id) => !up.has(id)) };
    });

  return (
    <Box
      flexDirection="column"
      borderStyle="round"
      paddingX={1.5}
      paddingY={1}
      rowGap={1}
    >
      {header()}
      {m.legend.length > 0 && (
        <Box
          key={`${k}/legend`}
          flexDirection="row"
          flexWrap="wrap"
          alignItems="center"
          columnGap={1.5}
          rowGap={0.5}
        >
          <Box backgroundColor={s.marker ? undefined : CHIP}>
            <Button
              key={`${k}/m:all`}
              plain
              dimColor={s.marker !== undefined || undefined}
              onPress={() => act((v) => ({ ...v, marker: undefined }))}
            >
              All
            </Button>
          </Box>
          {m.legend.map(([mk, name]) => (
            <Box
              flexDirection="row"
              alignItems="center"
              columnGap={0.25}
              paddingLeft={0.5}
              backgroundColor={s.marker === mk ? CHIP : undefined}
            >
              {pill(mk, s.marker === mk)}
              <Button
                key={`${k}/m:${mk}`}
                plain
                dimColor={s.marker !== mk || undefined}
                onPress={() => pick(mk)}
              >
                {name.charAt(0).toUpperCase() + name.slice(1)}
              </Button>
            </Box>
          ))}
        </Box>
      )}
      <Box flexDirection="column">{body}</Box>
    </Box>
  );
}
