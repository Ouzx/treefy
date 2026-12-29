import type { Review } from "@treefy/core";

import type { DocView } from "../../shared/derive";
import { byReading, codeCalls, nodeCalls, worst } from "../../shared/first";
import type { Units } from "../../shared/marks";
import { weigh } from "../../shared/weigh";
import type { Weight } from "../../shared/weigh";
import type { Anchor, Call, Doubted, Tour } from "../../types";
import { algosOf } from "../review/algorithms";
import { changesAt, changesFor } from "../review/cards";
import type { Item } from "../review/cards";
import { covers, joined, marksOf as marksIn, partsOf } from "../review/one";
import type { One } from "../review/one";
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
  /** A flow's step (walk.ts): its nodes read in it, by id, each with its own changes, and its cases. */
  parts?: { node: string; items: Item[]; cases?: readonly string[] }[];
  /** The cases of the algorithm its node names the function of, by their ids: read with it as one (review/algorithms.ts). */
  cases?: readonly string[];
  /** What the tour says of the same algorithm in the steps after, read here with it. */
  more?: { title: string; text: string }[];
  /** The closing step's groups, each folded to a line (walk.ts). */
  folds?: Fold[];
}

const before = new WeakMap<DocView, ReadonlyMap<string, string>>();
/** The lines a doc's renamed, reworded and moved nodes had before the change, by their ids after it (`DocDiff.pairs`): the two are one node, read once. */
export function wasOf(v: DocView) {
  let was = before.get(v);
  if (!was) {
    was = new Map(v.doc.pairs?.map(([before, now]) => [now, before]));
    before.set(v, was);
  }
  return was;
}
/** What a node goes by in what your agent says of the change: its name, and the one it had where the change gave it another. */
export const labelsOf = (v: DocView, id: string) => [
  ...new Set(
    [id, wasOf(v).get(id)].flatMap((x) =>
      x === undefined ? [] : [v.m.names.get(x) ?? x]
    )
  ),
];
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

const headsBy = new WeakMap<DocView, ReadonlyMap<string, string>>();
/** The node a case is read with, by their ids; none for a node by itself. */
export function readWith(v: DocView, id: string) {
  let heads = headsBy.get(v);
  if (!heads) {
    heads = new Map(
      [...algosOf(v, joined(v))].flatMap(([head, { cases }]) =>
        cases.map((c) => [c.id, head] as const)
      )
    );
    headsBy.set(v, heads);
  }
  return heads.get(id);
}
/** What there is to review in a node and the cases read with it: their marks and their code changes, once each. */
function wholeOf(r: Review, v: DocView, id: string, u: Units) {
  const cases = algosOf(v, joined(v))
    .get(id)
    ?.cases.map((c) => c.id);
  const all = [id, ...(cases ?? [])];
  const items = new Map(
    all.flatMap((x) => changesOf(r, v, x)).map((x) => [x.key, x])
  );
  return {
    keys: [...new Set(all.flatMap((x) => marksOf(v, x, u) ?? []))],
    items: [...items.values()],
    ...(cases && { cases }),
  };
}

/** Where a change is read in a walk: its step, by the name it goes by there, the change to land on, and the closing step's group it's in. */
export interface ReadAt {
  key: string;
  name: string;
  step: number;
  fold?: string;
}
/** Each change of a walk by its key, where it's read first. */
export function placesOf(steps: readonly Step[]): ReadonlyMap<string, ReadAt> {
  const out = new Map<string, ReadAt>();
  const put = (items: readonly Item[], at: Omit<ReadAt, "key">) => {
    for (const { key } of items) {
      if (!out.has(key)) {
        out.set(key, { key, ...at });
      }
    }
  };
  for (const [step, s] of steps.entries()) {
    for (const p of s.parts ?? []) {
      put(p.items, { step, name: short(s.v!.m.names.get(p.node) ?? p.node) });
    }
    put(s.items, { step, name: s.title });
    for (const f of s.folds ?? []) {
      put(f.items, { step, name: s.title, fold: f.title });
    }
  }
  return out;
}
/**
 * What a node's step shows: its own changes; or, for a must-read node whose changes are all read in other steps, those, so there's always
 * something to judge it by (ADR-171). Checked in either step, they're checked in both.
 */
