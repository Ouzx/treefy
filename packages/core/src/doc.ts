import { diff, merge } from "./diff";
import { blocks } from "./fences";
import { isTree, parse } from "./parse";
import type { Diff, Node } from "./parse";
import { textOf } from "./spans";
import type { Span } from "./spans";
import { nodes } from "./view";

/** A Markdown file whose first block after its title is a tree; a section under it for each node that needs more words. */
export interface TreeDoc {
  /** The title's words, without the `#`. */
  title: string;
  /** The tree's fenced block, fence lines included. */
  tree: string;
  sections: Section[];
}

/** The words under a `## ` heading, up to the next one; the heading names a node by its label. Words between the tree and the first heading have the heading '' and belong to the root. */
export interface Section {
  heading: string;
  body: string;
}

/** A section in a doc diff: its node's id in the diff tree, whether it was added, removed or changed, and its lines, each led by ' ', '+' or '-'. */
export interface SectionChange {
  heading: string;
  node?: string;
  change?: Diff | "~";
  lines: string[];
}

/** A tree doc's change: its tree as a diff tree, and its sections. */
export interface DocDiff {
  tree: string;
  sections: SectionChange[];
}

const TITLE = /^ {0,3}#[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/;
/** A section's heading line: `## ` and the heading. */
export const HEADING = /^ {0,3}##[ \t]+(.+?)(?:[ \t]+#+)?[ \t]*$/;

/** The lines of a text, without the blank lines at either end. */
const trim = (lines: string[]) =>
  lines
    .join("\n")
    .replace(/^(?:[ \t]*\n)+/, "")
    .trimEnd();

/** A Markdown text as a tree doc, or undefined when its first block after its title is not a tree. */
export function treeDoc(md: string): TreeDoc | undefined {
  const [head, tree, ...rest] = blocks(md);
  const lines =
    head?.code === undefined
      ? (head?.source.split("\n").filter((l) => l.trim()) ?? [])
      : [];
  const title = lines.length === 1 ? TITLE.exec(lines[0]!) : null;
  if (!title || tree?.code === undefined || !isTree(tree.code)) {
    return undefined;
  }
  const sections: Section[] = [];
  let heading = "";
  let body: string[] = [];
  const close = () => {
    if (heading || trim(body)) {
      sections.push({ heading, body: trim(body) });
    }
  };
  for (const block of rest) {
    if (block.code !== undefined) {
      body.push(block.source);
      continue;
    }
    for (const line of block.source.split("\n")) {
      const h = HEADING.exec(line);
      if (h) {
        close();
        heading = h[1]!;
        body = [];
      } else {
        body.push(line);
      }
    }
  }
  close();
  return { title: title[1]!, tree: tree.code, sections };
}

/** A node's name, which its section's heading gives: its words before its leader dots, an arrow or a cross-link, without its step number, markers, asides or the code of its part. */
export function label(n: Node): string {
  const cut = n.spans.findIndex(
    (s) => s.kind === "leader" || s.kind === "arrow" || s.kind === "xref"
  );
  const words = (list: Span[]): string =>
    list
      .map((s) =>
        s.kind === "aside" ||
        s.kind === "step" ||
        s.kind === "option" ||
        s.kind === "marker" ||
        s.kind === "part"
          ? ""
          : "spans" in s
            ? words(s.spans)
            : textOf([s])
      )
      .join("");
  return words(cut === -1 ? n.spans : n.spans.slice(0, cut))
    .replaceAll(/\s+/g, " ")
    .trim();
}

/** A changed legend's line in a diff tree. */
const LEGEND = /^[-+]Legend: [①-⑳]/;
/** A section's lines, without the title and the legend `docDiff` puts before the root's words: they're read with those, and are none of a flow's. */
export const wordsIn = ({ heading, lines }: SectionChange) =>
  heading ? lines : lines.filter((l) => !/^[-+]# /.test(l) && !LEGEND.test(l));

/**
 * Two versions of a tree doc (undefined where there is none): the tree as Diff draws it, and each section,
 * paired by heading, added, removed, changed or the same, with its node in the diff tree: a section of the
 * version after finds its node among the lines not removed, a removed section among the lines not added.
 * A new title, or other names for the markers, no node's line says: they go before the root's words, so a reader is shown them, and
 * that must-read went.
 */
export function docDiff(
  before: TreeDoc | undefined,
  after: TreeDoc | undefined
): DocDiff {
  const tree = diff(parse(before?.tree ?? ""), parse(after?.tree ?? ""));
  const all = nodes(parse(tree));
  const find = (heading: string, skip: Diff) =>
    all.find(
      ([id, n]) =>
        n.diff !== skip &&
        (heading
          ? label(n) === heading.replaceAll(/\s+/g, " ")
          : !id.includes("."))
    )?.[0];
  const sections: SectionChange[] = merge(
    before?.sections ?? [],
    after?.sections ?? [],
    (x, y) => x.heading === y.heading
  ).map((s) => {
    const lines = merge(
      s.a?.body.split("\n") ?? [],
      s.b?.body.split("\n") ?? [],
      (x, y) => x === y
    ).map((l) => `${l.op}${l.b ?? l.a}`);
    const node = find(
      s.op === "-" ? s.a.heading : s.b.heading,
      s.op === "-" ? "+" : "-"
    );
    const change =
      s.op === " " ? (lines.some((l) => l[0] !== " ") ? "~" : undefined) : s.op;
    return {
      heading: (s.b ?? s.a).heading,
      ...(node && { node }),
      ...(change && { change }),
      lines,
    };
  });
  const head =
    before && after
      ? [
          ...(before.title === after.title
            ? []
            : [`-# ${before.title}`, `+# ${after.title}`]),
          ...tree.split("\n").filter((l) => LEGEND.test(l)),
        ]
      : [];
  if (head.length) {
    const own = sections[0]?.heading === "" ? sections.shift()!.lines : [];
    const node = find("", "-");
    sections.unshift({
      heading: "",
      ...(node && { node }),
      change: "~",
      lines: [...head, ...(own.length ? [" ", ...own] : [])],
    });
  }
  return { tree, sections };
}
