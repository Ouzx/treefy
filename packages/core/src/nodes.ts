import { docDiff, label } from "./doc";
import type { TreeDoc } from "./doc";
import { docOf, rehead, setSection, setTree } from "./edit";
import { attached } from "./links";
import { plural } from "./marks";
import { parse } from "./parse";
import type { Diff, Node, Tree } from "./parse";
import { name, walk } from "./review/refs";
import { spans, textOf } from "./spans";
import type { Span } from "./spans";
import { tidy } from "./tidy";
import { markers, mustRead, nodes } from "./view";

// One node of a tree doc, named from outside it: read, added, changed, moved and taken out alone, its section with it. A node's id is its
// place, so it moves as others do; its name is its words, as its section and the links to it have it

/** Between the labels of a name that says where its node is, and between a doc and its node where treefy prints them. */
const SEP = " › ";
const key = (s: string) => s.replaceAll(/\s+/g, " ").trim();

/** A doc and a node of it from one word: `<doc>#<label>`, or `<doc> › <label>` as treefy prints it; no label, the root. */
export function nodeIn(word: string): { doc: string; node: string } {
  const cut = /#| › /.exec(word);
  return cut
    ? {
        doc: word.slice(0, cut.index).trim(),
        node: key(word.slice(cut.index + cut[0].length)),
      }
    : { doc: word.trim(), node: "" };
}

/** Each node's words from the root down to it, joined, by its id: what a name is the end of; of a diff tree, one version's alone. */
function pathsOf(tree: Tree, skip?: Diff) {
  const out = new Map<string, string>();
  for (const [id, n] of nodes(tree)) {
    if (skip && n.diff === skip) {
      continue;
    }
    const up = out.get(id.slice(0, Math.max(0, id.lastIndexOf("."))));
    out.set(id, up ? `${up}${SEP}${name(n)}` : name(n));
  }
  return out;
}
const ends = (path: string, words: string) =>
  path === words || path.endsWith(`${SEP}${words}`);

/**
 * Each node's name in its tree, by its id: its label; where another has that too, with as many of the ones above it as tell them apart
 * (`retry › send it`); and `:1`, `:2` in the tree's order where nothing does. A node with no label goes by its whole line. In a diff
 * tree each goes by its name in the version after, a removed one by the one before.
 */
export function namesOf(tree: Tree): Map<string, string> {
  const all = nodes(tree);
  if (!all.some(([, n]) => n.diff)) {
    return namesIn(tree);
  }
  const [now, was] = [namesIn(tree, "-"), namesIn(tree, "+")];
  return new Map(
    all.map(([id, n]) => [id, (n.diff === "-" ? was : now).get(id)!])
  );
}
function namesIn(tree: Tree, skip?: Diff): Map<string, string> {
  const paths = pathsOf(tree, skip);
  const all = [...paths.values()];
  // How many nodes each end of a path fits, counted once
  const fits = new Map<string, number>();
  const tails = (path: string) => {
    const parts = path.split(SEP);
    return parts.map((_, i) => parts.slice(parts.length - 1 - i).join(SEP));
  };
  for (const path of all) {
    for (const t of tails(path)) {
      fits.set(t, (fits.get(t) ?? 0) + 1);
    }
  }
  const seen = new Map<string, number>();
  return new Map(
    [...paths].map(([id, path]) => {
      const short = tails(path).find((t) => fits.get(t) === 1);
      const nth = (seen.get(path) ?? 0) + 1;
      seen.set(path, nth);
      return [id, short ?? `${path}:${nth}`];
    })
  );
}

/** The id of the node a name means in a tree; none, or several, is refused, saying how to name one. No name: the root. */
export function idNamed(tree: Tree, words: string): string {
  const want = key(words);
  if (!want) {
    return "0";
  }
  const paths = [...pathsOf(tree)];
  const found = (w: string) => paths.filter(([, p]) => ends(p, w));
  const hits = found(want);
  if (hits.length === 1) {
    return hits[0]![0];
  }
  if (!hits.length) {
    const [, base, n] = /^(.+):(\d+)$/.exec(want) ?? [];
    const nth = base && found(base)[Number(n) - 1];
    if (nth) {
      return nth[0];
    }
    throw new Error(`no node "${want}" in its tree: treefy nodes lists them`);
  }
  const names = namesOf(tree);
  throw new Error(
    `${hits.length} nodes are named "${want}", so say which: ${hits
      .map(([id]) => `"${names.get(id)}"`)
      .join(", ")}`
  );
}

