import type { DocDiff } from "../doc";
import type { FileChange, Status } from "../git";
import type { Diff } from "../parse";
import type { Needless } from "./needless";

/**
 * What to review: a branch's commits since it left its base (in the repo and each submodule that has it), a worktree's uncommitted
 * changes, or one commit; with `from`, the commits after `from` up to `rev`, as one change. A branch's `bases` name, per repo
 * ('' for the top, else the submodule's path as the review names it), the branch its PR merges into.
 */
export type Target =
  | { kind: "branch"; name: string; bases?: Record<string, string> }
  | { kind: "worktree"; path: string }
  | { kind: "commit"; rev: string; from?: string };

/** A repo a review compared: its folder relative to the one reviewed ('' for it), its base commit, and its head ('' for the working tree). */
export interface Repo {
  path: string;
  base: string;
  head: string;
}

/** A node that opens another tree doc in place: its id, the doc's path, and after `#` the label of the one node it opens. */
export interface Attach {
  node: string;
  doc: string;
  at?: string;
}

/** A tree doc the change touched, or one whose nodes explain a hunk of it: its path, how it changed, its title, its tree and section diffs, and what its nodes attach. */
export interface DocChange extends DocDiff {
  path: string;
  from?: string;
  status: Status | "unchanged";
  title: string;
  attach: Attach[];
}

/**
 * A hunk (its index in its file's hunks; -1 for a file with none) and a node that explains it (its id in the doc's diff tree), by the
 * reference that ties them. A link by symbol says where the symbol is: its first and last line, in the file after the change ('+')
 * or before it ('-'), so a view can go to that part of a long hunk.
 */
export interface Link {
  file: string;
  hunk: number;
  doc: string;
  node: string;
  ref: string;
  by: "symbol" | "path";
  lines?: { side: Diff; first: number; last: number };
}

/**
 * The lines a node's part is (FORMAT.md, Part), as the code it names by its own words resolves them, in the file after the change ('+'),
 * a removed node's in the file before it ('-'); and whether the change touches them. One that fits no place, or two, is a flag instead.
 */
export interface Part {
  doc: string;
  node: string;
  ref: string;
  file: string;
  side: Diff;
  first: number;
  last: number;
  changed: boolean;
}

/** What a machine can tell before anyone reads; `text` says it in a line. */
export type Flag =
  | {
      kind: "unexplained";
      file: string;
      hunks: number[];
      text: string;
      /** A must-read node names the file: no answer in a PR body closes it. */
      must?: true;
    }
  | { kind: "unbacked"; doc: string; node: string; text: string }
  | { kind: "stale"; doc: string; node: string; ref: string; text: string }
  | { kind: "orphan"; doc: string; heading: string; text: string }
  | { kind: "unreachable"; doc: string; text: string }
  | {
      kind: "overlap";
      doc: string;
      worktree: string;
      branch?: string;
      text: string;
    };

/** One review: the tree docs a change touches, its code changes, the links between them, the flags, and the code no node explains nor needs to. */
export interface Review {
  target: Target;
  repos: Repo[];
  docs: DocChange[];
  files: FileChange[];
  links: Link[];
  flags: Flag[];
  /** Each case's own lines, by the docs' order; this and what's under it left out when there are none. */
  parts?: Part[];
  needless?: Needless[];
}

/** Something to review here: a branch (across the repo and its submodules) or a worktree with uncommitted changes, and the tree docs it changes. */
export interface Variant {
  id: string;
  target: Target;
  label: string;
  repos: string[];
  docs: string[];
}

/** A tree doc: its tree as the working tree holds it (or the variant that adds it), what its nodes attach, and the variants that change it. */
export interface Flow {
  path: string;
  title: string;
  tree: string;
  attach: Attach[];
  /** The code places its sections name, by their paths as written, each time one does; left out when none does. */
  named?: string[];
  variants: string[];
  /** Its root, its own repo's root doc or the nearest one's around it, can't reach it. */
  loose?: true;
}

/** What there is to review here: the tree shown first, each repo's root doc, the variants, and every flow. */
export interface Catalog {
  root?: string;
  roots?: string[];
  variants: Variant[];
  flows: Flow[];
}

/** A tree doc, and its nodes that name given files: each node's label and the references that name them. */
export interface Naming {
  path: string;
  title: string;
  /** Each node that names a given file: its name as every command takes it (`<doc>#<label>`), its references that do, and whether it's must-read (`mustRead`). */
  nodes: {
    id: string;
    at: string;
    label: string;
    refs: string[];
    must?: true;
  }[];
}
