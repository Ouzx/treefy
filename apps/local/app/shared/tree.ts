import { label, markers, nodes, parse, textOf, hueOf } from "@treefy/core";
import type { Diff, Node, Span, Tree } from "@treefy/core";

/** A node with its id (root index, then child indexes joined by dots), its depth and its children. */
export interface Item {
  id: string;
  node: Node;
  depth: number;
  kids: Item[];
}

export const item = (node: Node, id: string, depth: number): Item => ({
  id,
  node,
  depth,
  kids: node.children.map((c, i) => item(c, `${id}.${i}`, depth + 1)),
});

/** One drawn line: its rails, the node it belongs to, its siblings' leader width, and what it is. */
interface Line {
  rails: string;
  it: Item;
  pad: number;
  note?: Span[];
  gap?: true;
  diff?: Diff;
}

/** The characters a span list draws: code without its backticks, a wikilink by its words. */
const drawn = (spans: Span[]): number =>
  spans.reduce(
    (n, s) =>
      n +
      ("spans" in s
        ? drawn(s.spans)
        : s.kind === "wikilink"
          ? [...(s.display ?? s.doc)].length
          : [...s.text].length),
    0
  );

/** How far a line's text runs before its leader dots. */
const reach = (spans: Span[]) => {
  const i = spans.findIndex((s) => s.kind === "leader");
  return i === -1 ? 0 : drawn(spans.slice(0, i));
};

/** A line's spans with its leader dots padded so its siblings' descriptions line up, as Tidy pads them. */
export const lead = (spans: Span[], pad: number) =>
  spans.map((s): Span =>
    s.kind === "leader"
      ? {
          kind: "leader",
          text: ` ${".".repeat(Math.max(3, pad - reach(spans) + 3))} `,
        }
      : s
  );

/** The lines a tree draws, closed nodes folded, drawn as Tidy draws them (the mod's layout); `keep` leaves the other nodes out. */
function layout(
  roots: Item[],
  open: (it: Item) => boolean,
  keep: (it: Item) => boolean = () => true
): Line[] {
  const out: Line[] = [];
  const notes = (it: Item, rail: string) => {
    for (const n of it.node.notes) {
      out.push({
        rails: `${rail}     `,
        it,
        pad: 0,
        note: n.spans,
        diff: n.diff,
      });
    }
  };
  const walk = (all: Item[], prefix: string) => {
    const kids = all.filter(keep);
    const pad = Math.max(0, ...kids.map((it) => reach(it.node.spans)));
    kids.forEach((it, i) => {
      const last = i === kids.length - 1;
      if (it.node.gap) {
        out.push({
          rails: `${prefix}│`,
          it,
          pad,
          gap: true,
          diff: it.node.gap.diff,
        });
      }
      out.push({
        rails: prefix + (last ? "└── " : "├── "),
        it,
        pad,
        diff: it.node.diff,
      });
      notes(it, prefix + (last ? " " : "│"));
      if (open(it)) {
        walk(it.kids, prefix + (last ? "    " : "│   "));
      }
    });
  };
  roots.filter(keep).forEach((root, i) => {
    if (i) {
      out.push({ rails: "", it: root, pad: 0, gap: true });
    }
    const bare = !root.node.spans.length;
    if (!bare) {
      out.push({ rails: "", it: root, pad: 0, diff: root.node.diff });
    }
    notes(root, root.kids.some(keep) && open(root) ? "│" : " ");
    if (bare || open(root)) {
      walk(root.kids, "");
    }
  });
  return out;
}

/**
 * A node and its notes, drawn as one block: where it sits (its depth, the lines of the nodes above that pass it, whether it is the
 * last of its siblings), its line and notes, and the text rails Tidy would draw them with.
 */
export interface Group {
  id: string;
  /** Its name, as notes and mentions name it. */
  name: string;
  depth: number;
  /** For each column left of the node's own connector: whether a line of a node above passes there. */
  guides: boolean[];
  /** The last of its siblings, where its parent's line ends; undefined for a root. */
  last?: boolean;
  /** A blank or rails-only line before it, and how that line changed. */
  gap?: { diff?: Diff; rails: string };
  diff?: Diff;
  spans: Span[];
  /** Its line with the leader dots padded to its siblings', as text rails draw it. */
  lead: Span[];
  rails: string;
  notes: { spans: Span[]; diff?: Diff; rails: string }[];
  /** The hue of the nearest step or option at or above it: its dot's. */
  hue?: string;
  /** Whether it has children, and whether they show. */
  kids: boolean;
  open: boolean;
}

