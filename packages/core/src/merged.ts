import { merge, treeSteps } from "./diff";
import { label, treeDoc } from "./doc";
import type { Section, TreeDoc } from "./doc";
import { newDoc } from "./edit";
import { pairsOf } from "./pairs";
import { parse } from "./parse";
import type { Node, Tree } from "./parse";
import { spans, textOf } from "./spans";
import { tidy } from "./tidy";

// Two changes of one tree doc made one, by its nodes and sections and not by its lines: a node drawn last on both sides, or a longer name
// that moves its siblings' leader dots, is no conflict of anyone's

/** What two sides make of a doc: its text, or, where both change one thing in two ways, what those things are called. */
export interface Merged {
  text?: string;
  both: string[];
}

/**
 * What each side's nodes were called before, those that got another name: one node still (`pairsOf`), so what the other side makes of it
 * meets it, and two names given to one are said. By the node, and by the name for its section.
 */
interface Before {
  nodes: Map<Node, string>;
  names: Map<string, string>;
}
function before(b: TreeDoc, was: Tree, d: TreeDoc, tree: Tree): Before {
  const pairs = pairsOf(
    treeSteps(was, tree),
    { doc: b, tree: was },
    { doc: d, tree }
  ).filter(([w, n]) => label(w) !== label(n));
  return {
    names: new Map(pairs.map(([w, n]) => [label(n), label(w)])),
    nodes: new Map(pairs.map(([w, n]) => [n, label(w)])),
  };
}

/** Items by their keys, one that comes again counted. */
function byKey<T>(list: readonly T[], keyOf: (x: T) => string) {
  const seen = new Map<string, number>();
  return new Map(
    list.map((x) => {
      const key = keyOf(x);
      const n = (seen.get(key) ?? 0) + 1;
      seen.set(key, n);
      return [n > 1 ? `${key}\0${n}` : key, x] as const;
    })
  );
}

/**
 * Two sides of a list, by its items' keys: what either adds, takes out or changes. One's order stands, theirs where only they changed it;
 * what the other adds goes after what it stands after there. One taken out here and changed there goes to `clash`.
 */
function sides<T>(
  [base, ours, theirs]: readonly (readonly T[])[],
  /** Its key, by the side it is on: 0 before, 1 ours, 2 theirs. */
  keyOf: (x: T, side: number) => string,
  same: (x: T, y: T) => boolean,
  one: (base: T | undefined, ours: T, theirs: T) => T,
  clash: (x: T) => void
): T[] {
  const [b, o, t] = [base!, ours!, theirs!].map((x, side) =>
    byKey(x, (one) => keyOf(one, side))
  ) as [Map<string, T>, Map<string, T>, Map<string, T>];
  const common = (m: Map<string, T>) =>
    [...m.keys()].filter((k) => b.has(k) && o.has(k) && t.has(k)).join("\n");
  const [lead, other] =
    common(o) === common(b) && common(t) !== common(b) ? [t, o] : [o, t];
  /** Whether what one side no longer has is gone: it is, but where the other changed it. */
  const goes = (k: string, x: T) => {
    const was = b.get(k);
    if (was === undefined) {
      return false;
    }
    if (!same(was, x)) {
      clash(x);
    }
    return true;
  };
  const keys: string[] = [];
  for (const [k, x] of lead) {
    if (other.has(k) || !goes(k, x)) {
      keys.push(k);
    }
  }
  let before: string | undefined;
  for (const [k, x] of other) {
    if (!lead.has(k) && !goes(k, x)) {
      keys.splice(before === undefined ? 0 : keys.indexOf(before) + 1, 0, k);
    }
    if (keys.includes(k)) {
      before = k;
    }
  }
  return keys.map((k) => {
    const [x, y] = [o.get(k), t.get(k)];
    return x !== undefined && y !== undefined ? one(b.get(k), x, y) : (x ?? y)!;
  });
}

/** One of two, where a side left it as it was or both made the same of it; none where they differ. */
const pick = <T>(
  base: T | undefined,
  ours: T,
  theirs: T,
  same: (x: T, y: T) => boolean
) =>
  same(ours, theirs) || (base !== undefined && same(base, theirs))
    ? ours
    : base !== undefined && same(base, ours)
      ? theirs
      : undefined;

/** What a node says, its step's number aside, as another added before it moves that. */
const said = (n: Node) =>
  [
    textOf(n.spans.filter((s) => s.kind !== "step")),
    ...n.notes.map((x) => textOf(x.spans)),
  ].join("\n");
