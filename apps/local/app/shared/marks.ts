import { changeMark, hash, mustReads, span, textOf } from "@treefy/core";
import type { FileChange, Hunk, Review } from "@treefy/core";

import { hk } from "./derive";
import type { DocView } from "./derive";

export { changeMark, hash, span };

/** A node's own mark, for a node whose words changed: the doc, its name, and what its line, notes and section say. */
export function nodeMark(v: DocView, id: string) {
  const n = v.m.byId.get(id)!;
  const text = [
    `${n.diff ?? " "}${textOf(n.spans)}`,
    ...n.notes.map((x) => `${x.diff ?? " "}${textOf(x.spans)}`),
    ...(v.sections.get(id)?.lines ?? []),
  ].join("\n");
  return `n:${v.doc.path}#${v.m.names.get(id) ?? id}:${hash(text)}`;
}

/** The mark of a doc's words that no node holds, once some of them changed: they're read with its first node. */
const looseMark = (v: DocView) =>
  v.loose.some((s) => s.change)
    ? `n:${v.doc.path}#:${hash(v.loose.flatMap((s) => [s.heading, ...s.lines]).join("\n"))}`
    : undefined;

/** What there is to review in a change, as marks: each code change, and each change of a node's words in its doc. */
export interface Units {
  /** Each code change's mark, by its key (`hk`). */
  change: Map<string, string>;
  /** The marks a reviewable node stands for, by `doc#id`: its code changes, and its own where its words changed. */
  node: Map<string, string[]>;
  /** Each doc's marks: its nodes', once each. */
  doc: Map<string, string[]>;
  /** The code changes no node explains. */
  loose: string[];
  all: string[];
  /** Each code change's file and lines, by its mark: what a mark remembers of what it marked. */
  lines: Map<string, { file: string; lines: string[] }>;
  /** Each changed file's marks, by its path: a code file's changes, a tree doc's changed nodes. Review's progress counts these. */
  files: Map<string, string[]>;
  /** The must-read code changes' marks: each checked by its own check alone (shared/first.ts#bulk). */
  must: Set<string>;
}

export function units(r: Review, views: DocView[]): Units {
  const change = new Map<string, string>();
  const lines = new Map<string, { file: string; lines: string[] }>();
  const files = new Map<string, string[]>();
  const put = (path: string, key: string) =>
    files.set(path, [...(files.get(path) ?? []), key]);
  for (const f of r.files) {
    for (const i of f.hunks.length ? f.hunks.map((_, i) => i) : [-1]) {
      change.set(hk(f.path, i), changeMark(f, i));
      put(f.path, changeMark(f, i));
      if (i >= 0) {
        lines.set(changeMark(f, i), { file: f.path, lines: f.hunks[i]!.lines });
      }
    }
  }
  const node = new Map<string, string[]>();
  const doc = new Map<string, string[]>();
  for (const v of views) {
    const mine = new Set<string>();
    const [first] = v.m.order;
    for (const id of v.m.order) {
      const keys = [
        ...new Set(
          v.links
            .filter((l) => l.node === id)
            .flatMap((l) => change.get(hk(l.file, l.hunk)) ?? [])
        ),
      ];
      // Its words are read too, whatever other node its code was read and checked under
      const words = [
        v.changed.includes(id) ? nodeMark(v, id) : undefined,
        id === first ? looseMark(v) : undefined,
      ].filter((k) => k !== undefined);
      for (const k of words) {
        keys.push(k);
        put(v.doc.path, k);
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
    files,
    must: mustReads(r),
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

/** A list's changes by file, each with its mark: what a pane listing some of them counts as files. */
export function filesOf(changes: readonly { path: string; mark?: string }[]) {
  const out = new Map<string, string[]>();
  for (const { path, mark } of changes) {
    if (mark) {
      out.set(path, [...(out.get(path) ?? []), mark]);
    }
  }
  return out;
}

/** How many of these files are reviewed: each one once every change in it is marked. */
export const filesDone = (
  files: ReadonlyMap<string, readonly string[]>,
  marks: ReadonlySet<string>
) => [...files.values()].filter((ks) => ks.every((k) => marks.has(k))).length;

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
