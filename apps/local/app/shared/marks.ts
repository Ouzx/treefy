import { changeMark, chipsIn, hash, span, wordMarks } from "@treefy/core";
import type { FileChange, Hunk, Review } from "@treefy/core";

import { hk } from "./derive";
import type { DocView } from "./derive";

export { changeMark, hash, span };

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
  /** The path a renamed file had, by the mark of each of its changes, with its own: a check of it is of that rename. */
  from: Map<string, { file: string; from: string }>;
  /** Where each node's changed words are, by their mark. */
  words: Map<string, { v: DocView; id: string }>;
  /** Each changed file's marks, by its path: a code file's changes, a tree doc's changed nodes; by none, `chips`. Review's progress counts these. */
  files: Map<string, string[]>;
  /** The nodes whose chips alone changed, and the one mark they're checked by. */
  chips?: { mark: string; nodes: { v: DocView; id: string }[] };
  /** The must-read changes' marks, of code and of a must-read node's words, as the core's checksOf has them: each checked by its own check alone (shared/first.ts#bulk). */
  must: Set<string>;
}

export function units(r: Review, views: DocView[]): Units {
  const change = new Map<string, string>();
  const lines = new Map<string, { file: string; lines: string[] }>();
  const from = new Map<string, { file: string; from: string }>();
  const files = new Map<string, string[]>();
  const put = (path: string, key: string) => {
    const keys = files.get(path);
    if (keys) {
      keys.push(key);
    } else {
      files.set(path, [key]);
    }
  };
  for (const f of r.files) {
    for (const i of f.hunks.length ? f.hunks.map((_, i) => i) : [-1]) {
      const mark = changeMark(f, i);
      change.set(hk(f.path, i), mark);
      put(f.path, mark);
      if (f.from) {
        from.set(mark, { file: f.path, from: f.from });
      }
      if (i >= 0) {
        lines.set(mark, { file: f.path, lines: f.hunks[i]!.lines });
      }
    }
  }
  const said = new Map<string, { v: DocView; id: string }>();
  const must = new Set<string>();
  const node = new Map<string, string[]>();
  const doc = new Map<string, string[]>();
  for (const v of views) {
    const mine = new Set<string>();
    // Words are read too, whatever other node their code was read and checked under
    const words = Map.groupBy(wordMarks(v.doc, v.m.tree), (w) => w.node);
    for (const id of v.m.order) {
      const keys = [
        ...new Set(
          (v.links.get(id) ?? []).flatMap(
            (l) => change.get(hk(l.file, l.hunk)) ?? []
          )
        ),
      ];
      for (const { mark } of words.get(id) ?? []) {
        keys.push(mark);
        put(v.doc.path, mark);
        said.set(mark, { v, id });
      }
      if (v.must.has(id)) {
        for (const k of keys) {
          must.add(k);
        }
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
  const alone = chipsIn(r);
  const chips = alone && {
    mark: alone.mark,
    nodes: alone.nodes.flatMap(({ doc: path, node: id }) => {
      const v = views.find((x) => x.doc.path === path);
      return v ? [{ v, id }] : [];
    }),
  };
  if (chips) {
    put("", chips.mark);
  }
  const linked = new Set(r.links.map((l) => hk(l.file, l.hunk)));
  const loose = [...change].flatMap(([k, m]) => (linked.has(k) ? [] : [m]));
  return {
    change,
    node,
    doc,
    loose,
    all: [
      ...new Set([
        ...change.values(),
        ...[...node.values()].flat(),
        ...(chips ? [chips.mark] : []),
      ]),
    ],
    lines,
    from,
    words: said,
    files,
    ...(chips && { chips }),
    must,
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
