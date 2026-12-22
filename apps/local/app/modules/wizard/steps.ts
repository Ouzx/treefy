import type { Review } from "@treefy/core";

import type { DocView } from "../../shared/derive";
import { byReading, codeCalls, nodeCalls, worst } from "../../shared/first";
import type { Units } from "../../shared/marks";
import { weigh } from "../../shared/weigh";
import type { Weight } from "../../shared/weigh";
import type { Anchor, Call, Doubted, Tour } from "../../types";
import { changesFor } from "../review/cards";
import type { Item } from "../review/cards";
import { short } from "../review/Review";
import type { Fold } from "./walk";

/** One stop of a walk through a change: the words for it, the node it is about, the changes to read, and the marks that review it. */
export interface Step {
  title: string;
  text: string;
  at: Anchor;
  v?: DocView;
  node?: string;
  items: Item[];
  keys: string[];
  /** Code the step names that the change leaves alone. */
  place?: { path: string; line?: number; symbol?: string };
  /** The chapter it reads under, when it's not its flow's: in a walk by weight, the core, docs alone, wiring or tests. */
  group?: string;
  /** The pre-review's call on it: on its node, else the worst on its changes. */
  call?: Call;
  /** A doubt of the agent's sits in it, or a must-read change. */
  doubt?: boolean;
  must?: boolean;
  /** A flow's step (walk.ts): its nodes read in it, by id, each with its own changes. */
  parts?: { node: string; items: Item[] }[];
  /** The closing step's groups, each folded to a line (walk.ts). */
  folds?: Fold[];
  /** Review+'s own (modules/plus/steps.ts): the head it's listed under, and a stop that is no step of the change, the task's card or the verdict. */
  part?: string;
  stop?: "card" | "verdict";
}

/** What a step read is remembered by: its title and place, never its number, as a fresh tour or pre-review puts another there. */
export const stepId = ({ title, at }: Pick<Step, "title" | "at">) =>
  JSON.stringify([title, at]);

/** A step's read-first marks: the pre-review's call on its node or its changes, a doubt in them, a must-read change among them. */
function firstOf(
  items: Item[],
  keys: string[],
  u: Units,
  pre: Tour | null | undefined,
  doubted: Doubted[],
  node?: { doc: string; label: string }
) {
  const own = node ? nodeCalls(pre, node.doc, node.label) : [];
  return {
    call: worst(
      (own.length
        ? own
        : items.flatMap((x) =>
            codeCalls(pre, x.f.path, x.i >= 0 ? [x.f.hunks[x.i]!] : undefined)
          )
      ).map((c) => c.call)
    ),
    doubt: items.some((x) =>
      doubted.some((d) => d.file === x.f.path && d.hunk === x.i)
    ),
    must: keys.some((k) => u.must.has(k)),
  };
}

/** A tour's steps against the review: each one's node and changes, found by the node's label and the file's lines. */
export function fromTour(
  t: Tour,
  r: Review,
  views: DocView[],
  u: Units,
  pre: Tour | null | undefined,
  doubted: Doubted[]
): Step[] {
  return t.steps.map((s) => {
    const v = s.at.doc ? views.find((x) => x.doc.path === s.at.doc) : undefined;
    const node =
      v && s.at.node !== undefined
        ? [...v.m.names].find(([, n]) => n === s.at.node)?.[0]
        : undefined;
    let items: Item[] = [];
    if (v && node !== undefined) {
      items = changesFor("node", r, v, node, undefined, true);
    } else if (s.at.file) {
      const [a, b] = s.at.lines ?? [0, Number.POSITIVE_INFINITY];
      items = changesFor("file", r, undefined, undefined, s.at.file).filter(
        (x) => {
          const h = x.i >= 0 ? x.f.hunks[x.i] : undefined;
          return !h || (h.new <= b && h.new + Math.max(h.newLines, 1) - 1 >= a);
        }
      );
    }
    const keys =
      v && node !== undefined
        ? (u.node.get(`${v.doc.path}#${node}`) ?? [])
        : items.flatMap((x) => u.change.get(x.key) ?? []);
    const place =
      s.at.file && !items.length
        ? { path: s.at.file, line: s.at.lines?.[0], symbol: s.at.symbol }
        : undefined;
    return {
      title: s.title,
      text: s.text,
      at: s.at,
      v,
      node,
      items,
      keys,
      place,
      ...firstOf(
        items,
        keys,
        u,
        pre,
        doubted,
        v && s.at.node !== undefined
          ? { doc: v.doc.path, label: s.at.node }
          : undefined
      ),
    };
  });
}