/** A node as an agent reads it alone. */
export interface NodeRead {
  /** Its name, as every command takes it: `<doc>#<label>`. */
  at: string;
  label: string;
  /** Its line as written, without its rails; and its notes. */
  line: string;
  notes: string[];
  must?: true;
  /** Its section's words. */
  section?: string;
  /** The code its line, notes and section name. */
  code: string[];
  /** The tree docs it attaches. */
  attach: string[];
  /** The node it's under, and the ones right under it, by their names. */
  under?: string;
  kids: string[];
}

/** Every node of a tree doc, top to bottom, as an agent reads each. */
export function readNodes(path: string, md: string): NodeRead[] {
  const doc = docOf(md);
  const tree = parse(doc.tree);
  const names = namesOf(tree);
  const at = (id: string) => `${path}#${names.get(id)}`;
  const must = mustRead(tree);
  const { refs } = walk({
    path,
    status: "unchanged",
    title: doc.title,
    ...docDiff(doc, doc),
    attach: [],
  });
  const said = sections(doc, tree);
  return nodes(tree).map(([id, n]) => {
    const up = id.slice(0, Math.max(0, id.lastIndexOf(".")));
    const section = said.get(n);
    return {
      at: at(id),
      label: label(n),
      line: textOf(n.spans),
      notes: n.notes.map((x) => textOf(x.spans)),
      ...(must.has(id) && { must: true as const }),
      ...(section && { section }),
      code: [
        ...new Set(refs.get(id)!.flatMap((r) => (r.path ? [r.text] : []))),
      ],
      attach: [...new Set(attached(n).map((l) => l.doc))],
      ...(up && { under: at(up) }),
      kids: n.children.map((_, i) => at(`${id}.${i}`)),
    };
  });
}

/** A node and what's under it as a tree of its own, its line the root: what `setNode` and `addNode` take. */
export function nodeTree(md: string, words: string) {
  const { node } = open(md, words);
  return tidy({ legend: {}, roots: [{ ...node, gap: undefined }] });
}

/** One node as an agent reads it, by its name, with its tree (`nodeTree`). */
export function readNode(path: string, md: string, words: string) {
  const tree = parse(docOf(md).tree);
  const id = idNamed(tree, words);
  const i = nodes(tree).findIndex(([x]) => x === id);
  return { ...readNodes(path, md)[i]!, tree: nodeTree(md, words) };
}

/** A node's section, or with no name the root's words between the tree and the first section; "" with none. */
export function sectionIn(md: string, words: string) {
  const doc = docOf(md);
  if (!key(words)) {
    return doc.sections.find((s) => !s.heading)?.body ?? "";
  }
  const tree = parse(doc.tree);
  const node = new Map(nodes(tree)).get(idNamed(tree, words))!;
  return sections(doc, tree).get(node) ?? "";
}

/**
 * The heading a node's section has: its label. A name that is a label alone is the first node's with it, as a heading's is; one that says
 * where its node is, that node's, refused when another has its label before it, as the heading would be that one's.
 */
export function sectionLabel(md: string, words: string) {
  const tree = parse(docOf(md).tree);
  const want = key(words);
  const first = firsts(tree);
  // Named by nothing in the tree: an old section's heading, to take away
  return !want || first.has(want) ? want : (labelNamed(tree, want) ?? want);
}

/** The label of the node a name means, for a place kept by its label alone, as a section's or a tour's: none when it means no node, refused when another has that label first, as the place would be that one's. */
export function labelNamed(tree: Tree, words: string) {
  let id: string;
  try {
    id = idNamed(tree, words);
  } catch {
    return undefined;
  }
  const node = new Map(nodes(tree)).get(id)!;
  if (firsts(tree).get(label(node)) !== node) {
    throw new Error(
      `a place is found by its node's label, and "${label(node)}" is another node's first: name this one apart, with treefy node set --label`
    );
  }
  return label(node);
}

