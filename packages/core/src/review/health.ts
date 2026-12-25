import type { Io } from "../git";
import { reach } from "../links";
import { orphans, stale } from "./flags";
import { load } from "./load";
import { walk } from "./refs";
import { EMPTY, once, selfOf, submodules } from "./repo";
import type { Catalog, Flag, Flow } from "./types";
import { linkedDocs, shelve } from "./workspace";

// How a repo's tree docs stand, whatever changed: their agent's to keep, read by the app's Overview and `treefy health`

/** The tree docs in numbers, the ones their root can't reach, and the ones changed in more than one place. */
export interface Facts {
  nodes: number;
  /** The code places the nodes name, on a line or a note, in how many files, and each file's flows by title. */
  refs: number;
  files: number;
  byFile: Map<string, string[]>;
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
    for (const r of [...all.refs.values()].flat()) {
      if (r.path === undefined) {
        continue;
      }
      refs++;
      const at = fileOf(f.path, r.path);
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
    rooted,
    reached: reached.size,
    loose: cat.flows.filter((f) => f.loose),
    overlaps: cat.flows.filter((f) => f.variants.length > 1),
  };
}

/** Every reference and section of the working trees' docs that names nothing, each as a review would flag it had the change touched its doc. */
export async function broken(
  given: Io,
  root: string,
  linked: Readonly<Record<string, string>> = {}
): Promise<Flag[]> {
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
  return found.flat();
}
