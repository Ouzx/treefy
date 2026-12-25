import {
  hueOf,
  label,
  markers,
  mustRead,
  nodes,
  parse,
  textOf,
} from "@treefy/core";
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

/**
 * A node and its notes, drawn as one block: where it sits (its depth, the lines of the nodes above that pass it, whether it is the
 * last of its siblings), its line and notes.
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
  /** A blank or rails-only line before it. */
  gap: boolean;
  diff?: Diff;
  spans: Span[];
  notes: { spans: Span[]; diff?: Diff }[];
  /** The hue of the nearest step or option at or above it: its dot's. */
  hue?: string;
  /** Whether it has children, and whether they show. */
  kids: boolean;
  open: boolean;
}

/** A tree as blocks to draw, closed nodes folded and only the nodes `keep` keeps. */
export function groups(
  tree: Tree,
  closed: ReadonlySet<string> = new Set(),
  keep: (id: string) => boolean = () => true
): Group[] {
  const out: Group[] = [];
  const add = (it: Item, guides: boolean[], last?: boolean, above?: string) => {
    const { id, node, depth } = it;
    const kids = it.kids.filter((k) => keep(k.id));
    const hue = hueOf(node.spans[0]) ?? above;
    const open = !closed.has(id);
    // A bare root, a tree whose first line is a branch, draws only what's under it
    const bare = depth === 0 && !node.spans.length;
    if (!bare) {
      out.push({
        id,
        ...(hue && { hue }),
        name: named(node),
        depth,
        guides,
        last,
        gap: !!node.gap,
        diff: node.diff,
        spans: node.spans,
        notes: node.notes,
        kids: kids.length > 0,
        open,
      });
    }
    if (open || bare) {
      const below = last === undefined ? guides : [...guides, !last];
      kids.forEach((k, i) => add(k, below, i === kids.length - 1, hue));
    }
  };
  tree.roots.forEach((n, i) => {
    if (keep(`${i}`)) {
      add(item(n, `${i}`, 0), []);
    }
  });
  return out;
}

/** Whether a marker is the one its tree's legend names must read, as the core reads it (packages/core/src/view.ts#mustRead). */
export const isMust = (mark: string, legend: Record<string, string>) =>
  legend[mark] !== undefined &&
  mustRead({
    legend: { [mark]: legend[mark] },
    roots: [
      { spans: [{ kind: "marker", text: mark }], notes: [], children: [] },
    ],
  }).size > 0;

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

/** Whether a node's own line or a note of it changed; a blank line before it says nothing. */
export const touched = (n: Node) => !!n.diff || n.notes.some((x) => !!x.diff);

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
