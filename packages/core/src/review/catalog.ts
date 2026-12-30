import type { TreeDoc } from "../doc";
import { docDiff, label, treeDoc } from "../doc";
import type { Io } from "../git";
import { namesOf } from "../nodes";
import { parse } from "../parse";
import type { Node } from "../parse";
import { mustRead, nodes } from "../view";
import { nameOf, normal, resolve } from "./paths";
import { name, namedIn, walk } from "./refs";
import {
  atMost,
  baseOf,
  each,
  filesAt,
  integration,
  selfOf,
  SIDE,
  submodules,
  texts,
  uncommitted,
  worktrees,
  z,
} from "./repo";
import { idOf } from "./target";
import type { Attach, Catalog, Flow, Naming, Target, Variant } from "./types";
import { attachOf, shelve, working } from "./workspace";

/** Where a doc hangs in the root tree: the root's title, the label of each node that attaches the next tree, the doc's title. */
export function crumbs(
  docs: ReadonlyMap<string, { title: string; tree: string; attach: Attach[] }>,
  root: string | undefined,
  doc: string
): string[] {
  const title = (p: string) => docs.get(p)?.title ?? p;
  const from = new Map<string, Attach & { by: string }>();
  const seen = new Set(root && docs.has(root) ? [root] : []);
  for (const queue = [...seen]; queue.length;) {
    const p = queue.shift()!;
    for (const a of docs.get(p)?.attach ?? []) {
      if (!seen.has(a.doc)) {
        (seen.add(a.doc), from.set(a.doc, { ...a, by: p }), queue.push(a.doc));
      }
    }
  }
  if (!root || !seen.has(doc)) {
    return [title(doc)];
  }
  const path: string[] = [];
  for (let a = from.get(doc); a; a = from.get(a.by)) {
    const n = nodes(parse(docs.get(a.by)!.tree)).find(
      ([id]) => id === a!.node
    )?.[1];
    path.unshift(n ? label(n) : a.node);
  }
  return doc === root ? [title(root)] : [title(root), ...path, title(doc)];
}

/** The tree docs among changed paths: as the version holds them, else as its base did (a doc deleted). */
async function titles(
  io: Io,
  dir: string,
  rev: string,
  base: string,
  paths: string[]
) {
  const text = texts(io, dir);
  const docAt = async (r: string, path: string) =>
    treeDoc((await (r ? text(`${r}:${path}`) : io.read(dir, path))) ?? "");
  const md = paths.filter((x) => /\.md$/i.test(x));
  const docs = await Promise.all(
    md.map(async (path) => (await docAt(rev, path)) ?? docAt(base, path))
  );
  return new Map(
    md.flatMap((path, i) => (docs[i] ? [[path, docs[i]] as const] : []))
  );
}

/** What a branch changed since its base: its files, and the tree docs among them. */
interface Changed {
  paths: string[];
  docs: Map<string, TreeDoc>;
}
/**
 * What each repo's branches changed as last read, by a branch's commit and the ones its integration branch's refs are at, which it
 * follows from alone: a list read again, as after each change an agent makes, asks git only of the branches that moved.
 */
const read = new Map<string, Map<string, Changed>>();
/** What each doc's sections name, by its repo's folder and its path, with the words it was read from: read again only once they change. */
const said = new Map<string, { words: string; named: string[] }>();

