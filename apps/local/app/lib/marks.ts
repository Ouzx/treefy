import { textOf } from "@treefy/core";
import type { FileChange, Hunk, Review } from "@treefy/core";

import { hk } from "./derive";
import type { DocView } from "./derive";

/** A short hash of a text (FNV-1a), for marks that last only while what they mark stays the same. */
export const hash = (s: string) => {
  let h = 0x81_1c_9d_c5;
  for (let i = 0; i < s.length; i++) {
    h = Math.imul(h ^ s.charCodeAt(i), 0x01_00_01_93);
  }
  return (h >>> 0).toString(36);
};

/** A code change's mark: its file and what its lines say, so a new commit that leaves it alone keeps it reviewed, and one that changes it doesn't. */
export const changeMark = (f: FileChange, i: number) =>
  `c:${f.path}:${i < 0 ? f.status : hash(f.hunks[i]!.lines.join("\n"))}`;

/** A node's own mark, for a node whose change is in its doc alone: the doc, its name, and what its line, notes and section say. */
export function nodeMark(v: DocView, id: string) {
  const n = v.m.byId.get(id)!;
  const text = [
    `${n.diff ?? " "}${textOf(n.spans)}`,
    ...n.notes.map((x) => `${x.diff ?? " "}${textOf(x.spans)}`),
    ...(v.sections.get(id)?.lines ?? []),
  ].join("\n");
  return `n:${v.doc.path}#${v.m.names.get(id) ?? id}:${hash(text)}`;
}

/** What there is to review in a change, as marks: each code change, and each node's change in its doc that no code backs. */
export interface Units {
  /** Each code change's mark, by its key (`hk`). */
  change: Map<string, string>;
  /** The marks a reviewable node stands for, by `doc#id`: its code changes, else its own. */
  node: Map<string, string[]>;
  /** Each doc's marks: its nodes', once each. */
  doc: Map<string, string[]>;
  /** The code changes no node explains. */
  loose: string[];
  all: string[];
  /** Each code change's file and lines, by its mark: what a mark remembers of what it marked. */
  lines: Map<string, { file: string; lines: string[] }>;
}

export function units(r: Review, views: DocView[]): Units {
  const change = new Map<string, string>();
  const lines = new Map<string, { file: string; lines: string[] }>();
  for (const f of r.files) {
    for (const i of f.hunks.length ? f.hunks.map((_, i) => i) : [-1]) {
      change.set(hk(f.path, i), changeMark(f, i));
      if (i >= 0) {
        lines.set(changeMark(f, i), { file: f.path, lines: f.hunks[i]!.lines });
      }
    }
  }
  const node = new Map<string, string[]>();
  const doc = new Map<string, string[]>();
  for (const v of views) {
    const mine = new Set<string>();
    for (const id of v.m.order) {
      const keys = [
        ...new Set(
          v.links
            .filter((l) => l.node === id)
            .flatMap((l) => change.get(hk(l.file, l.hunk)) ?? [])
        ),
      ];
      if (!keys.length && v.changed.includes(id)) {
        keys.push(nodeMark(v, id));
      }
      if (!keys.length) {
        continue;
      }
      node.set(`${v.doc.path}#${id}`, keys);
      for (const k of keys) {
        mine.add(k);
      }
    }
    doc.set(v.doc.path, [...mine]);
  }
  const linked = new Set(r.links.map((l) => hk(l.file, l.hunk)));
  const loose = [...change].flatMap(([k, m]) => (linked.has(k) ? [] : [m]));
  return {
    change,
    node,
    doc,
    loose,
    all: [...new Set([...change.values(), ...[...node.values()].flat()])],
    lines,
  };
}

export type State = "todo" | "part" | "done";

/** How far marks cover a list of them; undefined when there is nothing to review. */
export const stateOf = (
  keys: readonly string[] | undefined,
  marks: ReadonlySet<string>
): State | undefined =>
  keys?.length
    ? keys.every((k) => marks.has(k))
      ? "done"
      : keys.some((k) => marks.has(k))
        ? "part"
        : "todo"
    : undefined;

export const count = (keys: readonly string[], marks: ReadonlySet<string>) =>
  keys.reduce((n, k) => n + (marks.has(k) ? 1 : 0), 0);

/** How much of a list marks cover, 0 to 1. */
export const shareOf = (
  keys: readonly string[] | undefined,
  marks: ReadonlySet<string>
) => (keys?.length ? count(keys, marks) / keys.length : 0);

/** Where a hunk is, in words: the lines it holds after the change, or the ones it removed. */
export function where(h: Hunk | undefined, f: FileChange) {
  if (!h) {
    return f.binary
      ? "Binary file"
      : f.status === "renamed"
        ? "Renamed, no lines changed"
        : "No lines";
  }
  if (h.newLines) {
    return h.newLines === 1
      ? `Line ${h.new}`
      : `Lines ${h.new}–${h.new + h.newLines - 1}`;
  }
  return h.oldLines === 1
    ? `Line ${h.old} removed`
    : `Lines ${h.old}–${h.old + h.oldLines - 1} removed`;
}

/** The lines a hunk spans after the change, for notes and tours; a removal is where it was. */
export const span = (h: Hunk | undefined): [number, number] | undefined =>
  h
    ? [Math.max(1, h.new), Math.max(1, h.new + Math.max(h.newLines, 1) - 1)]
    : undefined;
