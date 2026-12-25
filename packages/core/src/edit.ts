import { HEADING, label, treeDoc } from "./doc";
import { blocks, opener } from "./fences";
import type { Wikilink } from "./links";
import { isTree, parse, treesIn } from "./parse";
import { spans, textOf } from "./spans";
import type { Span } from "./spans";
import { tidy } from "./tidy";
import { nodes } from "./view";

// What treefy's doc verbs write: a tree doc changed in one place, the rest of it byte for byte. A format error refuses, writing nothing.

const LINE = /\r\n?|\n/;

/** Where each line of a text starts, as blocks counts lines. */
const starts = (md: string) => [
  0,
  ...[...md.matchAll(/\r\n?|\n/g)].map((m) => m.index + m[0].length),
];

/** A text's lines joined by a doc's own line ending. */
const lined = (text: string, eol: string) => text.split(LINE).join(eol);

/** Whether a fence line opens a diff tree, whose lines say what changed. */
const diffFence = (line: string) =>
  opener(line)?.info.split(/\s/)[0] === "diff";

/** The one tree a text holds, fenced or plain, as Tidy draws it; none, more than one, or a diff tree is refused. */
function oneTree(text: string) {
  const trees = treesIn(text);
  if (!trees.length) {
    throw new Error(
      "no tree given: a tree's lines start with ├── or └──, fenced or not"
    );
  }
  if (trees.length > 1) {
    throw new Error(`${trees.length} trees given: give one`);
  }
  if (diffFence(trees[0]!.split(LINE)[0]!)) {
    throw new Error("a diff tree given: write the tree as it should read");
  }
  return tidy(parse(trees[0]!));
}

/** A text as a tree doc, refused when it isn't one. */
export function docOf(md: string) {
  const doc = treeDoc(md);
  if (!doc) {
    throw new Error(
      'not a tree doc: it starts with a "# <title>" line, then its tree in a fence'
    );
  }
  return doc;
}

/** Each `## ` heading after a tree doc's tree, outside fenced blocks: its words and its line. */
function headings(md: string) {
  const out: { heading: string; line: number }[] = [];
  let line = 0;
  for (const [i, b] of blocks(md).entries()) {
    const lines = b.source.split("\n");
    for (const [j, l] of lines.entries()) {
      const h = i > 1 && b.code === undefined ? HEADING.exec(l) : null;
      if (h) {
        out.push({ heading: h[1]!, line: line + j });
      }
    }
    line += lines.length;
  }
  return out;
}

/** A heading's words, a last # kept by a closing # after it, so it reads back as they are. */
const headed = (words: string) => `${words}${/ #+$/.test(words) ? " #" : ""}`;

/** A title's words, trimmed; refused unless they're one line. */
function titled(title: string) {
  if (!title.trim() || LINE.test(title)) {
    throw new Error("the title is one line of words");
  }
  return headed(title.trim());
}

/** A new tree doc: `# <title>`, then the tree in a `tree` fence, as Tidy draws it. */
export function newDoc(title: string, tree: string) {
  return `# ${titled(title)}\n\n\`\`\`tree\n${oneTree(tree)}\`\`\`\n`;
}

/** A tree doc whose title line is `# <title>`; everything else byte for byte. */
export function setTitle(md: string, title: string) {
  docOf(md);
  const words = titled(title);
  const line = blocks(md)[0]!
    .source.split("\n")
    .findIndex((l) => l.trim());
  const at = starts(md)[line]!;
  return `${md.slice(0, at)}# ${words}${md.slice(at + md.split(LINE)[line]!.length)}`;
}