/** What there is to review here: each branch with changes since its base, across the repo and its submodules; each worktree with uncommitted changes; and every flow, with the variants that change it. */
export async function catalog(given: Io, root: string): Promise<Catalog> {
  const io = atMost(given);
  const repos: [string, string][] = [
    [root, ""],
    ...(await submodules(io, root)),
  ];
  const named = new Map<
    string,
    { repos: string[]; docs: Map<string, TreeDoc> }
  >();
  const dirty: (Variant & { titles: Map<string, TreeDoc> })[] = [];
  const asked = await each(repos, SIDE, async ([dir, prefix]) => {
    const run = (...args: string[]) => io.git(["-C", dir, ...args]);
    const all = (
      await run(
        "for-each-ref",
        "--format=%(objectname) %(refname)",
        "refs/heads",
        "refs/remotes/origin"
      )
    )
      .split("\n")
      .filter(Boolean)
      .map((l) => [l.slice(l.indexOf(" ") + 1), l.slice(0, l.indexOf(" "))]);
    const heads = all.filter(([ref]) => ref!.startsWith("refs/heads/"));
    const refs = await integration(io, dir);
    const at = new Map(all as [string, string][]);
    const tips = refs.map((r) => at.get(r)).join(" ");
    const was = read.get(dir);
    const now = new Map<string, Changed>();
    const found = await each(heads, 8, async ([ref, head]) => {
      const name = ref!.slice("refs/heads/".length);
      const key = `${head} ${tips}`;
      let of = was?.get(key);
      if (!of) {
        const base = await baseOf(io, dir, head!, refs).catch(() => undefined);
        // One whose base can't be read, as in a clone that lacks it, is listed all the same: its review says why. Asked again each
        // time, as fetching what is missing moves no branch
        if (base === undefined) {
          return { name, paths: undefined, docs: new Map<string, TreeDoc>() };
        }
        const paths = z(
          await run(
            "diff",
            "--name-only",
            "--ignore-submodules=none",
            "-z",
            base,
            head!
          )
        );
        of = { paths, docs: await titles(io, dir, head!, base, paths) };
      }
      now.set(key, of);
      return { name, ...of };
    });
    read.set(dir, now);
    const uncommittedIn = await each(
      await worktrees(io, dir),
      SIDE,
      async (w) => {
        const paths = await uncommitted(io, w.path).catch(() => []);
        if (!paths.length) {
          return [];
        }
        const docs = await titles(io, w.path, "", "HEAD", paths);
        const target: Target = { kind: "worktree", path: w.path };
        const label = `${w.branch ?? w.path.slice(w.path.lastIndexOf("/") + 1)} · uncommitted`;
        return [
          {
            id: idOf(target),
            target,
            label,
            repos: [prefix.slice(0, -1)],
            docs: [...docs.keys()].map((d) => `${prefix}${d}`),
            titles: new Map(
              [...docs].map(([d, doc]) => [`${prefix}${d}`, doc])
            ),
          },
        ];
      }
    );
    return { prefix, found, dirty: uncommittedIn.flat() };
  });
  for (const { prefix, found, dirty: its } of asked) {
    for (const { name, paths, docs } of found) {
      if (paths && !paths.length) {
        continue;
      }
      const entry = named.get(name) ?? {
        repos: [] as string[],
        docs: new Map<string, TreeDoc>(),
      };
      entry.repos.push(prefix.slice(0, -1));
      for (const [path, doc] of docs) {
        entry.docs.set(`${prefix}${path}`, doc);
      }
      named.set(name, entry);
    }
    dirty.push(...its);
  }
  const variants: Variant[] = [...named]
    .sort(([a], [b]) => (a < b ? -1 : 1))
    .map(([name, e]) => {
      const target: Target = { kind: "branch", name };
      return {
        id: idOf(target),
        target,
        label: name,
        repos: e.repos,
        docs: [...e.docs.keys()],
      };
    });
  variants.push(...dirty.map(({ titles: _, ...v }) => v));

  // Every flow the working trees hold, then the ones only a variant has; the root and the attaching links as the working trees hold them
  const here = (await working(io, repos)).map((w) => ({
    shelved: {
      path: `${w.prefix}${w.path}`,
      prefix: w.prefix,
      all: nodes(parse(w.doc.tree)),
    },
    doc: w.doc,
  }));
  const ws = shelve(
    here.map((h) => h.shelved),
    await selfOf(io, root)
  );
  const flow = (
    path: string,
    doc: TreeDoc,
    all: [string, Node][],
    attach: Attach[]
  ): Flow => {
    const at = `${root}\0${path}`;
    const words = JSON.stringify(doc);
    const was = said.get(at);
    const named = was?.words === words ? was.named : namedIn(doc, all);
    said.set(at, { words, named });
    return {
      path,
      title: doc.title,
      tree: doc.tree,
      attach,
      ...(named.length && { named }),
      variants: [],
    };
  };
  const flows = new Map<string, Flow>(
    here.map(({ shelved: { path, all }, doc }) => [
      path,
      {
        ...flow(path, doc, all, ws.graph.get(path)!.attach),
        ...(ws.rootFor(path) && !ws.reaches(path) && { loose: true as const }),
      },
    ])
  );
  const elsewhere = (path: string) =>
    [...named.values()].map((e) => e.docs.get(path)).find(Boolean) ??
    dirty.map((d) => d.titles.get(path)).find(Boolean);
  for (const v of variants) {
    for (const path of v.docs) {
      if (!flows.has(path)) {
        const doc = elsewhere(path)!;
        const prefix =
          repos
            .map(([, pre]) => pre)
            .filter((pre) => path.startsWith(pre))
            .sort((a, b) => b.length - a.length)[0] ?? "";
        const all = nodes(parse(doc.tree));
        flows.set(
          path,
          flow(
            path,
            doc,
            all,
            attachOf({ path, prefix, all }, [...ws.paths, path], ws.self)
          )
        );
      }
      flows.get(path)!.variants.push(v.id);
    }
  }
  return {
    ...(ws.root && { root: ws.root }),
    ...(ws.roots.length > 0 && { roots: ws.roots }),
    variants,
    flows: [...flows.values()].sort((a, b) => (a.path < b.path ? -1 : 1)),
  };
}

