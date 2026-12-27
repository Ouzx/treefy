import { bareLines } from "./doc";
import type { DocDiff, SectionChange } from "./doc";
import { parse } from "./parse";
import type { Diff, Node, Tree } from "./parse";
import { bare, textOf } from "./spans";
import { nodes } from "./view";
import { grouped } from "./works";

// What a changed node says before the change and after it, and whether that is the same (ADR-169)

/**
 * Reads what a changed node says before the change and after it, its line, its notes and its section, by their words alone (`bare`),
 * from its id on either line. None for one that is only in one of the two, or in another place: under another node, or with one the change
 * leaves alone between its lines; nor for one written as it was. `linesOf`, which of a section's lines are its.
 */
export function saidIn(
  doc: Pick<DocDiff, "pairs" | "sections">,
  all: readonly [string, Node][],
  linesOf: (s: SectionChange) => string[] = (s) => s.lines
) {
  const byId = new Map(all);
  const now = new Map(doc.pairs);
  const was = new Map(doc.pairs?.map(([before, after]) => [after, before]));
  const sections = grouped(doc.sections, (s) => s.node ?? "");
  /** Two lines written alike are apart by their place alone. */
  const moved = (before: string, after: string) => {
    const [a, b] = [before, after].map((id) => textOf(byId.get(id)!.spans));
    const [from = "", to] = [before, after].map((id) =>
      id.slice(0, Math.max(0, id.lastIndexOf(".")))
    );
    if (a === b || from !== to) {
      return a === b || now.get(from) !== to;
    }
    const at = [before, after]
      .map((id) => Number(id.slice(id.lastIndexOf(".") + 1)))
      .sort((a, b) => a - b);
    return !!byId
      .get(from)
      ?.children.slice(...at)
      .some((k) => !k.diff);
  };
  return (id: string): { was: string; now: string } | undefined => {
    const { diff } = byId.get(id)!;
    const before = diff === "-" ? id : diff ? was.get(id) : id;
    const after = diff === "-" ? now.get(id) : id;
    if (
      before === undefined ||
      after === undefined ||
      (before !== after && moved(before, after))
    ) {
      return undefined;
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
      return {
        written: [...lines.map(textOf), ...said.flat()].join("\n"),
        words: [
          ...lines.map(bare),
          ...said.flatMap((list) => bareLines(list)),
        ].join("\n"),
      };
    };
    const [x, y] = [of("-"), of("+")];
    return x.written === y.written ? undefined : { was: x.words, now: y.words };
  };
}

const chipsBy = new WeakMap<object, ReadonlySet<string>>();
/**
 * The nodes of a doc whose chips alone changed, by their ids on either line: a word became a chip or code, or stopped being one, and
 * nothing else of them is another, not a mark, a word or their place. Their reader knows what they say, so they're one thing to check
 * together (`chipsIn`), and none of them a change of words (`wordMarks`).
 */
export function onlyChips(
  doc: Pick<DocDiff, "tree" | "pairs" | "sections">,
  tree?: Tree
): ReadonlySet<string> {
  let out = chipsBy.get(doc);
  if (!out) {
    const all = nodes(tree ?? parse(doc.tree));
    const said = saidIn(doc, all);
    const changed = new Set(
      doc.sections.flatMap((s) => (s.change && s.node ? [s.node] : []))
    );
    out = new Set(
      all.flatMap(([id, n]) => {
        const two =
          n.diff || n.notes.some((x) => x.diff) || changed.has(id)
            ? said(id)
            : undefined;
        return two && two.was === two.now ? [id] : [];
      })
    );
    chipsBy.set(doc, out);
  }
  return out;
}
