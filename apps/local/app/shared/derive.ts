import { mustRead, reach } from "@treefy/core";
import type {
  Catalog,
  DocChange,
  Flag,
  Link,
  NeedlessKind,
  Review,
  SectionChange,
} from "@treefy/core";

import { model, places, touched } from "./tree";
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
export const KIND_ORDER: FlagKind[] = [
  "unexplained",
  "unbacked",
  "stale",
  "orphan",
  "unreachable",
  "overlap",
];

/**
 * The flag after the one named, in the order Flags lists them (by kind), around the end: going on, the first `open` one; going back,
 * the one before. With none named, the first, or going back the last.
 */
export function flagAfter(
  flags: readonly Flag[],
  from: string | undefined,
  open: (f: Flag) => boolean,
  back = false
) {
  const list = KIND_ORDER.flatMap((k) => flags.filter((f) => f.kind === k));
  const n = list.length;
  const at = list.findIndex((f) => f.text === from);
  // From the one after it (before it, going back) around to itself
  const start = back ? (at === -1 ? n : at) - 1 : at + 1;
  return Array.from(
    { length: n },
    (_, k) => list[(start + (back ? -k : k) + 2 * n) % n]!
  ).find(open);
}

/** A changed tree doc as the review pane reads it. */
export interface DocView {
  doc: DocChange;
  m: TreeModel;
  /** Sections by node id; orphan sections (no node) apart. */
  sections: Map<string, SectionChange>;
  loose: SectionChange[];
  /** Nodes whose line, notes, gap or section changed. */
  changed: string[];
  flags: Map<string, Flag[]>;
  docFlags: Flag[];
  links: Link[];
  /** Its must-read nodes' ids: a marker the legend names must read, and every node under it. */
  must: Set<string>;
}

export function docView(r: Review, doc: DocChange): DocView {
  const m = model(doc.tree);
  const sections = new Map<string, SectionChange>();
  const loose: SectionChange[] = [];
  for (const s of doc.sections) {
    s.node ? sections.set(s.node, s) : loose.push(s);
  }
  const changed = m.order.filter(
    (id) => touched(m.byId.get(id)!) || !!sections.get(id)?.change
  );
  const flags = new Map<string, Flag[]>();
  const docFlags: Flag[] = [];
  for (const f of r.flags) {
    if (!("doc" in f) || f.doc !== doc.path) {
      continue;
    }
    if ("node" in f) {
      flags.set(f.node, [...(flags.get(f.node) ?? []), f]);
    } else {
      docFlags.push(f);
    }
  }
  return {
    doc,
    m,
    sections,
    loose,
    changed,
    flags,
    docFlags,
    links: r.links.filter((l) => l.doc === doc.path),
    must: mustRead(m.tree),
  };
}

/** The repo whose commits stand for a change's: the first it changes, as one merged there already has none. */
export const repoShown = ({ repos }: Pick<Review, "repos">) =>
  repos.find((x) => x.base !== x.head) ?? repos[0];

/** What each kind of code that needs no node is, for people. */
export const NEEDLESS: Record<NeedlessKind, string> = {
  tests: "a test",
  docs: "words alone",
  submodules: "a submodule's pointer",
  styles: "styles",
  generated: "generated",
  versions: "versions alone",
  imports: "imports alone",
};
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

/**
 * The tree docs in numbers, as Overview shows them: their nodes, the code places they name and in how many files, each file's flows
 * (where a PR whose branch isn't here sits), the docs the roots reach (counted only once a repo has a root doc), the ones they can't,
 * and the flows changed in more than one place.
 */
export function factsOf(cat: Catalog) {
  let nodes = 0;
  let refs = 0;
  const byFile = new Map<string, string[]>();
  for (const f of cat.flows) {
    const m = model(f.tree);
    nodes += m.order.length;
    for (const n of m.byId.values()) {
      for (const pl of places(n)) {
        refs++;
        const list = byFile.get(pl.path) ?? [];
        if (!list.includes(f.title)) {
          byFile.set(pl.path, [...list, f.title]);
        }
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
  const cut = looseOf(cat);
  const loose = cat.flows.filter((f) => cut.has(f.path));
  const overlaps = cat.flows.filter((f) => f.variants.length > 1);
  return {
    nodes,
    refs,
    files: byFile.size,
    byFile,
    rooted,
    reached: reached.size,
    loose,
    overlaps,
  };
}

/**
 * A file a doc names, by its path from the workspace's top: a repo's docs name its files from its own top, so from the doc's folder up,
 * the first place that has it; as written where none does.
 */
export function placeIn(files: ReadonlySet<string>, doc: string, path: string) {
  for (
    let at = doc.lastIndexOf("/");
    at > 0;
    at = doc.lastIndexOf("/", at - 1)
  ) {
    const own = `${doc.slice(0, at)}/${path}`;
    if (files.has(own)) {
      return own;
    }
  }
  return path;
}

/** A flag's words without the doc and node it is shown under; git's "hunk" said as the app says it, a change. The PR body keeps the core's words. */
export const flagWords = (f: Flag, names?: Map<string, string>) => {
  const node = "node" in f && names?.get(f.node);
  const pre = "doc" in f ? `${f.doc} › ${node ?? ""}`.trimEnd() : "";
  const text =
    node && f.text.startsWith(`${pre}: `)
      ? f.text.slice(pre.length + 2)
      : "doc" in f && f.text.startsWith(`${f.doc}: `)
        ? f.text.slice(f.doc.length + 2)
        : f.text;
  return text.replaceAll(
    /\b(\d+) hunks?\b/g,
    (_, n: string) => `${n} change${n === "1" ? "" : "s"}`
  );
};

/** A hunk's key. */
export const hk = (file: string, hunk: number) => `${file}\u0000${hunk}`;

/** Lines of a hunk as drawn, with git's no-newline notes left out. */
export const body = (lines: string[]) => lines.filter((l) => l[0] !== "\\");