const sameNode = (x: Node, y: Node): boolean =>
  said(x) === said(y) &&
  x.children.length === y.children.length &&
  x.children.every((c, i) => sameNode(c, y.children[i]!));

/** Numbers steps in the order they stand, where two sides' own run into each other. */
function renumber(list: Node[]) {
  const at = list.flatMap((n) => {
    const i = n.spans.findIndex((s) => s.kind === "step");
    const m = i === -1 ? null : /^(\s*)(\d+)(\D*)$/.exec(textOf([n.spans[i]!]));
    return m ? [{ i, m, n }] : [];
  });
  if (
    at.every(({ m }, k) => k === 0 || Number(m[2]) > Number(at[k - 1]!.m[2]))
  ) {
    return list;
  }
  const from = Math.min(...at.map(({ m }) => Number(m[2])));
  const to = new Map(
    at.map(({ i, m, n }, k) => [
      n,
      {
        ...n,
        spans: parse(
          `x\n└── ${m[1]}${from + k}${m[3]}${textOf(n.spans.slice(i + 1))}\n`
        ).roots[0]!.children[0]!.spans,
      },
    ])
  );
  return list.map((n) => to.get(n) ?? n);
}

function trees(
  base: Tree,
  ours: Tree,
  theirs: Tree,
  was: readonly (Before | undefined)[],
  clash: (x: string) => void
) {
  const kids = (
    b: readonly Node[],
    o: readonly Node[],
    t: readonly Node[]
  ): Node[] =>
    renumber(
      sides(
        [b, o, t],
        (n, side) => was[side]?.nodes.get(n) ?? label(n),
        sameNode,
        node,
        (n) => clash(label(n))
      )
    );
  const words = (n: Node | undefined) =>
    n ? textOf(n.spans.filter((x) => x.kind !== "step")) : undefined;
  const notes = (n: Node | undefined) =>
    (n?.notes ?? []).map((x) => textOf(x.spans)).join("\n");
  // Its line is one thing, and each of its notes another
  const node = (b: Node | undefined, o: Node, t: Node): Node => {
    const line = pick(b, o, t, (x, y) => words(x) === words(y));
    const under = mergeLines(notes(b), notes(o), notes(t));
    if (!line || under === undefined) {
      clash(label(o));
    }
    return {
      ...(line ?? o),
      children: kids(b?.children ?? [], o.children, t.children),
      notes:
        under === notes(o)
          ? o.notes
          : (under ?? "")
              .split("\n")
              .filter(Boolean)
              .map((x) => ({ spans: spans(x) })),
    };
  };
  const [b, o, t] = [base, ours, theirs].map((x) =>
    Object.entries(x.legend)
  ) as [[string, string][], [string, string][], [string, string][]];
  const legend = sides(
    [b, o, t],
    ([sign]) => sign,
    (x, y) => x[1] === y[1],
    (was, x, y) => {
      const own = pick(was, x, y, (p, q) => p[1] === q[1]);
      if (!own) {
        clash(`the legend's ${x[0]}`);
      }
      return own ?? x;
    },
    ([sign]) => clash(`the legend's ${sign}`)
  );
  // A doc has one root as a rule, whatever it's called: its name changed is a change of it, not another tree
  const roots =
    base.roots.length === 1 &&
    ours.roots.length === 1 &&
    theirs.roots.length === 1
      ? [node(base.roots[0], ours.roots[0]!, theirs.roots[0]!)]
      : kids(base.roots, ours.roots, theirs.roots);
  return tidy({ legend: Object.fromEntries(legend), roots });
}

