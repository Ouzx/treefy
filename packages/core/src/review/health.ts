import type { Io } from "../git";
import { reach } from "../links";
import { orphans, stale } from "./flags";
import { load } from "./load";
import { resolve } from "./paths";
import { walk } from "./refs";
import { EMPTY, once, selfOf, submodules } from "./repo";
import type { Catalog, Flag, Flow } from "./types";
import { linkedDocs, shelve } from "./workspace";

// How a repo's tree docs stand, whatever changed: their agent's to keep. `factsOf` is of a catalog alone, as the app holds one, whose
// flows say only which code their sections name; `standing` reads the docs whole

/** The tree docs in numbers, the ones their root can't reach, and the ones changed in more than one place. */
export interface Facts {
  nodes: number;
  /** The code places the nodes name, on a line, a note or in a section, in how many files, and each file's flows by title. */
  refs: number;
  files: number;
  byFile: Map<string, string[]>;
  /** How many nodes and code places each doc has, by its path. */
  byDoc: Map<string, { nodes: number; refs: number }>;
  /** Whether a repo here has a root doc; without one, nothing checks reach. */
  rooted: boolean;
  reached: number;
  loose: Flow[];
  overlaps: Flow[];
}

/** What a catalog says of its docs; `fileOf`, the file a doc's reference names, by its path from the top. */
export function factsOf(
  cat: Catalog,
  fileOf = (_doc: string, path: string) => path
): Facts {
  let [count, refs] = [0, 0];
  const byFile = new Map<string, string[]>();
  const byDoc: Facts["byDoc"] = new Map();
  for (const f of cat.flows) {
    const all = walk({
      path: f.path,
      status: "unchanged",
      title: f.title,
      tree: f.tree,
      sections: [],
      attach: [],
    });
    count += all.all.length;
    const onLines = [...all.refs.values()].flat().flatMap((r) => r.path ?? []);
    const places = [...onLines, ...(f.named ?? [])];
    refs += places.length;
    byDoc.set(f.path, { nodes: all.all.length, refs: places.length });
    for (const path of places) {
      const at = fileOf(f.path, path);
      const list = byFile.get(at) ?? [];
      if (!list.includes(f.title)) {
        byFile.set(at, [...list, f.title]);
      }
    }
  }
  const edges = new Map(
    cat.flows.map((f) => [f.path, f.attach.map((a) => a.doc)])
  );
  const rooted = (cat.roots?.length ?? 0) > 0;
  const reached = new Set(
    rooted ? [cat.root, ...cat.roots!].flatMap((r) => [...reach(r, edges)]) : []
  );
  return {
    nodes: count,
    refs,
    files: byFile.size,
    byFile,
    byDoc,
    rooted,
    reached: reached.size,
    loose: cat.flows.filter((f) => f.loose),
    overlaps: cat.flows.filter((f) => f.variants.length > 1),
  };
}

/** The working trees' tree docs as they stand: their paths, their nodes, the code places they name, in a section too, in how many files; and what names nothing. */
export interface Standing {
  docs: string[];
  nodes: number;
  refs: number;
  files: number;
  /** Each reference and section that names nothing, as a review would flag it had the change touched its doc. */
  broken: Flag[];
}

/** Reads every tree doc of the working trees, the repo's and its submodules', whatever changed. */
export async function standing(
  given: Io,
  root: string,
  linked: Readonly<Record<string, string>> = {}
): Promise<Standing> {
  const io = once(given);
  const loaded = await Promise.all(
    [[root, ""] as const, ...(await submodules(io, root))].map(
      ([dir, prefix]) =>
        load(io, { dir, prefix, base: EMPTY[0]!, head: "", changes: [] })
    )
  );
  const self = await selfOf(io, root);
  const all = shelve(
    loaded.flatMap((c) =>
      c.docs.map((d) => ({
        path: c.out(d.doc.path),
        prefix: c.p.prefix,
        all: d.all,
      }))
    ),
    self
  );
  const far = linkedDocs(io, linked, { kind: "worktree", path: root }, self);
  const found = await Promise.all(
    loaded.map(async (c) => {
      for (const { doc } of c.docs) {
        doc.status = "modified";
      }
      return [
        ...(await stale(c, { "+": all, "-": all }, far, new Set())),
        ...orphans(c),
      ];
    })
  );
  const docs = loaded.flatMap((c) => c.docs.map((d) => ({ c, ...d })));
  // Unchanged words are of both versions: each reference once, as it is now
  const refs = docs.flatMap(({ c, doc, refs: of }) =>
    [...of.values()].flat().flatMap((r) => {
      if (r.path === undefined || !r.sides.includes("+")) {
        return [];
      }
      const hit = resolve(c.files["+"], doc.path, r.path);
      return [c.out(hit.length === 1 ? hit[0]! : r.path)];
    })
  );
  return {
    docs: docs.map(({ c, doc }) => c.out(doc.path)),
    nodes: docs.reduce((n, d) => n + d.all.length, 0),
    refs: refs.length,
    files: new Set(refs).size,
    broken: found.flat(),
  };
}