/** What a line's text rails say about where it sits: four characters a column, │ where a line passes, then ├── or └── for its own connector. */
export function railsOf(rails: string) {
  const cols = rails.match(/.{4}/g) ?? [];
  const own = cols.pop();
  return {
    guides: cols.map((c) => c[0] === "│"),
    last: own === undefined ? undefined : own[0] === "└",
  };
}

/** A tree as blocks to draw, closed nodes folded and only the nodes `keep` keeps. */
export function groups(
  tree: Tree,
  closed: ReadonlySet<string> = new Set(),
  keep?: (id: string) => boolean
): Group[] {
  const roots = tree.roots.map((n, i) => item(n, `${i}`, 0));
  const shown = keep && ((it: Item) => keep(it.id));
  const out: Group[] = [];
  // Each node's hue, its own or the one above it: a node comes after its parent
  const hues = new Map<string, string | undefined>();
  let gap: Line | undefined;
  for (const l of layout(roots, (it) => !closed.has(it.id), shown)) {
    const last = out.at(-1);
    if (l.gap) {
      gap = l;
    } else if (l.note) {
      if (last?.id === l.it.id) {
        last.notes.push({ spans: l.note, diff: l.diff, rails: l.rails });
      }
    } else {
      const { id } = l.it;
      const hue =
        hueOf(l.it.node.spans[0]) ??
        hues.get(id.slice(0, Math.max(0, id.lastIndexOf("."))));
      hues.set(id, hue);
      out.push({
        id,
        ...(hue && { hue }),
        name: named(l.it.node),
        depth: l.it.depth,
        ...railsOf(l.rails),
        gap: gap && { diff: gap.diff, rails: gap.rails },
        diff: l.diff,
        spans: l.it.node.spans,
        lead: lead(l.it.node.spans, l.pad),
        rails: l.rails,
        notes: [],
        kids: l.it.kids.some((k) => !keep || keep(k.id)),
        open: !closed.has(l.it.id),
      });
      gap = undefined;
    }
  }
  return out;
}

/** A node's name: its label, else its whole text. */
export const named = (n: Node) => label(n) || textOf(n.spans).trim();

/** A parsed tree with every node by id, and each node's name. */
export function model(src: string) {
  const tree = parse(src);
  const list = nodes(tree);
  return {
    tree,
    byId: new Map(list),
    names: new Map(list.map(([id, n]) => [id, named(n)])),
    order: list.map(([id]) => id),
  };
}
export type TreeModel = ReturnType<typeof model>;

/** Whether a node's own line, a note or its gap changed. */
export const touched = (n: Node) =>
  !!n.diff || n.notes.some((x) => !!x.diff) || !!n.gap?.diff;

/** The ids above a node, the root first. */
export const ancestors = (id: string) => {
  const parts = id.split(".");
  return parts.slice(1).map((_, i) => parts.slice(0, i + 1).join("."));
};

/** Every code place a node names: on its line and its notes. */
export function places(n: Node) {
  const out: { path: string; line?: number; symbol?: string; text: string }[] =
    [];
  const walk = (list: Span[]) => {
    for (const s of list) {
      if ("spans" in s) {
        walk(s.spans);
      } else if ((s.kind === "coderef" || s.kind === "code") && s.path) {
        out.push({
          path: s.path,
          line: s.line,
          symbol: s.symbol,
          text: s.text,
        });
      }
    }
  };
  walk(n.spans);
  for (const note of n.notes) {
    walk(note.spans);
  }
  return out;
}

/** Every wikilink a node's text holds, with what it opens. */
export function links(n: Node) {
  const out: { doc: string; node?: string; display?: string }[] = [];
  const walk = (list: Span[]) => {
    for (const s of list) {
      if ("spans" in s) {
        walk(s.spans);
      } else if (s.kind === "wikilink") {
        out.push({ doc: s.doc, node: s.node, display: s.display });
      }
    }
  };
  walk(n.spans);
  for (const note of n.notes) {
    walk(note.spans);
  }
  return out;
}

type Ref = Extract<Span, { kind: "coderef" }>;
// What code in parentheses or a list of code leaves behind once the code is out: brackets, commas, spaces
const bare = (list: Span[]) =>
  list.every(
    (s) =>
      !("spans" in s) && s.kind !== "wikilink" && /^[\s(),;]*$/.test(s.text)
  );
/** Spans with their trailing spaces cut, into the last span that holds words. */
const trimEnd = (list: Span[]): Span[] => {
  const last = list.at(-1);
  if (!last) {
    return list;
  }
  if ("spans" in last) {
    return [...list.slice(0, -1), { ...last, spans: trimEnd(last.spans) }];
  }
  if (last.kind !== "text") {
    return list;
  }
  const text = last.text.trimEnd();
  return text
    ? [...list.slice(0, -1), { ...last, text }]
    : trimEnd(list.slice(0, -1));
};

