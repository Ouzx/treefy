import type { Doubted, FileChange, Review, Tour, TourStep } from "@treefy/core";

import { hk, NEEDLESS, needlessOf } from "./derive";
import type { DocView } from "./derive";
import { codeCalls } from "./first";
import type { Units } from "./marks";
import { ancestors } from "./tree";

/** Why a place needs you: your agent's ✗ and ? calls on it, its doubts there, or that it's must-read. */
export interface Need {
  calls: TourStep[];
  doubts: Doubted[];
  must: boolean;
}

/** The places of a change that need you, each once: nodes by `doc#id`, files no node explains by their path, and calls where nothing changed. */
export interface Needs {
  nodes: ReadonlyMap<string, Need>;
  files: ReadonlyMap<string, Need>;
  rest: readonly TourStep[];
}

/**
 * Where a change needs you, one place for each thing: a must-read change on its must-read node; a ✗ or a ? on the node it names, or
 * for one on code, a doubt too, on the first node that explains that code, as the trees are drawn, else on its file. The trees mark
 * these places, on the queue's card and in Review+, and the queue counts them, so both say the same.
 */
export function needsOf(
  { files: changed }: Pick<Review, "files">,
  views: readonly DocView[],
  pre: Tour | null | undefined,
  doubted: readonly Doubted[]
): Needs {
  const nodes = new Map<string, Need>();
  const files = new Map<string, Need>();
  const rest: TourStep[] = [];
  const at = (by: Map<string, Need>, key: string) => {
    const need = by.get(key) ?? { calls: [], doubts: [], must: false };
    by.set(key, need);
    return need;
  };
  // The first node that explains each change, by the change's key; and the must-read ones, each on the first such node
  const first = new Map<string, string>();
  const must = new Set<string>();
  for (const v of views) {
    for (const id of v.m.order) {
      for (const l of v.links) {
        const key = hk(l.file, l.hunk);
        if (l.node !== id) {
          continue;
        }
        if (!first.has(key)) {
          first.set(key, `${v.doc.path}#${id}`);
        }
        if (v.must.has(id) && !must.has(key)) {
          must.add(key);
          at(nodes, `${v.doc.path}#${id}`).must = true;
        }
      }
    }
  }
  const placed = (file: string, hunk: number) => {
    const node = first.get(hk(file, hunk));
    return node ? at(nodes, node) : at(files, file);
  };
  /** The file and the change of it a call on code is about: the first its lines meet. */
  const codeOf = (call: Tour, f: FileChange) =>
    f.hunks.length
      ? f.hunks.findIndex((h) => codeCalls(call, f.path, [h]).length > 0)
      : codeCalls(call, f.path).length - 1;
  for (const s of pre?.steps ?? []) {
    if (s.call !== "✗" && s.call !== "?") {
      continue;
    }
    const v = s.at.doc && views.find((x) => x.doc.path === s.at.doc);
    const id = v && [...v.m.names].find(([, name]) => name === s.at.node)?.[0];
    const only = { ...pre!, steps: [s] };
    const f = s.at.file && changed.find((x) => codeOf(only, x) >= 0);
    if (v && id !== undefined) {
      at(nodes, `${v.doc.path}#${id}`).calls.push(s);
    } else if (f) {
      placed(f.path, f.hunks.length ? codeOf(only, f) : -1).calls.push(s);
    } else {
      rest.push(s);
    }
  }
  for (const d of doubted) {
    placed(d.file, d.hunk).doubts.push(d);
  }
  return { nodes, files, rest };
}

/** The nodes of a flow a change touches, by its own words or its code, with the ones above them: what the flow's tree shows of it at first. */
export function touchedIn(v: DocView, u: Pick<Units, "node">) {
  const mine = v.m.order.filter((id) => u.node.has(`${v.doc.path}#${id}`));
  return new Set(mine.flatMap((id) => [...ancestors(id), id]));
}

/** Nodes a change's trees show at first, at most, before they show only what needs you: about a screen of them. */
export const MANY = 40;

/**
 * A change's trees as they show at first: each flow it touches, with the nodes shown (`first`). Past MANY nodes in all, only the flows
 * that need you, or hold what's read now (`lit`), by those nodes and the ones above them, else the first flow's root; the others wait
 * (`rest`).
 */
export function flowsOf(
  views: readonly DocView[],
  u: Pick<Units, "node">,
  needs: Needs,
  lit?: ReadonlySet<string>
) {
  const all = views.flatMap((v) => {
    const touched = touchedIn(v, u);
    return touched.size ? [{ v, first: touched }] : [];
  });
  if (all.reduce((n, { first }) => n + first.size, 0) <= MANY) {
    return { flows: all, rest: [] };
  }
  const flows = all.flatMap(({ v }) => {
    const ids = v.m.order.filter((id) => {
      const at = `${v.doc.path}#${id}`;
      return needs.nodes.has(at) || lit?.has(at);
    });
    const first = new Set(ids.flatMap((id) => [...ancestors(id), id]));
    return ids.length ? [{ v, first }] : [];
  });
  const shown = flows.length
    ? flows
    : all.slice(0, 1).map(({ v }) => ({ v, first: new Set(["0"]) }));
  const has = new Set(shown.map(({ v }) => v));
  return {
    flows: shown,
    rest: all.flatMap(({ v }) => (has.has(v) ? [] : [v])),
  };
}

/** A file with code no node explains: its changes there, by their places in it, and why it needs no node, where it needs none. */
export interface Bare {
  f: FileChange;
  hunks: number[];
  why?: string;
}

/** The code of a change no node explains, by file, the ones that miss their node first: the rest need none, by rule or by their agent's word (`excused`). */
export function bareOf(
  r: Review,
  excused: ReadonlyMap<string, string>
): Bare[] {
  const linked = new Set(r.links.map((l) => hk(l.file, l.hunk)));
  const spare = needlessOf(r);
  const all = r.files.flatMap((f): Bare[] => {
    const hunks = (f.hunks.length ? f.hunks.map((_, i) => i) : [-1]).filter(
      (i) => !linked.has(hk(f.path, i))
    );
    const kinds = hunks.map((i) => spare.get(hk(f.path, i)));
    const why = kinds.every(Boolean)
      ? NEEDLESS[kinds[0]!]
      : excused.get(f.path);
    return hunks.length ? [{ f, hunks, ...(why && { why }) }] : [];
  });
  return [...all.filter((b) => !b.why), ...all.filter((b) => b.why)];
}

/** How many places need you. */
export const needCount = ({ nodes, files, rest }: Needs) =>
  nodes.size + files.size + rest.length;
