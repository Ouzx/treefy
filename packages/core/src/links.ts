import type { Node } from "./parse";
import type { Span } from "./spans";

export type Wikilink = Extract<Span, { kind: "wikilink" }>;

/** The wikilinks in spans; `xref` false leaves out the ones in a cross-link (after ←). */
const find = (list: Span[], xref: boolean): Wikilink[] =>
  list.flatMap((s) =>
    s.kind === "wikilink"
      ? [s]
      : !("spans" in s) || (s.kind === "xref" && !xref)
        ? []
        : find(s.spans, xref)
  );

/** Every wikilink on a node's line and its notes. */
export const wikilinks = (n: Node) =>
  [n.spans, ...n.notes.map((x) => x.spans)].flatMap((list) => find(list, true));

/** The wikilinks a node attaches: on its line and its notes, except in a cross-link, after ←, where a link stays a plain link. */
export const attached = (n: Node) =>
  [n.spans, ...n.notes.map((x) => x.spans)].flatMap((list) =>
    find(list, false)
  );

const fileOf = (path: string) => path.slice(path.lastIndexOf("/") + 1);
type Index = { all: Set<string>; byName: Map<string, string[]> };
const indexed = new WeakMap<readonly string[], Index>();
/** A list of docs as a set and by file name, made the first time a link is looked up in it, so a review makes it once. */
function indexOf(docs: readonly string[]): Index {
  let index = indexed.get(docs);
  if (!index) {
    index = { all: new Set(docs), byName: new Map() };
    for (const d of docs) {
      const list = index.byName.get(fileOf(d));
      if (list) {
        list.push(d);
      } else {
        index.byName.set(fileOf(d), [d]);
      }
    }
    indexed.set(docs, index);
  }
  return index;
}

/**
 * The tree doc a link names among these paths: its path from the linking doc's repo (`base`, a submodule's path with a slash)
 * or from the top, with or without `.md`; else, when its first folder is a name the repo itself goes by (`self`), the rest of its
 * path read so from the top; else the one doc whose path ends with it.
 */
export function resolveLink(
  docs: readonly string[],
  link: string,
  base = "",
  self: readonly string[] = []
): string | undefined {
  const index = indexOf(docs);
  const p = link.replace(/^\.?\//, "").replace(/\.md$/i, "");
  const exact = [`${base}${p}.md`, `${p}.md`].find((x) => index.all.has(x));
  if (exact) {
    return exact;
  }
  // A link to the repo itself, as a workspace-rooted path: [[shop/docs/pay]] in shop
  const to = repoOf(p);
  if (to && self.includes(to.repo)) {
    return resolveLink(docs, to.rest);
  }
  const ends = (index.byName.get(fileOf(`${p}.md`)) ?? []).filter((d) =>
    d.endsWith(`/${p}.md`)
  );
  return ends.length === 1 ? ends[0] : undefined;
}

/**
 * A link into another repo, one linked to the project (`treefy link`): its first folder names the repo, the rest of its path the
 * doc there, read as `resolveLink` reads a link. None for a path with no folder.
 */
export function repoOf(
  link: string
): { repo: string; rest: string } | undefined {
  const p = link.replace(/^\.?\//, "");
  const at = p.indexOf("/");
  return at > 0 && at < p.length - 1
    ? { repo: p.slice(0, at), rest: p.slice(at + 1) }
    : undefined;
}

/** The root tree doc, the top the whole app is navigated from, by convention: `index.md`, else `docs/index.md`. Without one, nothing checks reach. */
export const rootDoc = (docs: Iterable<string>) => {
  const all = new Set(docs);
  return ["index.md", "docs/index.md"].find((d) => all.has(d));
};

/**
 * The tree a view shows first, given what each doc's nodes attach: the root doc when there is one, else the top of the biggest
 * attach tree, by path on a tie. A top is a doc no other doc attaches; an attaching link back from a doc it reaches doesn't count.
 */
export function rootOf(
  attach: ReadonlyMap<string, readonly string[]>
): string | undefined {
  const named = rootDoc(attach.keys());
  if (named) {
    return named;
  }
  const down = new Map<string, Set<string>>();
  const below = (d: string) =>
    down.get(d) ?? down.set(d, reach(d, attach)).get(d)!;
  const attached = new Set(
    [...attach].flatMap(([from, to]) =>
      to.filter((x) => x !== from && !below(x).has(from))
    )
  );
  const tops = [...attach.keys()].filter((d) => !attached.has(d));
  const sized = (tops.length ? tops : [...attach.keys()]).map(
    (d) => [below(d).size, d] as const
  );
  return sized.sort(([a, x], [b, y]) => b - a || (x < y ? -1 : 1))[0]?.[1];
}

/** The docs a root reaches through the trees its nodes attach, root first; a doc already reached isn't walked again, so loops end. */
export function reach(
  root: string | undefined,
  attach: ReadonlyMap<string, readonly string[]>
): Set<string> {
  const seen = new Set<string>();
  const todo = root ? [root] : [];
  while (todo.length) {
    const d = todo.shift()!;
    if (seen.has(d)) {
      continue;
    }
    seen.add(d);
    todo.push(...(attach.get(d) ?? []));
  }
  return seen;
}

/** The docs that changed, and every doc whose nodes attach one of them at any depth: where a review's paths light up. */
export function leads(
  attach: ReadonlyMap<string, readonly string[]>,
  changed: ReadonlySet<string>
): Set<string> {
  const out = new Set(changed);
  for (let grew = true; grew;) {
    grew = false;
    for (const [d, to] of attach) {
      if (!out.has(d) && to.some((x) => out.has(x))) {
        (out.add(d), (grew = true));
      }
    }
  }
  return out;
}