/**
 * Spans with their markers taken out, which draw as pills before a line's words, in the order written; a group left with no
 * words goes, and a marker taken out between two spaces leaves one, as the plugin does (mod/view.tsx#unmarked).
 */
export function unmarked(list: Span[], marks: string[] = []) {
  const out: Span[] = [];
  let cut = false;
  for (const s of list) {
    if (s.kind === "marker") {
      marks.push(s.text);
      cut = true;
      continue;
    }
    const prev = out.at(-1);
    const after =
      cut && (!prev || (!("spans" in prev) && /\s$/.test(prev.text)));
    cut = false;
    if ("spans" in s) {
      const inner = unmarked(s.spans, marks).spans;
      if (!inner.every((x) => !("spans" in x) && !x.text.trim())) {
        out.push({ ...s, spans: inner });
      }
      continue;
    }
    const text = after ? s.text.replace(/^\s+/, "") : s.text;
    if (text) {
      out.push({ ...s, text });
    }
  }
  return { marks, spans: out };
}

/** A tree's legend as filters, the markers some line uses, in order; and, a marker picked, the nodes it keeps: its own and those above them. */
export function filtered(m: TreeModel, marker?: string) {
  const used = new Set(m.order.flatMap((id) => markers(m.byId.get(id)!)));
  const hits = marker
    ? m.order.filter((id) => markers(m.byId.get(id)!).includes(marker))
    : [];
  return {
    legend: Object.entries(m.tree.legend)
      .filter(([mk]) => used.has(mk))
      .sort(([a], [b]) => (a < b ? -1 : 1)),
    shown: marker ? new Set([...hits, ...hits.flatMap(ancestors)]) : undefined,
  };
}

/**
 * A node's line read as three parts: its name, up to its leader dots or its first arrow; what it says about it, after them; and the
 * code it names, taken out of both, with the brackets, commas and arrows that only held code. A name that is only code stays code.
 */
export function parts(all: Span[]): {
  name: Span[];
  desc: Span[];
  refs: Ref[];
  marks: string[];
} {
  const { marks, spans } = unmarked(all);
  const strip = (list: Span[], refs: Ref[]): Span[] =>
    list.flatMap((s): Span[] => {
      if (s.kind === "coderef") {
        return (refs.push(s), []);
      }
      if (!("spans" in s)) {
        return [s];
      }
      const inner = strip(s.spans, refs);
      return bare(inner) ? [] : [{ ...s, spans: inner }];
    });
  const cut = spans.findIndex((s) => s.kind === "leader" || s.kind === "arrow");
  const head = cut === -1 ? spans : spans.slice(0, cut);
  const own: Ref[] = [];
  const named = strip(head, own);
  const keep = bare(named);
  const refs = keep ? [] : own;
  // An arrow stays only between words: not first, not last, not after another
  const desc: Span[] = [];
  for (const s of strip(cut === -1 ? [] : spans.slice(cut + 1), refs)) {
    if (s.kind !== "arrow" || (desc.length && desc.at(-1)!.kind !== "arrow")) {
      desc.push(s);
    }
  }
  while (desc.at(-1)?.kind === "arrow") {
    desc.pop();
  }
  const said = trimEnd(desc);
  return {
    name: trimEnd(keep ? head : named),
    desc: bare(said) ? [] : said,
    refs,
    marks,
  };
}

/**
 * A root's name as its title, to its first colon and space, and what it says after it, as a node's words after an arrow: a root
 * line is often a title and a sentence, and on one line only its title sets the tree's width. Undefined with no such colon.
 */
export function titled(
  name: Span[]
): [title: Span[], said: Span[]] | undefined {
  const i = name.findIndex((s) => s.kind === "text" && /: \S/.test(s.text));
  const s = name[i];
  if (s?.kind !== "text") {
    return undefined;
  }
  const at = s.text.search(/: \S/);
  return [
    [...name.slice(0, i), { kind: "text", text: s.text.slice(0, at + 1) }],
    [{ kind: "text", text: s.text.slice(at + 2) }, ...name.slice(i + 1)],
  ];
}

/** The node that stands for its whole flow: a tree's lone root; a tree with several has none. */
export const rootOf = (order: readonly string[]) => {
  const tops = order.filter((id) => !id.includes("."));
  return tops.length === 1 ? tops[0] : undefined;
};

/** The links a node lists: the root's, its whole flow's; any other node's, its own line's, none of the nodes under it. */
export const nodeLinks = <L extends { node: string }>(
  links: readonly L[],
  order: readonly string[],
  id: string
) => (id === rootOf(order) ? [...links] : links.filter((l) => l.node === id));
