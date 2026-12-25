import { chipOf, codeOf, lines, mustRead, parse, textOf } from "@treefy/core";
import type { Diff, Node, Span } from "@treefy/core";

/** Your agent's call on a place, as a pre-review makes it: ✗ wrong, ? worth a look, ✓ fine to skim (CallMark.astro). */
export type Call = "✗" | "?" | "✓";

/** A call as a mark draws it: the call, and what its tooltip says. */
export interface CallSaid {
  call: Call;
  title: string;
}

/**
 * A tree's node as treefy's web app draws it (apps/local/app/shared/tree.ts#groups), read by treefy's own core: the page's trees are
 * written as plain-text trees in the treefy format, and drawn on the server with lines and dots.
 */
export interface Row {
  /** Its index among the tree's nodes, the root first: the id the demos link nodes by. */
  id: number;
  depth: number;
  /** For each column left of its own connector: whether a line of a node above passes there. */
  guides: boolean[];
  /** The last of its siblings, where its parent's line ends; undefined for the root. */
  last?: boolean;
  /** Whether the node under it is its child. */
  kids: boolean;
  diff?: Diff;
  /** Its rails as the doc writes them, for the text style. */
  rails: string;
  /** Its words as the doc writes them, for the text style. */
  spans: Span[];
  /** Its words as the drawn style shows them: its step or option, its name, what it says, and the code it names. */
  step?: string;
  /** Its option's letter, A to H, as a decision lays its choices out. */
  option?: string;
  name: Span[];
  desc: Span[];
  refs: Extract<Span, { kind: "coderef" }>[];
  /** Its name as plain text, for labels. */
  label: string;
  /** Under a marker the legend names must read, its own or a node's above it. */
  must: boolean;
}

type Ref = Extract<Span, { kind: "coderef" }>;

/** Spans with the code references taken out, into `refs`, and the words of a part of the code; a group left with nothing but brackets and spaces goes too. */
const strip = (list: Span[], refs: Ref[]): Span[] =>
  list.flatMap((s): Span[] => {
    if (s.kind === "coderef") {
      return (refs.push(s), []);
    }
    if (s.kind === "part") {
      return [];
    }
    if (!("spans" in s)) {
      return [s];
    }
    const inner = strip(s.spans, refs);
    return inner.every((x) => !("spans" in x) && /^[\s(),;]*$/u.test(x.text))
      ? []
      : [{ ...s, spans: inner }];
  });

/** Trailing spaces cut from the last span that holds words. */
const trimEnd = (list: Span[]): Span[] => {
  const last = list.at(-1);
  if (!last || "spans" in last) {
    return list;
  }
  const text = last.text.trimEnd();
  return text
    ? [...list.slice(0, -1), { ...last, text } as Span]
    : trimEnd(list.slice(0, -1));
};

/** A line read as the app's modern tree reads it (lib/tree.ts#parts): its name up to the first arrow, then what it says. */
const split = (spans: Span[]) => {
  const refs: Ref[] = [];
  const [first] = spans;
  const lead =
    first?.kind === "step" || first?.kind === "option"
      ? first.text.replace(/\.$/u, "")
      : undefined;
  const rest = lead ? spans.slice(1) : spans;
  const cut = rest.findIndex((s) => s.kind === "arrow" || s.kind === "leader");
  const head = strip(cut === -1 ? rest : rest.slice(0, cut), refs);
  const tail = strip(cut === -1 ? [] : rest.slice(cut + 1), refs);
  const name = trimEnd(head).map((s, i) =>
    i === 0 && !("spans" in s)
      ? ({ ...s, text: s.text.trimStart() } as Span)
      : s
  );
  // An arrow stays only between words: not first, not last, not after another
  const kept: Span[] = [];
  for (const s of tail) {
    if (
      s.kind !== "arrow" ||
      (kept.length > 0 && kept.at(-1)?.kind !== "arrow")
    ) {
      kept.push(s);
    }
  }
  while (kept.at(-1)?.kind === "arrow") {
    kept.pop();
  }
  const desc = trimEnd(kept);
  return {
    desc: desc.every((s) => !("spans" in s) && !s.text.trim()) ? [] : desc,
    name,
    option: first?.kind === "option" ? lead : undefined,
    refs,
    step: first?.kind === "step" ? lead : undefined,
  };
};

/** Whether each node is must-read (the core's `mustRead`), in the order of a plain tree's nodes, as `rows` lists them. */
const mustOf = (src: string): boolean[] => {
  const tree = parse(src);
  const must = mustRead(tree);
  const out: boolean[] = [];
  const walk = (node: Node, id: string) => {
    out.push(must.has(id));
    for (const [i, child] of node.children.entries()) {
      walk(child, `${id}.${i}`);
    }
  };
  for (const [i, root] of tree.roots.entries()) {
    walk(root, String(i));
  }
  return out;
};

/** The nodes of a tree written in the treefy format (a `diff` fence marks what changed), in order. */
export const rows = (src: string): Row[] => {
  const out: Row[] = [];
  const must = mustOf(src.trim());
  for (const line of lines(src.trim())) {
    if (line.kind !== "root" && line.kind !== "node") {
      continue;
    }
    const cols = line.rails.match(/.{4}/gu) ?? [];
    const own = cols.at(-1);
    const words = split(line.spans);
    out.push({
      ...words,
      depth: cols.length,
      diff: line.diff,
      guides: cols.slice(0, -1).map((c) => c.startsWith("│")),
      id: out.length,
      kids: false,
      label: textOf(words.name).trim(),
      last: own === undefined ? undefined : own.startsWith("└"),
      must: must[out.length] ?? false,
      rails: line.rails,
      spans: line.spans,
    });
  }
  for (const [i, row] of out.entries()) {
    row.kids = (out[i + 1]?.depth ?? -1) > row.depth;
  }
  return out;
};

const escape = (text: string) =>
  text.replaceAll(
    /[&<>"]/gu,
    (sign) =>
      ({ '"': "&quot;", "&": "&amp;", "<": "&lt;", ">": "&gt;" })[sign] ?? sign
  );
const PARTS = { gap: "s-as", method: "s-method", param: "s-param", path: "" };
/**
 * A chip as HTML, as the app draws it (apps/local/app/shared/chips.ts), by the sheet both share (packages/look/marks.css): in one string, as
 * a line break between its elements would show as a space in it. `code`, a reference to code, drawn as one, with its file as in a reply.
 */
export const chipHtml = (text: string, code: boolean | "file" = false) => {
  const { is, lead, parts, says, tail } = code
    ? codeOf(text, code === "file")
    : chipOf(text);
  const part = (words: string, name = "", more = "") =>
    name && words.trim()
      ? `<span class="${name}"${more}>${escape(words)}</span>`
      : escape(words);
  const value = parts.map((x) =>
    part(
      x.text,
      x.is && PARTS[x.is],
      x.is === "method" ? ` data-is="${x.text}"` : ""
    )
  );
  const route = parts.some((x) => x.is) ? " s-http" : "";
  return `<span class="s-chip${route}" data-is="${is}" title="${escape(says)}">${part(lead, "s-as")}${value.join("")}${part(tail, "s-as")}</span>`;
};
