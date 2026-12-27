import { drawSteps, merge, treeSteps } from "./diff";
import { blocks } from "./fences";
import { pairsOf } from "./pairs";
import { isTree, parse } from "./parse";
import type { Diff, Node } from "./parse";
import { bare, spans, textOf } from "./spans";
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
  /** Each removed node that is an added one too, renamed, reworded or moved, with that one, by their ids in the diff tree (`pairsOf`); left out when none is. */
  pairs?: [was: string, now: string][];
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

/** A node's name, which its section's heading gives: its words before its leader dots, an arrow or a cross-link, without its step number, markers, asides or the code of its part; each stretch of it `as` it's written. */
export function label(n: Node, as = (s: Span) => textOf([s])): string {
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
            : as(s)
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

/** Markdown's lines by their words alone (`bare`); in a fenced block each as written, where a backtick or a `#` is the code's own. */
export const bareLines = (
  lines: readonly string[],
  words = (l: string) => bare(spans(l))
): string[] =>
  (lines.length ? blocks(lines.join("\n")) : []).flatMap((b) =>
    b.source.split("\n").map((l) => (b.code === undefined ? words(l) : l))
  );

const spaced = (heading: string) => heading.replaceAll(/\s+/g, " ");

/** The first node each heading names in a version of a diff tree, by its label, and the root by none: the lines `skip` marks are the other version's. */
function byHeading(all: readonly [string, Node][], skip: Diff) {
  const out = new Map<string, string>();
  for (const [id, n] of all) {
    const name = n.diff === skip ? "" : label(n);
    if (name && !out.has(name)) {
      out.set(name, id);
    }
  }
  const root = all.find(([id, n]) => n.diff !== skip && !id.includes("."));
  return root ? out.set("", root[0]) : out;
}

/**
 * Two versions of a tree doc (undefined where there is none): the tree as Diff draws it; which of its removed nodes are added ones too
 * (`pairsOf`); and each section, added, removed, changed or the same, with its node in the diff tree. Sections pair by heading, and one
 * whose node got another name goes on under that one. One of the version after finds its node among the lines not removed, a removed one
 * among the lines not added.
 * A new title, or other names for the markers, no node's line says: they go before the root's words, so a reader is shown them, and
 * that must-read went.
 */
export function docDiff(
  before: TreeDoc | undefined,
  after: TreeDoc | undefined
): DocDiff {
  const [old, now] = [parse(before?.tree ?? ""), parse(after?.tree ?? "")];
  const steps = treeSteps(old, now);
  const tree = drawSteps(steps);
  const made: Node[] = [];
  const all = nodes(parse(tree, made));
  const byId = new Map(all);
  const paired =
    before && after
      ? pairsOf(steps, { tree: old, doc: before }, { tree: now, doc: after })
      : [];
  const pairs: [string, string][] = [];
  if (paired.length) {
    // Each line of a node is one of the diff tree's, in the same order
    const idOf = new Map(all.map(([id, n]) => [n, id]));
    const at = new Map(
      steps
        .flatMap((s) => (s.b ?? s.a).node ?? [])
        .map((n, i) => [n, idOf.get(made[i]!)!])
    );
    for (const [w, n] of paired) {
      const [was, is] = [at.get(w), at.get(n)];
      // A tree whose first line is a branch has a root with no line of its own
      if (was !== undefined && is !== undefined) {
        pairs.push([was, is]);
      }
    }
  }

  const head =
    before && after
      ? [
          ...(before.title === after.title
            ? []
            : [`-# ${before.title}`, `+# ${after.title}`]),
          ...tree.split("\n").filter((l) => LEGEND.test(l)),
        ]
      : [];
  const some = head.length || before?.sections.length || after?.sections.length;
  const [here, there] = (["-", "+"] as const).map((skip) =>
    byHeading(some ? all : [], skip)
  ) as [Map<string, string>, Map<string, string>];
  const to = new Map(pairs);
  const heads = new Set(after?.sections.map((s) => spaced(s.heading)));
  /** What a heading before the change is after it: its node's new name, where the doc has a section by that. */
  const headings = new Map(
    before?.sections.map(({ heading }) => {
      const id = to.get(there.get(spaced(heading)) ?? "");
      const name = heading && id !== undefined ? label(byId.get(id)!) : "";
      return [
        heading,
        heads.has(name) && here.get(name) === id ? name : spaced(heading),
      ];
    })
  );
  const sections: SectionChange[] = merge(
    before?.sections ?? [],
    after?.sections ?? [],
    (x, y) => headings.get(x.heading) === spaced(y.heading)
  ).map((s) => {
    const lines = merge(
      s.a?.body.split("\n") ?? [],
      s.b?.body.split("\n") ?? [],
      (x, y) => x === y
    ).map((l) => `${l.op}${l.b ?? l.a}`);
    const node = (s.op === "-" ? there : here).get(
      spaced((s.b ?? s.a).heading)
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
  if (head.length) {
    const own = sections[0]?.heading === "" ? sections.shift()!.lines : [];
    const node = here.get("");
    sections.unshift({
      heading: "",
      ...(node && { node }),
      change: "~",
      lines: [...head, ...(own.length ? [" ", ...own] : [])],
    });
  }
  return { tree, sections, ...(pairs.length > 0 && { pairs }) };
}