/** The section each node has: a heading names the first node, top to bottom, with its label; the root's words are its own. */
function sections(doc: TreeDoc, tree: Tree) {
  const out = new Map<Node, string>();
  const first = firsts(tree);
  for (const { heading, body } of doc.sections) {
    const n = heading ? first.get(key(heading)) : tree.roots[0];
    // A root with a section headed by its label as well keeps both
    if (n) {
      out.set(n, [out.get(n), body].filter(Boolean).join("\n\n"));
    }
  }
  return out;
}
/** The first node with each label. */
function firsts(tree: Tree) {
  const out = new Map<string, Node>();
  for (const [, n] of nodes(tree)) {
    if (label(n) && !out.has(label(n))) {
      out.set(label(n), n);
    }
  }
  return out;
}

/** A tree doc's tree, and the node a name means in it with the list it's in. */
function open(md: string, words: string) {
  const doc = docOf(md);
  const tree = parse(doc.tree);
  const id = idNamed(tree, words);
  const byId = new Map(nodes(tree));
  const up = byId.get(id.slice(0, Math.max(0, id.lastIndexOf("."))));
  return { tree, node: byId.get(id)!, list: up?.children ?? tree.roots, up };
}

/** The nodes a text writes: a line each, or trees whose first lines they are, fenced or not. */
function given(text: string): Node[] {
  const lines = text
    .replace(/^(?:[ \t]*(?:\r\n?|\n))+/, "")
    .trimEnd()
    .split(/\r\n?|\n/);
  const pad = /^[ \t]*/.exec(lines[0]!)![0];
  const tree = parse(
    lines.map((l) => (l.startsWith(pad) ? l.slice(pad.length) : l)).join("\n")
  );
  const all = nodes(tree).map(([, n]) => n);
  if (all.some((n) => n.diff || n.notes.some((x) => x.diff))) {
    throw new Error("a diff tree given: write the node as it should read");
  }
  if (Object.keys(tree.legend).length) {
    throw new Error(
      "a legend is the whole tree's: set it with treefy doc set <path> --legend"
    );
  }
  const out = tree.roots.flatMap((r) =>
    r.spans.length ? [r] : r.children.map((n) => ({ ...n, gap: undefined }))
  );
  if (!out.length) {
    throw new Error("no node given: a node is a line of words");
  }
  return out;
}

/** Where a node goes: last under one, or right before or after one beside it. */
export type Spot = { under: string } | { before: string } | { after: string };

/** The list a spot is in and its place there, found when asked, so a node taken out meanwhile doesn't shift it. */
function spotIn(tree: Tree, spot: Spot) {
  const byId = new Map(nodes(tree));
  const id = idNamed(tree, Object.values(spot)[0]!);
  const node = byId.get(id)!;
  if ("under" in spot) {
    return { node, put: (n: Node[]) => void node.children.push(...n) };
  }
  const up = byId.get(id.slice(0, Math.max(0, id.lastIndexOf("."))));
  if (!up) {
    throw new Error("the root is the whole tree: put the node under it");
  }
  return {
    node,
    put: (n: Node[]) => {
      const at = up.children.indexOf(node);
      if ("before" in spot && node.gap) {
        // The blank line stays before the group the node now starts
        n[0]!.gap = node.gap;
        delete node.gap;
      }
      up.children.splice("before" in spot ? at : at + 1, 0, ...n);
    },
  };
}

/** The doc with this tree in place of its own; one with no node left under its root is refused. */
function drawn(md: string, tree: Tree) {
  if (!tree.roots.some((r) => r.children.length)) {
    throw new Error(
      "a tree doc keeps a node under its root: delete the doc instead, with treefy doc delete"
    );
  }
  return setTree(md, tidy(tree));
}

/** Puts nodes in a doc's tree; refused where one would come before a node of its label whose section it would be taken for, as a heading names the first. Gives the labels that name another node now, for the links by them. */
function placed(md: string, tree: Tree, put: () => void) {
  const before = firsts(tree);
  put();
  const after = firsts(tree);
  const taken = docOf(md).sections.find(({ heading }) => {
    const was = before.get(key(heading));
    return was && after.get(key(heading)) !== was;
  });
  if (taken) {
    throw new Error(
      `another node is named "${taken.heading}" and has a section, which would be taken for this one's: name this one apart`
    );
  }
  return [...before].flatMap(([l, n]) => (after.get(l) === n ? [] : [l]));
}

/** The names some nodes have in a doc's tree, by the node's words and place: read back from what was written. */
function namesAfter(tree: Tree, of: readonly Node[]) {
  const names = namesOf(tree);
  return nodes(tree).flatMap(([id, n]) =>
    of.includes(n) ? [names.get(id)!] : []
  );
}

