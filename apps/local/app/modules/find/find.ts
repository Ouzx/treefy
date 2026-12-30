import { escapeRegExp } from "@treefy/core";
import type { Review, Span } from "@treefy/core";

import { body, hk } from "../../shared/derive";
import { sideRows } from "../../shared/lines";
import { respaced } from "../../shared/moves";
import { model } from "../../shared/tree";

/**
 * Where a line the find reads is: a node's line, note or section line in a flow (a section no node holds, the flow's alone); a line
 * of a change, by its place in its hunk's lines and its number on its side; or a Wizard step's own words.
 */
export type Spot =
  | { kind: "node"; doc: string; title: string; node?: string; name?: string }
  | {
      kind: "code";
      file: string;
      hunk: number;
      i: number;
      n: number;
      sign: "+" | "-" | " ";
    }
  | { kind: "words"; title: string };

/** A line the find reads: its text, where it is, and in the Wizard, its step. */
export interface Line {
  text: string;
  at: Spot;
  step?: number;
}

/** Spans' text as a tree draws it: a code span without its backticks. */
const plain = (list: Span[]): string =>
  list.map((s) => ("spans" in s ? plain(s.spans) : s.text)).join("");

/**
 * Every line a review shows, in its order: each flow's nodes, each with its line, its notes and its section's lines; a section no node
 * holds; then each change's lines, added, removed and left alone. Blank lines are left out.
 */
export function reviewLines(r: Review): Line[] {
  const out: Line[] = [];
  const add = (text: string, at: Spot) =>
    text.trim() && out.push({ text: text.trim(), at });
  for (const d of r.docs) {
    const m = model(d.tree);
    const sections = Map.groupBy(d.sections, (s) => s.node);
    const flow = { kind: "node" as const, doc: d.path, title: d.title };
    for (const id of m.order) {
      const n = m.byId.get(id)!;
      const at = { ...flow, node: id, name: m.names.get(id) };
      for (const t of [plain(n.spans), ...n.notes.map((x) => plain(x.spans))]) {
        add(t, at);
      }
      for (const s of sections.get(id) ?? []) {
        for (const l of s.lines) {
          add(l.slice(1), at);
        }
      }
    }
    for (const s of sections.get(undefined) ?? []) {
      for (const l of s.lines) {
        add(l.slice(1), flow);
      }
    }
  }
  for (const f of r.files) {
    f.hunks.forEach((h, hunk) => {
      let [o, nw] = [h.old, h.new];
      body(h.lines).forEach((l, i) => {
        const sign = l[0] as "+" | "-" | " ";
        const n = sign === "-" ? o : nw;
        o += sign === "+" ? 0 : 1;
        nw += sign === "-" ? 0 : 1;
        if (l.slice(1).trim()) {
          out.push({
            text: l.slice(1),
            at: { kind: "code", file: f.path, hunk, i, n, sign },
          });
        }
      });
    });
  }
  return out;
}

/** A Wizard step as the find reads it: its words, its node in its flow, its changes. */
export interface StepLike {
  title: string;
  text: string;
  v?: { doc: { path: string } };
  node?: string;
  items: { f: { path: string }; i: number }[];
  /** A flow's step: its nodes; the closing step's groups. */
  parts?: { node: string; cases?: readonly string[] }[];
  /** The cases read with its node, by their ids. */
  cases?: readonly string[];
  folds?: { items: { f: { path: string }; i: number }[] }[];
}

/** The lines of the Wizard's steps, in order, each with its step: its title and words, its node's lines, its changes' lines. */
export function stepLines(r: Review, steps: readonly StepLike[]): Line[] {
  const all = reviewLines(r);
  const by = Map.groupBy(all, (l) =>
    l.at.kind === "code"
      ? hk(l.at.file, l.at.hunk)
      : l.at.kind === "node"
        ? `${l.at.doc}#${l.at.node}`
        : ""
  );
  return steps.flatMap((s, step) => [
    ...[s.title, ...s.text.split("\n")]
      .filter((t) => t.trim())
      .map((t) => ({
        text: t.trim(),
        at: { kind: "words" as const, title: s.title },
        step,
      })),
    ...[
      ...(s.v
        ? [
            ...(s.node === undefined ? [] : [s.node, ...(s.cases ?? [])]),
            ...(s.parts ?? []).flatMap((x) => [x.node, ...(x.cases ?? [])]),
          ].flatMap((n) => by.get(`${s.v!.doc.path}#${n}`) ?? [])
        : []),
      ...[...s.items, ...(s.folds ?? []).flatMap((f) => f.items)].flatMap(
        (x) => by.get(hk(x.f.path, x.i)) ?? []
      ),
    ].map((l) => ({ ...l, step })),
  ]);
}