/**
 * The tree docs the working trees hold, across the repo and its submodules. Given files (paths from the top), only the docs whose
 * nodes name one, each with those nodes and the references that name them, on a node's line, its notes or its section, as the review reads them.
 */
export async function docsNaming(
  io: Io,
  root: string,
  paths: string[]
): Promise<Naming[]> {
  const repos: [string, string][] = [
    [root, ""],
    ...(await submodules(io, root)),
  ];
  const wanted = new Set(paths);
  // A reference ends in its file's name, as written: a doc whose words hold none of these names none of the files
  const ends = [...new Set(paths.map(nameOf))];
  const files = new Map<string, Promise<Set<string>>>();
  const out: Naming[] = [];
  for (const { dir, prefix, path, doc } of await working(io, repos)) {
    if (!paths.length) {
      out.push({ path: `${prefix}${path}`, title: doc.title, nodes: [] });
      continue;
    }
    const words = [doc.tree, ...doc.sections.map((s) => s.body)];
    if (!ends.some((name) => words.some((w) => w.includes(name)))) {
      continue;
    }
    const { all, refs } = walk({
      path,
      status: "unchanged",
      title: doc.title,
      ...docDiff(doc, doc),
      attach: [],
    });
    if (!files.has(dir)) {
      files.set(dir, filesAt(io, dir, ""));
    }
    const here = await files.get(dir)!;
    // A reference's file, as the review reads it; one that can't name a wanted file isn't checked against every file
    const names = (ref: string) => {
      const p = normal(ref);
      const near = normal(`${path.slice(0, path.lastIndexOf("/") + 1)}${ref}`);
      const exact = here.has(p) ? p : here.has(near) ? near : undefined;
      if (exact) {
        return wanted.has(`${prefix}${exact}`);
      }
      if (
        ![...wanted].some((w) => w.startsWith(prefix) && w.endsWith(`/${p}`))
      ) {
        return false;
      }
      const hit = resolve(here, path, ref);
      return hit.length === 1 && wanted.has(`${prefix}${hit[0]}`);
    };
    const tree = parse(doc.tree);
    const must = mustRead(tree);
    const called = namesOf(tree);
    const naming = all.flatMap(([id, n]) => {
      const named = [
        ...new Set(
          refs
            .get(id)!
            .filter((r) => r.path !== undefined && names(r.path))
            .map((r) => r.text)
        ),
      ];
      return named.length
        ? [
            {
              id,
              at: `${prefix}${path}#${called.get(id)}`,
              label: name(n),
              refs: named,
              ...(must.has(id) && { must: true as const }),
            },
          ]
        : [];
    });
    if (naming.length) {
      out.push({ path: `${prefix}${path}`, title: doc.title, nodes: naming });
    }
  }
  return out;
}
