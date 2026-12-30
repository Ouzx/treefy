import { label, wordsIn } from "../doc";
import type { TreeDoc } from "../doc";
import { blocks } from "../fences";
import { parse } from "../parse";
import type { Diff, Node } from "../parse";
import { spans, textOf } from "../spans";
import type { Span } from "../spans";
import { nodes } from "../view";
import type { DocChange } from "./types";

/** A code reference, a part's words or a wikilink on a node, and the versions it is on: '+' after the change, '-' before it. */
export type Ref = {
  text: string;
  path?: string;
  line?: number;
  symbol?: string;
  part?: string;
  doc?: string;
  node?: string;
  /** In the node's section, not on its line or in a note. */
  section?: true;
  sides: Diff[];
};

/** The references in a list of spans. */
const refsIn = (list: Span[], sides: Diff[]): Ref[] =>
  list.flatMap((s): Ref[] => {
    if ("spans" in s) {
      return refsIn(s.spans, sides);
    }
    if (s.kind === "wikilink") {
      return [
        { text: s.text, doc: s.doc, ...(s.node && { node: s.node }), sides },
      ];
    }
    if (s.kind === "part") {
      return [{ text: s.text, part: s.words, sides }];
    }
    if ((s.kind === "code" || s.kind === "coderef") && s.path) {
      return [
        {
          text: s.text,
          path: s.path,
          ...(s.line && { line: s.line }),
          ...(s.symbol && { symbol: s.symbol }),
          sides,
        },
      ];
    }
    return [];
  });

/** What a line that names anything holds: a file's extension, a link or a part's sign. Most lines hold none, and are read no further. */
const MAY = /\.[A-Za-z]|\[\[|#`/;
/** The references in a section's words, outside its fenced blocks. */
const refsOf = (body: string, sides: Diff[]) =>
  blocks(body).flatMap((b) =>
    b.code === undefined
      ? b.source
          .split("\n")
          .flatMap((line) => (MAY.test(line) ? refsIn(spans(line), sides) : []))
      : []
  );

/**
 * The code places a doc's sections name, by their paths as written, each time one does: what `walk` finds in them, with no diff made. A
 * section no node holds names none.
 */
export function namedIn(
  { sections }: Pick<TreeDoc, "sections">,
  all: readonly [string, Node][]
): string[] {
  const labels = new Set(sections.length ? all.map(([, n]) => label(n)) : []);
  return sections
    .filter((s) => !s.heading || labels.has(s.heading.replaceAll(/\s+/g, " ")))
    .flatMap((s) => refsOf(s.body, ["+"]).flatMap((r) => r.path ?? []));
}

const SIDES = (d?: Diff): Diff[] => (d ? [d] : ["+", "-"]);

/** A doc's diff tree, walked: its nodes, by id, and each node's references; `tree` is it as read, where the caller has it. */
export function walk(doc: DocChange, tree = parse(doc.tree)) {
  const all = nodes(tree);
  const refs = new Map<string, Ref[]>();
  for (const [id, n] of all) {
    refs.set(id, [
      ...refsIn(n.spans, SIDES(n.diff)),
      ...n.notes.flatMap((x) => refsIn(x.spans, SIDES(x.diff ?? n.diff))),
    ]);
  }
  for (const s of doc.sections) {
    if (!s.node) {
      continue;
    }
    const version = (skip: string) =>
      wordsIn(s)
        .filter((l) => l[0] !== skip)
        .map((l) => l.slice(1))
        .join("\n");
    const now = refsOf(version("-"), ["+"]);
    // The words of one the change left alone are read once, for both
    const was = s.change
      ? refsOf(version("+"), ["-"])
      : now.map((r) => ({ ...r, sides: ["-"] satisfies Diff[] }));
    refs
      .get(s.node)!
      .push(...[...now, ...was].map((r) => ({ ...r, section: true as const })));
  }
  return { doc, tree, all, byId: new Map(all), refs };
}

export const name = (n: Node) => label(n) || textOf(n.spans);

/** The ids of the nodes above one, nearest first. */
export const up = (id: string) =>
  id
    .split(".")
    .slice(0, -1)
    .map((_, i, parts) => parts.slice(0, i + 1).join("."))
    .reverse();