/** A stretch of lines a side has in place of others: those from `from` up to `to`. */
interface Edit {
  from: number;
  to: number;
  lines: string[];
}
/** What a side makes of some lines, a stretch at a time. */
function edits(base: readonly string[], side: readonly string[]): Edit[] {
  const out: Edit[] = [];
  let i = 0;
  let last: Edit | undefined;
  for (const s of merge(base, side, (x, y) => x === y)) {
    if (s.op === " ") {
      i += 1;
      last = undefined;
      continue;
    }
    if (!last) {
      last = { from: i, lines: [], to: i };
      out.push(last);
    }
    if (s.op === "-") {
      i += 1;
      last.to = i;
    } else {
      last.lines.push(s.b);
    }
  }
  return out;
}
/** Two sides of a section's words by their lines: what each adds in one place, ours first; none where both change the same ones. */
export function mergeLines(base: string, ours: string, theirs: string) {
  const own = pick(base, ours, theirs, (x, y) => x === y);
  if (own !== undefined) {
    return own;
  }
  const was = base.split("\n");
  const [o, t] = [ours, theirs].map((x) => edits(was, x.split("\n"))) as [
    Edit[],
    Edit[],
  ];
  const alike = (x: Edit, y: Edit) =>
    x.from === y.from &&
    x.to === y.to &&
    x.lines.join("\n") === y.lines.join("\n");
  const rest = t.filter((y) => !o.some((x) => alike(x, y)));
  // Two that only add, in one place, are both kept; any other two that meet change the same lines
  const meet = (x: Edit, y: Edit) =>
    (x.from < x.to || y.from < y.to) &&
    x.from <= y.to &&
    y.from <= x.to &&
    !(x.to === y.from && x.to > x.from && y.to > y.from) &&
    !(y.to === x.from && x.to > x.from && y.to > y.from);
  if (o.some((x) => rest.some((y) => meet(x, y)))) {
    return undefined;
  }
  const all = [...o, ...rest].sort((x, y) => x.from - y.from || x.to - y.to);
  const out: string[] = [];
  let i = 0;
  for (const e of all) {
    out.push(...was.slice(i, e.from), ...e.lines);
    i = Math.max(i, e.to);
  }
  return [...out, ...was.slice(i)].join("\n");
}

/** A record's number at the start of its name, as `ADR-12`, which no two may have. */
const NUMBER = /^[A-Z][A-Z\d]*-\d+\b/;
const numbers = (d: TreeDoc) => {
  const out = new Map<string, string>();
  const walk = (list: readonly Node[]) => {
    for (const n of list) {
      const name = label(n);
      const id = NUMBER.exec(name)?.[0];
      if (id) {
        out.set(id, name);
      }
      walk(n.children);
    }
  };
  walk(parse(d.tree).roots);
  return out;
};

/**
 * Two changes of a tree doc since `base` made one (ADR-175): a node by its name under its parent, a section by its heading, each side's own
 * kept, the tree drawn as Tidy draws it. What both change in two ways, or one changes and the other takes out, is named in `both`, with
 * no text: which is right is no program's to say. Two records of one number are such a thing too. None where a text is no tree doc.
 */
export function mergeDocs(
  base: string,
  ours: string,
  theirs: string
): Merged | undefined {
  const own = pick(base, ours, theirs, (x, y) => x === y);
  if (own !== undefined) {
    return { both: [], text: own };
  }
  const [b, o, t] = [base, ours, theirs].map((x) => treeDoc(x));
  if (!b || !o || !t) {
    return undefined;
  }
  const both = new Set<string>();
  const clash = (x: string) => void both.add(x);
  const title = pick(b.title, o.title, t.title, (x, y) => x === y);
  if (title === undefined) {
    clash("its title");
  }
  const [bt, ot, tt] = [parse(b.tree), parse(o.tree), parse(t.tree)];
  const was = [undefined, before(b, bt, o, ot), before(b, bt, t, tt)];
  const tree = trees(bt, ot, tt, was, clash);
  const named = (s: Section) => s.heading || "the words under the tree";
  const sections = sides(
    [b.sections, o.sections, t.sections],
    (s, side) => was[side]?.names.get(s.heading) ?? s.heading,
    (x, y) => x.body === y.body,
    (had, x, y) => {
      const body = mergeLines(had?.body ?? "", x.body, y.body);
      if (body === undefined) {
        clash(named(x));
      }
      return {
        body: body ?? x.body,
        // Named as its node is now, whichever side called it so
        heading: had && had.heading === x.heading ? y.heading : x.heading,
      };
    },
    (s) => clash(named(s))
  );
  const [had, mine, others] = [b, o, t].map(numbers) as [
    Map<string, string>,
    Map<string, string>,
    Map<string, string>,
  ];
  for (const [id, name] of mine) {
    const other = others.get(id);
    if (!had.has(id) && other !== undefined && other !== name) {
      clash(`${id}, a number both gave`);
    }
  }
  if (both.size) {
    return { both: [...both] };
  }
  // The doc's own fence, as an older one says text
  const [first, mineIs, theirsIs] = [b, o, t].map((d) =>
    d.tree.split("\n", 1)[0]!.trim()
  ) as [string, string, string];
  const fence = pick(first, mineIs, theirsIs, (x, y) => x === y) ?? mineIs;
  const words = sections
    .toSorted((x, y) => Number(!!x.heading) - Number(!!y.heading))
    .map((s) =>
      (s.heading ? `## ${s.heading}\n\n${s.body}` : s.body).trimEnd()
    );
  return {
    both: [],
    text: `${[newDoc(title!, tree).trimEnd().replace("```tree", fence), ...words].join("\n\n")}\n`,
  };
}
