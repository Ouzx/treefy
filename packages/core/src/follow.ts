import { treeDoc } from "./doc";
import { relink, unlink } from "./edit";
import type { Relink } from "./edit";
import type { Io } from "./git";
import { resolveLink } from "./links";
import { addNode, deleteNode, moveNode, nodeIn, setNode } from "./nodes";
import type { Spot } from "./nodes";
import { docPaths, selfOf } from "./review/repo";

// A change to one doc or node that others link to: the links follow it. Each gives the files to write, by their paths from the repo's
// top, undefined for one to delete; nothing is written here

/** The files a change writes, by their paths from the repo's top; undefined, one to delete. */
export type Files = Map<string, string | undefined>;

/** The repo's own tree docs, by path, and the doc a link in any of them names; a submodule's docs are that repo's to change. */
async function shelf(io: Io, top: string) {
  const docs = new Map<string, string>();
  for (const path of await docPaths(io, top, "")) {
    const md = await io.read(top, path);
    if (md !== undefined && treeDoc(md)) {
      docs.set(path, md);
    }
  }
  const self = await selfOf(io, top);
  const named = (link: string, paths = [...docs.keys()]) =>
    resolveLink(paths, link, "", self);
  return { docs, named };
}
const bare = (path: string) => path.replace(/\.md$/i, "");
const same = (a: string, b: string) => a.replaceAll(/\s+/g, " ").trim() === b;

/** Every doc's links written anew into the files, each from its text there or as it is. */
function follow(docs: ReadonlyMap<string, string>, files: Files, to: Relink) {
  for (const path of new Set([...docs.keys(), ...files.keys()])) {
    const md = files.has(path) ? files.get(path) : docs.get(path);
    const next = md === undefined ? undefined : relink(md, to);
    if (next !== md) {
      files.set(path, next);
    }
  }
  return files;
}

/** A doc's text, refused when it isn't a tree doc here. */
function text(docs: ReadonlyMap<string, string>, path: string) {
  const md = docs.get(path);
  if (md === undefined) {
    throw new Error(`no tree doc ${path}: treefy docs lists them`);
  }
  return md;
}

/** A doc at a new path, every link to it naming that; one that names it still, as by the end of its path, stays, and one that named another doc so, which the new path would come between, names that one whole. */
export async function movedDoc(io: Io, top: string, from: string, to: string) {
  const { docs, named } = await shelf(io, top);
  const md = text(docs, from);
  if (!/\.md$/i.test(to)) {
    throw new Error("a tree doc's file ends in .md");
  }
  if ((await io.read(top, to)) !== undefined) {
    throw new Error(`${to} is there already`);
  }
  const files: Files = new Map([
    [from, undefined],
    [to, md],
  ]);
  const after = [...docs.keys()].map((p) => (p === from ? to : p));
  return follow(docs, files, (l) => {
    const was = named(l.doc);
    const now = was === from ? to : was;
    return now !== undefined && named(l.doc, after) !== now
      ? { doc: bare(now), ...(l.node && { node: l.node }) }
      : undefined;
  });
}

/** A doc gone, and each link to it that was all an arrow or a cross-link said. */
export async function deletedDoc(io: Io, top: string, path: string) {
  const { docs, named } = await shelf(io, top);
  text(docs, path);
  const files: Files = new Map([[path, undefined]]);
  for (const [at, md] of docs) {
    const next = at === path ? md : unlink(md, (l) => named(l.doc) === path);
    if (next !== md) {
      files.set(at, next);
    }
  }
  return files;
}

/** Refuses a change after which a link by one of these labels, into this doc, would name another node than it does: two of one name, and a link finds the first. */
function apart(
  { docs, named }: Awaited<ReturnType<typeof shelf>>,
  doc: string,
  labels: readonly string[]
) {
  for (const [path, md] of labels.length ? docs : []) {
    relink(md, (l) => {
      const label = l.node?.replaceAll(/\s+/g, " ").trim();
      if (label && labels.includes(label) && named(l.doc) === doc) {
        throw new Error(
          `${path} links to "${label}", and would name another node of that name: name one apart`
        );
      }
      return undefined;
    });
  }
}

/** Nodes added to a doc (`addNode`), and their names. */
export async function addedNode(
  io: Io,
  top: string,
  spot: Spot,
  given: string
) {
  const [[where, word]] = Object.entries(spot) as [[string, string]];
  const { doc, node } = nodeIn(word);
  const all = await shelf(io, top);
  const { md, names, other } = addNode(
    text(all.docs, doc),
    { [where]: node } as Spot,
    given
  );
  apart(all, doc, other);
  return {
    files: new Map([[doc, md]]) as Files,
    names: names.map((n) => `${doc}#${n}`),
  };
}

/** A node changed (`setNode`), and the links by its old label naming its new one. */
export async function changedNode(
  io: Io,
  top: string,
  word: string,
  change: { text?: string; label?: string }
) {
  const { doc, node } = nodeIn(word);
  const all = await shelf(io, top);
  const { docs, named } = all;
  const { md, names, was, now, lost, other } = setNode(
    text(docs, doc),
    node,
    change
  );
  apart(all, doc, other);
  const files = follow(docs, new Map([[doc, md]]), (l) =>
    was && l.node && same(l.node, was) && named(l.doc) === doc
      ? { doc: l.doc, node: now! }
      : undefined
  );
  return { files, at: `${doc}#${names[0]}`, lost };
}

/** A node moved (`moveNode`) in its doc or to another, its sections and the links to it with it. */
export async function movedNode(io: Io, top: string, word: string, to: Spot) {
  const from = nodeIn(word);
  const [[where, target]] = Object.entries(to) as [[string, string]];
  const into = nodeIn(target);
  const all = await shelf(io, top);
  const { docs, named } = all;
  const across = into.doc !== from.doc;
  const done = moveNode(
    text(docs, from.doc),
    from.node,
    { [where]: into.node } as Spot,
    across ? text(docs, into.doc) : undefined
  );
  apart(all, into.doc, done.other);
  apart(all, from.doc, done.both);
  const files: Files = new Map([
    [from.doc, done.md],
    ...(done.to === undefined ? [] : [[into.doc, done.to] as const]),
  ]);
  const gone = new Set(done.labels);
  return {
    files: gone.size
      ? follow(docs, files, (l) =>
          l.node &&
          gone.has(l.node.replaceAll(/\s+/g, " ")) &&
          named(l.doc) === from.doc
            ? { doc: bare(into.doc), node: l.node }
            : undefined
        )
      : files,
    at: `${into.doc}#${done.name}`,
    lost: done.lost,
  };
}

/** A node gone with all under it and their sections, which `sections` names. */
export async function deletedNode(io: Io, top: string, word: string) {
  const { doc, node } = nodeIn(word);
  const { docs } = await shelf(io, top);
  const { md, sections } = deleteNode(text(docs, doc), node);
  return { files: new Map([[doc, md]]) as Files, sections };
}