/** What a change to a doc's nodes leaves: the doc, the names of the nodes it was about, and the labels by which a link would find another node than it did (`other`). */
export interface Edited {
  md: string;
  names: string[];
  other: string[];
}

/** A tree doc with these nodes added in one place. */
export function addNode(md: string, spot: Spot, text: string): Edited {
  const tree = parse(docOf(md).tree);
  const added = given(text);
  const { put } = spotIn(tree, spot);
  const other = placed(md, tree, () => put(added));
  return { md: drawn(md, tree), names: namesAfter(tree, added), other };
}

const mark = (s: Span) =>
  s.kind === "step" ||
  s.kind === "option" ||
  s.kind === "marker" ||
  s.kind === "aside";
const blank = (s: Span) => s.kind === "text" && !s.text.trim();

/** A node's line with other words for its label: its number, markers, asides and all that comes after its words stay. */
function relabel(n: Node, to: string): Span[] {
  const all = n.spans.flatMap((s) => (s.kind === "label" ? s.spans : [s]));
  const cut = all.findIndex(
    (s) => s.kind === "leader" || s.kind === "arrow" || s.kind === "xref"
  );
  const head = cut === -1 ? all : all.slice(0, cut);
  const from = head.findIndex((s) => !(mark(s) || blank(s)));
  const start = from === -1 ? head.length : from;
  const asides = head.slice(start).filter(mark);
  const line = [
    textOf(head.slice(0, start)).trimEnd(),
    to,
    ...asides.map((s) => textOf([s])),
  ]
    .filter(Boolean)
    .join(" ");
  return spans(line + (cut === -1 ? "" : textOf(all.slice(cut))), true);
}

/**
 * A tree doc with one node changed: with `text`, its line and notes, and what's under it only when the text has some; with `label`, its
 * words alone. Its section goes by its new label. `was` and `now`, its label before and after, when it's the one links by that label
 * name; `lost`, its markers and notes the text leaves out.
 */
export function setNode(
  md: string,
  words: string,
  { text, label: to }: { text?: string; label?: string }
): Edited & { was?: string; now?: string; lost: string[] } {
  const { tree, node } = open(md, words);
  const was = label(node);
  const before = firsts(tree);
  const lost: string[] = [];
  if (text !== undefined) {
    const [one, ...more] = given(text);
    if (more.length) {
      throw new Error(
        `${more.length + 1} nodes given: give one, what's under it drawn as its branches`
      );
    }
    lost.push(
      ...markers(node).filter((m) => !markers(one!).includes(m)),
      ...(node.notes.length && !one!.notes.length
        ? [plural(node.notes.length, "note line")]
        : [])
    );
    // Its number is its place among its siblings, so a line given without one keeps it
    const number = (x: Node) =>
      x.spans[0]?.kind === "step" || x.spans[0]?.kind === "option";
    node.spans =
      number(node) && !number(one!)
        ? spans(`${textOf(node.spans.slice(0, 1))} ${textOf(one!.spans)}`, true)
        : one!.spans;
    node.notes = one!.notes;
    if (one!.children.length) {
      node.children = one!.children;
    }
  }
  if (to !== undefined) {
    node.spans = relabel(node, key(to));
    if (!key(to) || label(node) !== key(to)) {
      throw new Error(
        `"${key(to)}" reads as "${label(node)}": a label is words alone, with no number, arrow, dots or parentheses`
      );
    }
  }
  const now = label(node);
  const moved = before.get(was) === node && was !== now && !!now;
  const next = moved ? rehead(md, was, now) : md;
  const after = firsts(tree);
  const heads = docOf(next).sections;
  // Those under it may have been written anew, and take the sections of the ones they replace by their labels
  const here = new Set(nodes(tree).map(([, n]) => n));
  if (
    docOf(md).sections.some(({ heading }, i) => {
      const its = before.get(key(heading));
      return its && here.has(its) && after.get(key(heads[i]!.heading)) !== its;
    })
  ) {
    throw new Error(
      `another node is named "${now}", and a section is found by its node's name: name this one apart`
    );
  }
  // Two of its new label: the first of them is what links by it find, its own by the old label too
  const two = before.has(now) && before.get(now) !== node;
  return {
    md: drawn(next, tree),
    names: namesAfter(tree, [node]),
    other: two ? (after.get(now) === node ? [now] : moved ? [was] : []) : [],
    lost,
    ...(moved && { was, now }),
  };
}