/** A tree doc whose tree block is the given tree, as Tidy draws it, inside the doc's own fence lines; everything else byte for byte. */
export function setTree(md: string, tree: string) {
  docOf(md);
  const drawn = oneTree(tree);
  const [head, block] = blocks(md);
  const open = head!.source.split("\n").length;
  if (diffFence(md.split(LINE)[open]!)) {
    throw new Error("the tree is a diff tree: edit its lines by hand");
  }
  const close = open + block!.source.split("\n").length - 1;
  const at = starts(md);
  const eol = LINE.exec(md)![0];
  // Each line as indented as its fence, which reading it takes off again
  const pad = " ".repeat(opener(md.split(LINE)[open]!)!.indent);
  const body = drawn
    .split("\n")
    .slice(0, -1)
    .map((l) => `${l ? pad : ""}${l}${eol}`)
    .join("");
  return md.slice(0, at[open + 1]) + body + md.slice(at[close]);
}

/** Words for one section, refused when they'd change where the others start: a fence they never close, or a `## ` heading outside one. */
function oneSection(text: string) {
  for (const b of blocks(text)) {
    // A fence never closed stays prose, its opening line in it
    for (const l of b.code === undefined ? b.source.split("\n") : []) {
      if (opener(l)) {
        throw new Error(
          "a code fence in the words is never closed, so it would take in the sections after it"
        );
      }
      const h = HEADING.exec(l);
      if (h) {
        throw new Error(
          `the words hold the heading "## ${h[1]}", which starts a section of its own: write it as ### here, or set that section by its node's label`
        );
      }
    }
  }
}

/**
 * A tree doc whose node, named by its label, has these words as its section, `## <label>`: a section it has keeps its heading line,
 * a new one goes before the first section of a node that comes after it in the tree, else at the end. No words remove the section,
 * one whose heading names no node too; words for a label no node has are refused, and so are words that are more than one section
 * (`oneSection`). Two sections under the label are read as one, so the first takes the words and the others go. No label: the root's
 * words, between the tree and the first section.
 */
export function setSection(md: string, name: string, words: string): string {
  const doc = docOf(md);
  const key = (s: string) => s.replaceAll(/\s+/g, " ").trim();
  const want = key(name);
  const labels = nodes(parse(doc.tree)).map(([, n]) => label(n));
  const mine = labels.indexOf(want);
  const text = words.replace(/^(?:[ \t]*(?:\r\n?|\n))+/, "").trimEnd();
  if (want && text && mine === -1) {
    throw new Error(`no node "${want}" in its tree: treefy nodes lists them`);
  }
  oneSection(text);
  const at = starts(md);
  const eol = LINE.exec(md)?.[0] ?? "\n";
  const heads = headings(md);
  const start = (k: number) =>
    k < heads.length ? at[heads[k]!.line]! : md.length;
  if (!want) {
    // From the line after the tree's closing fence to the first section: a blank line either side of the words
    const [head, block] = blocks(md);
    const from =
      at[head!.source.split("\n").length + block!.source.split("\n").length] ??
      md.length;
    if (!(text || md.slice(from, start(0)).trim())) {
      return md;
    }
    return `${md.slice(0, from).replace(/[\r\n]*$/, eol)}${text ? `${eol}${lined(text, eol)}${eol}` : ""}${heads.length ? eol : ""}${md.slice(start(0))}`;
  }
  const i = heads.findIndex((h) => key(h.heading) === want);
  if (i === -1) {
    if (!text) {
      return md;
    }
    const section = `## ${headed(want)}${eol}${eol}${lined(text, eol)}${eol}`;
    const k = heads.findIndex((h) => labels.indexOf(key(h.heading)) > mine);
    return k === -1
      ? `${md.replace(/[\r\n]*$/, "")}${eol}${eol}${section}`
      : md.slice(0, start(k)) + section + eol + md.slice(start(k));
  }
  const last = i === heads.length - 1;
  const again = heads.findLastIndex((h) => key(h.heading) === want);
  if (!text || again > i) {
    const less =
      again === heads.length - 1
        ? md.slice(0, start(again)).replace(/[\r\n]+$/, eol)
        : md.slice(0, start(again)) + md.slice(start(again + 1));
    return again > i ? setSection(less, name, words) : less;
  }
  const heading = md.split(LINE)[heads[i]!.line]!;
  return `${md.slice(0, start(i))}${heading}${eol}${eol}${lined(text, eol)}${eol}${last ? "" : eol}${md.slice(start(i + 1))}`;
}