/**
 * What was typed as a pattern, every match of it: its characters as written, in any case unless it holds a capital, as Files'
 * search reads one; undefined when nothing was.
 */
export const pattern = (q: string) =>
  q
    ? new RegExp(escapeRegExp(q), q === q.toLowerCase() ? "gi" : "g")
    : undefined;

/** The lines that hold what was typed, in order: at most `cap`, and whether there were more. */
export function find(lines: readonly Line[], q: string, cap = 500) {
  const re = pattern(q);
  const found: Line[] = [];
  for (const l of re ? lines : []) {
    if (l.text.search(re!) >= 0) {
      if (found.length === cap) {
        return { found, more: true };
      }
      found.push(l);
    }
  }
  return { found, more: false };
}

/**
 * The row a hunk's line `i` draws in (modules/review/Lines.tsx#Lines, shared/Hunk.tsx#Split), so its list can bring it into view: old beside new,
 * the row that holds it on either side; in one column, its place among the lines shown, a removed line that whitespace hidden (`ws`)
 * reads as the added one beside it in that one's row.
 */
export function rowOf(
  lines: readonly string[],
  i: number,
  split: boolean,
  ws: boolean,
  path: string
) {
  if (split) {
    return sideRows(lines).findIndex(([a, b]) => a === i || b === i);
  }
  const same = ws ? respaced(lines, path) : new Map<number, number>();
  const gone = new Set(same.values());
  const to = gone.has(i) ? [...same].find(([, b]) => b === i)![0] : i;
  let k = 0;
  for (let j = 0; j < to; j++) {
    k += gone.has(j) ? 0 : 1;
  }
  return k;
}

/**
 * The row a find's cursor moves to, by 1 or -1, among the rows its list shows, in their order (`listed`, each a match's place among
 * the matches): the next or the one before, around the ends; from none (-1) or a row folded away, the first going down, the last up.
 */
export function cursorTo(listed: readonly number[], at: number, by: 1 | -1) {
  const k = listed.indexOf(at);
  return k === -1
    ? listed[by > 0 ? 0 : listed.length - 1]
    : listed[(k + by + listed.length) % listed.length];
}

/**
 * Where a note's place is among a review's changes, so a press on it goes there: the change of its file that holds its first line
 * after the change, and the lines of that hunk (`i` to `j`, by their place in its body) from it to its last, removed lines between
 * them too; with no lines, the first that read as the words it quotes; else, as for lines no change holds, the file's first change.
 */
export function placeIn(
  files: Review["files"],
  a: { file?: string; lines?: [number, number]; quote?: string }
): { hunk: number; i?: number; j?: number } | undefined {
  const f = a.file ? files.find((x) => x.path === a.file) : undefined;
  if (!f) {
    return undefined;
  }
  const words = a.quote?.split("\n");
  const first = words?.find((w) => w.trim())?.trim();
  for (const [hunk, h] of f.hunks.entries()) {
    const lines = body(h.lines);
    if (a.lines) {
      const [lo, hi] = a.lines;
      let n = h.new;
      const news = lines.map((l) => (l[0] === "-" ? undefined : n++));
      const inside = (x: number | undefined) =>
        x !== undefined && x >= lo && x <= hi;
      const i = news.findIndex(inside);
      if (i !== -1) {
        return { hunk, i, j: news.findLastIndex(inside) };
      }
    } else if (first) {
      const i = lines.findIndex((l) => l.slice(1).includes(first));
      if (i !== -1) {
        return {
          hunk,
          i,
          j: Math.min(lines.length - 1, i + words!.length - 1),
        };
      }
    }
  }
  return { hunk: 0 };
}