/** A node taken out of its tree with all under it, and the sections it takes along, by their labels. */
function taken(md: string, words: string) {
  const { tree, node, list, up } = open(md, words);
  if (!up) {
    throw new Error("the root is the whole tree: it can't move or go alone");
  }
  const under = new Set(nodes({ legend: {}, roots: [node] }).map(([, n]) => n));
  const said = sections(docOf(md), tree);
  const first = firsts(tree);
  const labels = [...first].flatMap(([l, n]) => (under.has(n) ? [l] : []));
  const kept = labels.flatMap((l): [string, string][] => {
    const body = said.get(first.get(l)!);
    return body ? [[l, body]] : [];
  });
  const next = list[list.indexOf(node) + 1];
  if (next && (node.gap || list[0] === node)) {
    // The blank line before a group stays with it when its first node goes; one after the list's first node goes with that
    next.gap = node.gap;
  }
  delete node.gap;
  return {
    tree,
    node,
    under,
    labels,
    kept,
    cut: () => void list.splice(list.indexOf(node), 1),
  };
}

const without = (md: string, kept: readonly [string, string][]) =>
  kept.reduce((text, [l]) => setSection(text, l, ""), md);
const withThem = (md: string, kept: readonly [string, string][]) =>
  kept.reduce((text, [l, body]) => setSection(text, l, body), md);

/** A tree doc without a node, all under it, and their sections; `labels`, what links can name no more. */
export function deleteNode(
  md: string,
  words: string
): { md: string; labels: string[]; sections: string[] } {
  const { tree, labels, kept, cut } = taken(md, words);
  cut();
  // One of the same label further down now goes by it, so a section is taken out before the tree says so
  return {
    md: drawn(without(md, kept), tree),
    labels,
    sections: kept.map(([l]) => l),
  };
}

/** The names a legend gives the markers on some nodes, put in the legend of the tree they go to; refused where one has another name there. */
function named(from: Tree, to: Tree, of: Iterable<Node>) {
  for (const m of new Set([...of].flatMap(markers))) {
    const [here, there] = [from.legend[m], to.legend[m]];
    if (here && there && here !== there) {
      throw new Error(
        `${m} is "${here}" where it is and "${there}" where it goes: change the marker or a legend first`
      );
    }
    if (here) {
      to.legend[m] = here;
    }
  }
}

/** Whether a node is must-read in a tree. */
const mustIn = (tree: Tree, node: Node) =>
  mustRead(tree).has(nodes(tree).find(([, n]) => n === node)![0]);

/**
 * A node moved with all under it and their sections, in its doc or to another (`to`, that doc's text): both docs after, its name there,
 * and the labels links by its old doc name. What its markers mean goes along; `lost`, that it was must-read by a node it's no more under. `other`, the labels by which a link into
 * the doc it goes to would find another node than it did; `both`, the ones it takes along that this doc had already.
 */
export function moveNode(
  md: string,
  words: string,
  spot: Spot,
  to?: string
): {
  md: string;
  to?: string;
  name: string;
  labels: string[];
  lost: string[];
  other: string[];
  both: string[];
} {
  const { tree, node, under, labels, kept, cut } = taken(md, words);
  const there = to === undefined ? tree : parse(docOf(to).tree);
  const must = mustIn(tree, node);
  const place = spotIn(there, spot);
  if (under.has(place.node)) {
    throw new Error("a node can't move under itself");
  }
  const clash =
    to !== undefined && kept.find(([l]) => firsts(there).has(l))?.[0];
  if (clash) {
    throw new Error(
      `the doc it goes to has a node named "${clash}" already, whose section it would be taken for: rename one first, with treefy node set --label`
    );
  }
  named(tree, there, under);
  const theirs = firsts(there);
  const other = placed(to ?? md, there, () => {
    cut();
    place.put([node]);
  });
  const [name] = namesAfter(there, [node]);
  const lost =
    must && !mustIn(there, node) ? ["must-read, from a node above it"] : [];
  if (to === undefined) {
    return {
      md: withThem(drawn(without(md, kept), tree), kept),
      name: name!,
      labels: [],
      lost,
      other,
      both: [],
    };
  }
  return {
    md: drawn(without(md, kept), tree),
    to: withThem(drawn(to, there), kept),
    name: name!,
    labels,
    lost,
    other,
    both: labels.filter((l) => theirs.has(l)),
  };
}