/** The pick that stands for a step's own words above its cards; no change's key looks so. */
export const HEAD = "@head";
const GROUPS: Record<Weight, string> = {
  core: "The core, most changed first",
  doc: "Docs alone",
  wiring: "Wiring and whitespace",
  tests: "Tests",
};
/** The chapters that come before the weights, and after them: what the pre-review, a doubt or a must-read node sends first. */
const FIRST = {
  "✗": "Wrong, says the pre-review",
  "?": "Worth a look, says the pre-review",
  must: "Doubts and must-read",
  "✓": "Fine to skim, says the pre-review",
};
const chapterOf = (
  s: { call?: Call; doubt: boolean; must: boolean },
  w: Weight
) =>
  s.call === "✗" || s.call === "?"
    ? FIRST[s.call]
    : s.doubt || s.must
      ? FIRST.must
      : s.call === "✓"
        ? FIRST["✓"]
        : GROUPS[w];
/** The hunks a step's changes hold, each with its file's path. */
const hunksOf = (items: Item[]) =>
  items.flatMap((x) =>
    x.i >= 0 ? [{ path: x.f.path, lines: x.f.hunks[x.i]!.lines }] : []
  );

/**
 * With no tour written (R11): every node with something to review, and the code no node explains by file. The pre-review's ✗ first,
 * then its ?, then the steps with a doubt or a must-read change, then the rest by weight (the core, the step whose code changed most
 * first among it, then nodes changed in their docs alone, wiring and tests), its ✓ last (shared/first.ts#byReading); each step says why
 * it sits where it does. Ties keep the flows' order, as the root tree draws them.
 */
export function autoTour(
  r: Review,
  views: DocView[],
  u: Units,
  rank: Map<string, number>,
  pre: Tour | null | undefined,
  doubted: Doubted[]
): Step[] {
  const out: (Step & {
    kind: Weight;
    weight: number;
    doubt: boolean;
    must: boolean;
  })[] = [];
  for (const v of [...views].sort(
    (a, b) => (rank.get(a.doc.path) ?? 1e9) - (rank.get(b.doc.path) ?? 1e9)
  )) {
    for (const id of v.m.order) {
      const keys = u.node.get(`${v.doc.path}#${id}`);
      if (!keys) {
        continue;
      }
      const label = v.m.names.get(id) ?? id;
      const items = changesFor("node", r, v, id, undefined, true);
      const w = weigh(hunksOf(items), !items.length);
      const first = firstOf(items, keys, u, pre, doubted, {
        doc: v.doc.path,
        label,
      });
      out.push({
        title: short(label),
        text: w.why,
        at: { doc: v.doc.path, node: label },
        v,
        node: id,
        items,
        keys,
        group: chapterOf(first, w.kind),
        ...w,
        ...first,
      });
    }
  }
  for (const [path, items] of Map.groupBy(
    changesFor("loose", r, undefined, undefined, undefined),
    (x) => x.f.path
  )) {
    const w = weigh(hunksOf(items), false);
    const keys = items.flatMap((x) => u.change.get(x.key) ?? []);
    const first = firstOf(items, keys, u, pre, doubted);
    out.push({
      title: `${path.split("/").pop()}: code with no node`,
      text: `${w.why} No tree doc names this code.`,
      at: { file: path },
      items,
      keys,
      group: chapterOf(first, w.kind === "doc" ? "wiring" : w.kind),
      ...w,
      ...first,
    });
  }
  return out.sort(byReading);
}