export function shownIn(
  r: Review,
  v: DocView,
  id: string,
  items: readonly Item[]
): Item[] {
  return items.length || !v.must.has(id) ? [...items] : changesOf(r, v, id);
}
/** Where a node's changes are read that aren't with it, `items`: each place once, none for one the walk leaves out. */
export const readUnder = (
  r: Review,
  v: DocView,
  id: string,
  items: readonly Item[],
  places: ReadonlyMap<string, ReadAt>
): ReadAt[] => [
  ...new Map(
    changesOf(r, v, id).flatMap((x) => {
      const at = items.some((y) => y.key === x.key)
        ? undefined
        : places.get(x.key);
      return at ? [[`${at.step} ${at.name}`, at] as const] : [];
    })
  ).values(),
];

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
            .filter((p) =>
              [p.node, ...(p.cases ?? [])].some((id) =>
                marksOf(s.v!, id, u)?.some(fresh)
              )
            )
            .map((p) => ({ ...p, items: items(p.items) })),
        }),
        ...(folds && {
          folds: folds.flatMap((f) => {
            const its = items(f.items);
            const of = new Set(its.map((x) => x.f.path));
            const keys = f.keys.filter(fresh);
            return keys.length
              ? [
                  {
                    ...f,
                    items: its,
                    keys,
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
  node?: { doc: string; labels: string[] }
) {
  const own =
    node?.labels.flatMap((label) => nodeCalls(pre, node.doc, label)) ?? [];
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

/**
 * A tour's steps against the review: each one's node and changes, found by the node's label and the file's lines. One on an algorithm's
 * case is a step of the whole algorithm, and what the steps after it say of the same one is read in it.
 */
export function fromTour(
  t: Tour,
  r: Review,
  views: DocView[],
  u: Units,
  pre: Tour | null | undefined,
  doubted: Doubted[]
): Step[] {
  const out: Step[] = [];
  for (const s of t.steps) {
    const v = s.at.doc ? views.find((x) => x.doc.path === s.at.doc) : undefined;
    // A node reworded is there twice, its line before and its line now: the one the change leaves, by either's name
    const named =
      v && s.at.node !== undefined
        ? [...v.m.names].flatMap(([id, n]) => (n === s.at.node ? [id] : []))
        : [];
    const [gone] = named;
    const at =
      named.find((id) => v!.m.byId.get(id)!.diff !== "-") ??
      v?.doc.pairs?.find(([was]) => was === gone)?.[1] ??
      gone;
    const node = v && at !== undefined ? (readWith(v, at) ?? at) : undefined;
    const whole = v && node !== undefined ? wholeOf(r, v, node, u) : undefined;
    const same = whole?.cases && out.find((x) => x.v === v && x.node === node);
    if (same) {
      (same.more ??= []).push({ title: s.title, text: s.text });
      continue;
    }
    let items = whole?.items ?? [];
    if (!whole && s.at.file) {
      const [a, b] = s.at.lines ?? [0, Number.POSITIVE_INFINITY];
      items = changesFor("file", r, s.at.file).filter((x) => {
        const h = x.i >= 0 ? x.f.hunks[x.i] : undefined;
        return !h || (h.new <= b && h.new + Math.max(h.newLines, 1) - 1 >= a);
      });
    }
    const keys = whole?.keys ?? items.flatMap((x) => u.change.get(x.key) ?? []);
    const place =
      s.at.file && !items.length
        ? { path: s.at.file, line: s.at.lines?.[0], symbol: s.at.symbol }
        : undefined;
    out.push({
      title: s.title,
      text: s.text,
      at: s.at,
      v,
      node,
      items,
      keys,
      place,
      ...(whole?.cases && { cases: whole.cases }),
      ...firstOf(
        items,
        keys,
        u,
        pre,
        doubted,
        v && s.at.node !== undefined
          ? { doc: v.doc.path, labels: [s.at.node] }
          : undefined
      ),
    });
  }
  return out;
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
      if (gone.has(id) || readWith(v, id) !== undefined) {
        continue;
      }
      const { keys, items, cases } = wholeOf(r, v, id, u);
      if (!keys.length) {
        continue;
      }
      const label = v.m.names.get(id) ?? id;
      const w = weigh(hunksOf(items), !items.length);
      const first = firstOf(items, keys, u, pre, doubted, {
        doc: v.doc.path,
        labels: [id, ...(cases ?? [])].flatMap((x) => labelsOf(v, x)),
      });
      out.push({
        title: short(label),
        text: "",
        at: { doc: v.doc.path, node: label },
        v,
        node: id,
        items,
        keys,
        ...(cases && { cases }),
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

/** The step that reads a node of the one tree: the one of that node, or of the algorithm it's a case of, else the first that holds a change of its own, else of what's under it; -1 where none does. */
export function stepOf(steps: readonly Step[], o: One): number {
  const at = partsOf(o);
  const holds = (keys: readonly string[]) => (s: Step) =>
    s.keys.some((k) => keys.includes(k));
  const tries = [
    (s: Step) =>
      at.some(
        ({ v, id }) =>
          s.v?.doc.path === v.doc.path &&
          [{ node: s.node, cases: s.cases }, ...(s.parts ?? [])].some(
            (x) => x.node === id || x.cases?.includes(id)
          )
      ),
    holds(o.own),
    holds(marksIn(covers(o, true))),
  ];
  return tries.reduce((i, is) => (i === -1 ? steps.findIndex(is) : i), -1);
}