/** A tree doc whose tree's legend is these names, `① must read · ② later`, or none; the rest of it as it was. */
export function setLegend(md: string, names: string) {
  const tree = parse(docOf(md).tree);
  const words = names.replace(/^\s*Legend:/, "").trim();
  const { legend } = parse(`Legend: ${words}`);
  if (words && !Object.keys(legend).length) {
    throw new Error(
      'a legend names markers, ① to ⑳: "① must read · ② later"; nothing takes it away'
    );
  }
  return setTree(md, tidy({ ...tree, legend }));
}

/** A tree doc whose section headed by a node's label, each of them where there are more, is headed by its new one, its words as they were. */
export const rehead = (md: string, from: string, to: string) =>
  headings(md)
    .filter((h) => h.heading.replaceAll(/\s+/g, " ").trim() === from)
    .reduce((text, { line }) => {
      const at = starts(text)[line]!;
      return `${text.slice(0, at)}## ${headed(to)}${text.slice(at + text.split(LINE)[line]!.length)}`;
    }, md);

/** What a link is written as in place of its words, by what it names. */
export type Relink = (
  link: Wikilink
) => { doc: string; node?: string } | undefined;

/** Spans with each link `to` names anew written so, the words it shows kept. */
const relinked = (list: Span[], to: Relink): Span[] =>
  list.map((s) => {
    if ("spans" in s) {
      return { ...s, spans: relinked(s.spans, to) };
    }
    const next = s.kind === "wikilink" ? to(s) : undefined;
    if (!next || s.kind !== "wikilink") {
      return s;
    }
    const shown = /\\?\|.*(?=\]\]$)/s.exec(s.text)?.[0] ?? "";
    const text = `[[${next.doc}${next.node ? `#${next.node}` : ""}${shown}]]`;
    const read = spans(text)[0];
    if (read?.kind !== "wikilink" || (read.node ?? "") !== (next.node ?? "")) {
      throw new Error(
        `${s.text} links to it, and no link can name "${next.node ?? next.doc}": leave out [ ] and |`
      );
    }
    return { ...s, text };
  });

/** A Markdown text whose links are written as `to` has them, in its trees and its words, never in code; the rest byte for byte. */
export function relink(md: string, to: Relink) {
  const lines = md.split(LINE);
  const at = starts(md);
  let line = 0;
  const out: string[] = [];
  for (const b of blocks(md)) {
    const n = b.source.split("\n").length;
    const read = b.code === undefined || isTree(b.code);
    for (const l of lines.slice(line, line + n)) {
      out.push(read && l.includes("[[") ? textOf(relinked(spans(l), to)) : l);
    }
    line += n;
  }
  return out
    .map((l, i) => l + md.slice(at[i]! + lines[i]!.length, at[i + 1]))
    .join("");
}

/** A tree doc whose tree links to a doc that goes (`gone`) no more, where the link was all an arrow or a cross-link said; one among other words stays, for its writer to reword. */
export function unlink(md: string, gone: (link: Wikilink) => boolean) {
  const tree = parse(docOf(md).tree);
  const only = (s: Span) =>
    (s.kind === "outcome" || s.kind === "xref") &&
    s.spans.some((x) => x.kind === "wikilink") &&
    s.spans.every((x) =>
      x.kind === "wikilink"
        ? gone(x)
        : x.kind === "arrow" ||
          (x.kind === "text" && /^[\s,;]*(?:see\s+)?$/.test(x.text))
    );
  let cut = false;
  const cleared = (list: Span[]) =>
    list.filter((s, i) => {
      const next = list[i + 1];
      const go =
        only(s) ||
        (s.kind === "arrow" && next?.kind === "outcome" && only(next));
      cut ||= go;
      return !go;
    });
  for (const [, n] of nodes(tree)) {
    n.spans = cleared(n.spans);
    n.notes = n.notes
      .map((x) => ({ ...x, spans: cleared(x.spans) }))
      .filter((x) => x.spans.length);
  }
  return cut ? setTree(md, tidy(tree)) : md;
}
