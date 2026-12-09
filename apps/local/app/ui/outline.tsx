import type { Catalog } from "@treefy/core";
import type { ComponentChildren } from "preact";

import { looseOf } from "../lib/derive";
import { enterOpens } from "../lib/keys";
import { railsOf } from "../lib/tree";
import { settings } from "../store";
import { Guides } from "./Tree";

/** A tree doc as the outline shows it: its depth under the root, the rails before it, and whether it leads to a change. */
export interface OutlineRow {
  path: string;
  title: string;
  rails: string;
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
  const walk = (path: string, prefix: string, rails: string, depth: number) => {
    const f = flows.get(path)!;
    out.push({ path, title: f.title, rails, depth, loose: false });
    // Claimed here first: no walk below takes one, so the last drawn is the last of them
    const kids = [...new Set(f.attach.map((a) => a.doc))].filter(
      (d) => flows.has(d) && !seen.has(d)
    );
    for (const d of kids) {
      seen.add(d);
    }
    kids.forEach((d, i) => {
      const last = i === kids.length - 1;
      walk(
        d,
        prefix + (last ? "    " : "│   "),
        prefix + (last ? "└── " : "├── "),
        depth + 1
      );
    });
  };
  // The tree shown first, then each repo's own root tree, for the docs the first doesn't reach
  for (const r of [cat.root, ...(cat.roots ?? [])]) {
    if (r && flows.has(r) && !seen.has(r)) {
      seen.add(r);
      walk(r, "", "", 0);
    }
  }
  const loose = looseOf(cat);
  for (const f of [...cat.flows].sort((a, b) => a.path.localeCompare(b.path))) {
    if (!seen.has(f.path)) {
      seen.add(f.path);
      out.push({
        path: f.path,
        title: f.title,
        rails: "",
        depth: 0,
        loose: loose.has(f.path),
      });
    }
  }
  return out;
}

/**
 * The outline as rows to press, drawn as the trees are: each doc's dot and the lines of the levels above it, or the text rails.
 * `kind` colors a doc's dot (chg, code, lit), `done` checks it, `side` sits at the end of its row; `current` is open.
 */
export function Outline({
  rows,
  current,
  onOpen,
  kind,
  done,
  side,
}: {
  rows: OutlineRow[];
  current?: string;
  onOpen: (path: string) => void;
  kind?: (row: OutlineRow) => string;
  done?: (row: OutlineRow) => boolean;
  side?: (row: OutlineRow) => ComponentChildren;
}) {
  const classic = settings.value.tree === "classic";
  return (
    <div class={`ftree ${classic ? "classic" : "modern"} dense`} role="tree">
      {rows.map((row, i) => {
        const k = kind?.(row) ?? "";
        const ok = !!done?.(row);
        return (
          <div
            key={row.path}
            class={`grp one press ${row.path === current ? "sel" : ""} ${ok ? "done" : ""} ${k ? "touch" : "quiet"}`}
            style={{ "--d": row.depth }}
            title={row.path}
            role="treeitem"
            tabIndex={0}
            aria-current={row.path === current}
            onClick={() => onOpen(row.path)}
            onKeyDown={(e) => enterOpens(e, () => onOpen(row.path))}
          >
            <div class="gl">
              {classic && <span class="rails">{row.rails}</span>}
              <span
                class="gt"
                style={row.loose ? { color: "var(--red)" } : undefined}
              >
                {row.title}
              </span>
              {side && <span class="gside">{side(row)}</span>}
            </div>
            {!classic && (
              <Guides
                g={{
                  id: row.path,
                  depth: row.depth,
                  ...railsOf(row.rails),
                  kids: (rows[i + 1]?.depth ?? -1) > row.depth,
                  open: true,
                }}
                d={{ state: ok ? "done" : undefined }}
                kind={k}
              />
            )}
          </div>
        );
      })}
    </div>
  );
}
