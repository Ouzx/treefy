import type { Review } from "@treefy/core";

import type { DocView } from "../../shared/derive";
import { byReading, codeCalls, nodeCalls, worst } from "../../shared/first";
import type { Units } from "../../shared/marks";
import { weigh } from "../../shared/weigh";
import type { Weight } from "../../shared/weigh";
import type { Anchor, Call, Doubted, Tour } from "../../types";
import { changesAt, changesFor } from "../review/cards";
import type { Item } from "../review/cards";
import { covers, joined, marksOf as marksIn, partsOf } from "../review/one";
import type { Joined, One } from "../review/one";
import { short } from "../review/Review";
import type { News } from "../review/since";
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
}

const before = new WeakMap<DocView, ReadonlyMap<string, string>>();
/** The lines a doc's reworded and moved nodes had before the change, by their ids after it: the two are one node, read once. */
export function wasOf(v: DocView) {
  let was = before.get(v);
  if (!was) {
    const all = new Map<string, string>();
    const walk = (list: readonly Joined[]) => {
      for (const x of list) {
        if (x.was !== undefined) {
          all.set(x.id, x.was);
        }
        walk(x.kids);
      }
    };
    walk(joined(v));
    was = all;
    before.set(v, was);
  }
  return was;
}
/** What there is to review in a node, before and after: its words' marks and its code's, once each; undefined for none. */
export function marksOf(v: DocView, id: string, u: Units) {
  const keys = [id, wasOf(v).get(id)].flatMap(
    (x) => (x !== undefined && u.node.get(`${v.doc.path}#${x}`)) || []
  );
  return keys.length ? [...new Set(keys)] : undefined;
}
/** The code changes of a node, those its line before named with them. */
function changesOf(r: Review, v: DocView, id: string) {
  const was = wasOf(v).get(id);
  const now = changesAt(r, v, id);
  const have = new Set(now.map((x) => x.key));
  return was === undefined
    ? now
    : [...now, ...changesAt(r, v, was).filter((x) => !have.has(x.key))];
}

/** What a step read is remembered by: its title and place, never its number, as a fresh tour or pre-review puts another there. */
export const stepId = ({ title, at }: Pick<Step, "title" | "at">) =>
  JSON.stringify([title, at]);

/** A step apart from every other of its walk, one of the same title and place too, wherever it is in it. */
export const turnOf = (steps: readonly Step[], i: number) => {
  const id = stepId(steps[i]!);
  return `${steps.slice(0, i).filter((s) => stepId(s) === id).length}${id}`;
};
/**
 * Where the step read is in the walk made again: the same one, else one on its place, as a tour just written has its own titles; else the
 * nearest to it in the walk it was in, `from`, that's still there; else `at`.
 */
export function stayedOn(
  steps: readonly Step[],
  was: Step,
  at: number,
  from: readonly Step[] = []
) {
  const place = JSON.stringify(was.at);
  const find = (id: string) => steps.findIndex((s) => stepId(s) === id);
  const same = find(stepId(was));
  const near = steps.findIndex((s) => JSON.stringify(s.at) === place);
  if (same !== -1 || near !== -1) {
    return same === -1 ? near : same;
  }
  const i = from.indexOf(was);
  const beside = [
    ...from.slice(i + 1),
    ...from.slice(0, Math.max(0, i)).reverse(),
  ];
  return beside.map((s) => find(stepId(s))).find((k) => k !== -1) ?? at;
}

/**
 * The walk since your last check: a step whose every change is old to you is out, as is one with nothing to mark that you had read
 * (`had`); one with some of it old holds the rest.
 */
export function stepsSince(
  steps: readonly Step[],
  news: News,
  u: Units,
  had: (s: Step) => boolean
): Step[] {
  const fresh = (k: string) => !news.old.has(k);
  const items = (list: readonly Item[]) =>
    list.filter((x) => fresh(u.change.get(x.key) ?? ""));
  return steps.flatMap((s) => {
    const keys = s.keys.filter(fresh);
    if (s.keys.length ? !keys.length : had(s)) {
      return [];
    }
    if (keys.length === s.keys.length) {
      return [s];
    }
    const { parts, folds } = s;
    return [
      {
        ...s,
        keys,
        items: items(s.items),
        ...(parts && {
          parts: parts
            .filter((p) => marksOf(s.v!, p.node, u)?.some(fresh))
            .map((p) => ({ ...p, items: items(p.items) })),
        }),
        ...(folds && {
          folds: folds.flatMap((f) => {
            const its = items(f.items);
            const of = new Set(its.map((x) => x.f.path));
            return its.length
              ? [
                  {
                    ...f,
                    items: its,
                    keys: f.keys.filter(fresh),
                    files: f.files.filter((x) => of.has(x.path)),
                  },
                ]
              : [];
          }),
        }),
      },
    ];
  });
}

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
    // A node reworded is there twice, its line before and its line now, by one name: the one the change leaves
    const named =
      v && s.at.node !== undefined
        ? [...v.m.names].flatMap(([id, n]) => (n === s.at.node ? [id] : []))
        : [];
    const node =
      named.find((id) => v!.m.byId.get(id)!.diff !== "-") ?? named[0];
    let items: Item[] = [];
    if (v && node !== undefined) {
      items = changesOf(r, v, node);
    } else if (s.at.file) {
      const [a, b] = s.at.lines ?? [0, Number.POSITIVE_INFINITY];
      items = changesFor("file", r, s.at.file).filter((x) => {
        const h = x.i >= 0 ? x.f.hunks[x.i] : undefined;
        return !h || (h.new <= b && h.new + Math.max(h.newLines, 1) - 1 >= a);
      });
    }
    const keys =
      v && node !== undefined
        ? (marksOf(v, node, u) ?? [])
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
 * first among it, then nodes changed in their docs alone, wiring and tests), its ✓ last (shared/first.ts#byReading); its chapter says
 * why it sits where it does. Ties keep the flows' order, as the root tree draws them.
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
    const gone = new Set(wasOf(v).values());
    for (const id of v.m.order) {
      const keys = gone.has(id) ? undefined : marksOf(v, id, u);
      if (!keys) {
        continue;
      }
      const label = v.m.names.get(id) ?? id;
      const items = changesOf(r, v, id);
      const w = weigh(hunksOf(items), !items.length);
      const first = firstOf(items, keys, u, pre, doubted, {
        doc: v.doc.path,
        label,
      });
      out.push({
        title: short(label),
        text: "",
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
    changesFor("loose", r),
    (x) => x.f.path
  )) {
    const w = weigh(hunksOf(items), false);
    const keys = items.flatMap((x) => u.change.get(x.key) ?? []);
    const first = firstOf(items, keys, u, pre, doubted);
    out.push({
      title: `${path.split("/").pop()}: code with no node`,
      text: "",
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

/** The step that reads a node of the one tree: the one of that node, else the first that holds a change of its own, else of what's under it; -1 where none does. */
export function stepOf(steps: readonly Step[], o: One): number {
  const at = partsOf(o);
  const holds = (keys: readonly string[]) => (s: Step) =>
    s.keys.some((k) => keys.includes(k));
  const tries = [
    (s: Step) =>
      at.some(
        ({ v, id }) =>
          s.v?.doc.path === v.doc.path &&
          (s.node === id || s.parts?.some((x) => x.node === id))
      ),
    holds(o.own),
    holds(marksIn(covers(o, true))),
  ];
  return tries.reduce((i, is) => (i === -1 ? steps.findIndex(is) : i), -1);
}
