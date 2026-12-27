import { bareLines } from "./doc";
import type { DocDiff, SectionChange } from "./doc";
import { parse } from "./parse";
import type { Diff, Node, Tree } from "./parse";
import { bare, chipOf, spans, textOf } from "./spans";
import type { Span } from "./spans";
import { nodes } from "./view";
import { grouped } from "./works";

// Whether a changed node says the same before the change and after it, and where it was (ADR-169)

/** Words with each link by its place alone: the same before and after what the links name got another name. */
const linkless = (words: string) =>
  words.replaceAll(/\[\[[^[\]\n]+\]\]/g, "[[]]");

/**
 * Reads lines by their words alone (`bare`), and keeps what `bare` takes off them that says something of its own, by its line and its
 * place in it: a marker, a link to a tree doc, and of what kind a chip is.
 */
function reader(as: (words: string) => string) {
  const signs = new Map<string, string>();
  let line = 0;
  const read = (list: Span[]) => {
    line++;
    let words = "";
    const add = (s: Span) => {
      if ("spans" in s) {
        s.spans.forEach(add);
        return;
      }
      if (s.kind === "chip" || s.kind === "marker" || s.kind === "wikilink") {
        const sign = s.kind === "chip" ? chipOf(s.text).is : s.kind;
        signs.set(`${line} ${words.length}`, sign);
      }
      words += as(bare([s]));
    };
    list.forEach(add);
    return words;
  };
  return { read, signs };
}
type Signs = ReturnType<typeof reader>["signs"];
/** Whether two versions of the same words have the same signs: a word may become a chip or stop being one, but no chip is of another kind, and no marker or link comes or goes. */
const alike = (a: Signs, b: Signs) =>
  [...a.keys(), ...b.keys()].every((at) => {
    const [x, y] = [a.get(at), b.get(at)];
    const one = x ?? y;
    return x === y || (!(x && y) && one !== "marker" && one !== "wikilink");
  });

/**
 * Tells of a changed node, by its id on either line, whether it says the same before the change and after it: its line, its notes and its
 * section, by their words alone, with the same markers, links and kinds of chips. Never of one that is only in one of the two, or not where
 * it was (`DocDiff.moved`), nor of one written as it was. `linesOf`, which of a section's lines are its; `renames`, where a link says the
 * same by another name.
 */
export function saidIn(
  doc: Pick<DocDiff, "pairs" | "moved" | "sections">,
  all: readonly [string, Node][],
  linesOf: (s: SectionChange) => string[] = (s) => s.lines,
  renames = false
) {
  const byId = new Map(all);
  const now = new Map(doc.pairs);
  const was = new Map(doc.pairs?.map(([before, after]) => [after, before]));
  const moved = new Set(doc.moved);
  const sections = grouped(doc.sections, (s) => s.node ?? "");
  const as = renames ? linkless : (words: string) => words;
  return (id: string): boolean => {
    const { diff } = byId.get(id)!;
    const before = diff === "-" ? id : diff ? was.get(id) : id;
    const after = diff === "-" ? now.get(id) : id;
    if (before === undefined || after === undefined || moved.has(after)) {
      return false;
    }
    const [a, b] = [byId.get(before)!, byId.get(after)!];
    const of = (side: Diff) => {
      const lines = [
        (side === "+" ? b : a).spans,
        // Those the change leaves alone hang under the line after it
        ...(a === b
          ? b.notes.filter((x) => (x.diff ?? side) === side)
          : [...a.notes, ...b.notes].filter((x) => x.diff === side)
        ).map((x) => x.spans),
      ];
      const said = [...new Set([before, after])]
        .flatMap((x) => sections.get(x) ?? [])
        .map((s) =>
          linesOf(s).flatMap((l) =>
            l[0] === " " || l[0] === side ? [l.slice(1)] : []
          )
        );
      const { read, signs } = reader(as);
      return {
        written: [...lines.map(textOf), ...said.flat()].join("\n"),
        words: [
          ...lines.map(read),
          ...said.flatMap((list) => bareLines(list, (l) => read(spans(l)))),
        ]
          .map(as)
          .join("\n"),
        signs,
      };
    };
    const [x, y] = [of("-"), of("+")];
    return (
      x.written !== y.written && x.words === y.words && alike(x.signs, y.signs)
    );
  };
}

const chipsBy = new WeakMap<object, ReadonlySet<string>>();
/**
 * The nodes of a doc whose chips alone changed, by their ids on either line: a word became a chip or code, or stopped being one, and
 * nothing else of them is another, not a mark, a word or their place. Their reader knows what they say, so they're one thing to check
 * together (`chipsIn`), and none of them a change of words (`wordMarks`).
 */
export function onlyChips(
  doc: Pick<DocDiff, "tree" | "pairs" | "moved" | "sections">,
  tree?: Tree
): ReadonlySet<string> {
  let out = chipsBy.get(doc);
  if (!out) {
    const all = nodes(tree ?? parse(doc.tree));
    const same = saidIn(doc, all);
    const changed = new Set(
      doc.sections.flatMap((s) => (s.change && s.node ? [s.node] : []))
    );
    out = new Set(
      all.flatMap(([id, n]) =>
        (n.diff || n.notes.some((x) => x.diff) || changed.has(id)) && same(id)
          ? [id]
          : []
      )
    );
    chipsBy.set(doc, out);
  }
  return out;
}
