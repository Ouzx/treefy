import type { Catalog } from "@treefy/core";

import { looseOf } from "./derive";

/** A tree doc as the outline lists it: its depth under the root. */
export interface OutlineRow {
  path: string;
  title: string;
  depth: number;
  /** The doc the root tree can't reach. */
  loose: boolean;
}

/**
 * Every tree doc as an outline: the root, what each attaches under it (once, under the first doc reached that attaches it; a doc's
 * own are claimed before any is walked, so one it and a doc under it both attach sits under it), then each other repo's root and
 * what it attaches, then the rest, loose when their root can't reach them.
 */
export function outline(cat: Catalog): OutlineRow[] {
  const flows = new Map(cat.flows.map((f) => [f.path, f]));
  const out: OutlineRow[] = [];
  const seen = new Set<string>();
  const walk = (path: string, depth: number) => {
    const f = flows.get(path)!;
    out.push({ path, title: f.title, depth, loose: false });
    const kids = [...new Set(f.attach.map((a) => a.doc))].filter(
      (d) => flows.has(d) && !seen.has(d)
    );
    for (const d of kids) {
      seen.add(d);
    }
    for (const d of kids) {
      walk(d, depth + 1);
    }
  };
  // The tree shown first, then each repo's own root tree, for the docs the first doesn't reach
  for (const r of [cat.root, ...(cat.roots ?? [])]) {
    if (r && flows.has(r) && !seen.has(r)) {
      seen.add(r);
      walk(r, 0);
    }
  }
  const loose = looseOf(cat);
  for (const f of [...cat.flows].sort((a, b) => a.path.localeCompare(b.path))) {
    if (!seen.has(f.path)) {
      seen.add(f.path);
      out.push({
        path: f.path,
        title: f.title,
        depth: 0,
        loose: loose.has(f.path),
      });
    }
  }
  return out;
}
