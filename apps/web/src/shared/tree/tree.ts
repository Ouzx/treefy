import { lines, textOf } from "@treefy/core";
import type { Diff, Span } from "@treefy/core";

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
  /** Its words as the drawn style shows them: its step, its name, what it says, and the code it names. */
  step?: string;
  name: Span[];
  desc: Span[];
  refs: Extract<Span, { kind: "coderef" }>[];
  /** Its name as plain text, for labels. */
  label: string;
}

type Ref = Extract<Span, { kind: "coderef" }>;

/** Spans with the code references taken out, into `refs`; a group left with nothing but brackets and spaces goes too. */
const strip = (list: Span[], refs: Ref[]): Span[] =>
  list.flatMap((s): Span[] => {
    if (s.kind === "coderef") {
      return (refs.push(s), []);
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
  const step =
    first?.kind === "step" ? first.text.replace(/\.$/u, "") : undefined;
  const rest = step ? spans.slice(1) : spans;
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
    refs,
    step,
  };
};

/** The nodes of a tree written in the treefy format (a `diff` fence marks what changed), in order. */
export const rows = (src: string): Row[] => {
  const out: Row[] = [];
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
      rails: line.rails,
      spans: line.spans,
    });
  }
  for (const [i, row] of out.entries()) {
    row.kids = (out[i + 1]?.depth ?? -1) > row.depth;
  }
  return out;
};
