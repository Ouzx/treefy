import { mustRead, onlyChips } from "@treefy/core";
import type {
  Catalog,
  DocChange,
  Flag,
  Link,
  NeedlessKind,
  Part,
  Review,
  SectionChange,
} from "@treefy/core";

import { model, touched } from "./tree";
import type { TreeModel } from "./tree";

export type FlagKind = Flag["kind"];

/** What each flag kind means, for people. */
export const KINDS: Record<
  FlagKind,
  { title: string; about: string; tone: "amber" | "red" | "purple" | "blue" }
> = {
  unbacked: {
    title: "Unbacked",
    about: "A node added or changed with no code change behind it.",
    tone: "amber",
  },
  unexplained: {
    title: "Unexplained",
    about: "Code that no node in any flow explains.",
    tone: "red",
  },
  stale: {
    title: "Stale",
    about:
      "A reference to a file, symbol, line, doc or node that is not there.",
    tone: "red",
  },
  orphan: {
    title: "Orphan",
    about: "A section whose heading names no node.",
    tone: "purple",
  },
  unreachable: {
    title: "Unreachable",
    about: "A tree doc the root tree cannot reach.",
    tone: "purple",
  },
  overlap: {
    title: "Overlap",
    about: "Another worktree changes the same tree doc.",
    tone: "blue",
  },
};

/** A changed tree doc as the review pane reads it. */
export interface DocView {
  doc: DocChange;
  m: TreeModel;
  /** Sections by node id; orphan sections (no node) apart. */
  sections: Map<string, SectionChange>;
  loose: SectionChange[];
  /** Nodes whose line, notes or section changed, but those whose chips alone did. */
  changed: ReadonlySet<string>;
  /** Those, by their ids on either line: their words are the ones they were (core's `onlyChips`). */
  chips: ReadonlySet<string>;
  /** The code changes each node explains, by its id. */
  links: ReadonlyMap<string, readonly Link[]>;
  /** The lines each node says are its own, by its id: none for one that names no part of its code. */
  parts: ReadonlyMap<string, readonly Part[]>;
  /** Its must-read nodes' ids: a marker the legend names must read, and every node under it. */
  must: Set<string>;
}

export function docView(
  r: Pick<Review, "links" | "parts">,
  doc: DocChange
): DocView {
  const m = model(doc.tree);
  const sections = new Map<string, SectionChange>();
  const loose: SectionChange[] = [];
  for (const { heading, node, ...x } of doc.sections) {
    // Before the root's words, the doc's own title, as words: a heading there would be one of theirs
    const lines = heading
      ? x.lines
      : x.lines.map((l) => l.replace(/^([-+])# /, "$1Title: "));
    const s = { ...x, heading, lines, ...(node && { node }) };
    // Two sections under one heading are one node's, read one after the other
    const had = node && sections.get(node);
    if (!node) {
      loose.push(s);
    } else if (had) {
      sections.set(node, {
        ...had,
        heading: had.heading || heading,
        ...((had.change || s.change) && { change: "~" as const }),
        lines: [...had.lines, " ", ...lines],
      });
    } else {
      sections.set(node, s);
    }
  }
  const chips = onlyChips(doc, m.tree);
  const changed = new Set(
    m.order.filter(
      (id) =>
        !chips.has(id) &&
        (touched(m.byId.get(id)!) || !!sections.get(id)?.change)
    )
  );
  return {
    doc,
    m,
    sections,
    loose,
    changed,
    chips,
    links: Map.groupBy(
      r.links.filter((l) => l.doc === doc.path),
      (l) => l.node
    ),
    parts: Map.groupBy(
      (r.parts ?? []).filter((x) => x.doc === doc.path),
      (x) => x.node
    ),
    must: mustRead(m.tree, doc.pairs),
  };
}

/** The repo whose commits stand for a change's: the first it changes, as one merged there already has none. */
export const repoShown = ({ repos }: Pick<Review, "repos">) =>
  repos.find((x) => x.base !== x.head) ?? repos[0];

const spared = new WeakMap<Review, Map<string, NeedlessKind>>();
/** Why each change that needs no node needs none, by the change's key. */
export function needlessOf(r: Review) {
  let by = spared.get(r);
  if (!by) {
    by = new Map(
      (r.needless ?? []).flatMap((n) =>
        (n.hunks.length ? n.hunks : [-1]).map(
          (i) => [hk(n.file, i), n.why] as const
        )
      )
    );
    spared.set(r, by);
  }
  return by;
}

/** A review in numbers: flows it changed, files, lines added and removed, and its flags by kind: the `open` ones, all unless given. */
export function stats(r: Review, open: readonly Flag[] = r.flags) {
  let added = 0;
  let removed = 0;
  for (const f of r.files) {
    for (const h of f.hunks) {
      for (const l of h.lines) {
        if (l[0] === "+") {
          added++;
        } else if (l[0] === "-") {
          removed++;
        }
      }
    }
  }
  const flags: Partial<Record<FlagKind, number>> = {};
  for (const f of open) {
    flags[f.kind] = (flags[f.kind] ?? 0) + 1;
  }
  return {
    flows: r.docs.filter((d) => d.status !== "unchanged").length,
    docs: r.docs.length,
    files: r.files.length,
    added,
    removed,
    flags,
    flagCount: open.length,
  };
}

/** The docs their root can't reach, as the core marks them (`Flow.loose`): each repo's root doc decides for its docs, and with no root doc none is loose, as the review flags none. */
export const looseOf = (cat: Catalog) =>
  new Set(cat.flows.flatMap((f) => (f.loose ? [f.path] : [])));

/** A hunk's key. */
export const hk = (file: string, hunk: number) => `${file}\u0000${hunk}`;

/** Lines of a hunk as drawn, with git's no-newline notes left out. */
export const body = (lines: string[]) => lines.filter((l) => l[0] !== "\\");
