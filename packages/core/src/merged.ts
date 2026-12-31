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
  clash: (x: T) => void,
  /** Both put what all three have in an order of their own. */
  turned: () => void
): T[] {
  const [b, o, t] = [base!, ours!, theirs!].map((x, side) =>
    byKey(x, (one) => keyOf(one, side))
  ) as [Map<string, T>, Map<string, T>, Map<string, T>];
  const common = (m: Map<string, T>) =>
    [...m.keys()].filter((k) => b.has(k) && o.has(k) && t.has(k)).join("\n");
  if (
    common(o) !== common(b) &&
    common(t) !== common(b) &&
    common(o) !== common(t)
  ) {
    turned();
  }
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
  // The one it stands after there is gone here, and one new here stands in that place: whether that's the same one, reworded, can't be told
  let gone = false;
  for (const [k, x] of other) {
    const at = before === undefined ? 0 : keys.indexOf(before) + 1;
    if (!lead.has(k)) {
      const next = keys[at];
      if (
        gone &&
        !b.has(k) &&
        next !== undefined &&
        !b.has(next) &&
        !other.has(next)
      ) {
        turned();
      }
      if (!goes(k, x)) {
        keys.splice(at, 0, k);
      }
    }
    gone = !keys.includes(k);
    before = gone ? before : k;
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

/** A node's step, where it's a number: the words around it, and the number. */
function stepOf(n: Node) {
  const i = n.spans.findIndex((s) => s.kind === "step");
  const m = i === -1 ? null : /^(\s*)(\d+)(\D*)$/.exec(textOf([n.spans[i]!]));
  return m && { after: m[3]!, at: Number(m[2]), before: m[1]!, i };
}
const steps = (list: readonly Node[]) =>
  list.flatMap((n) => stepOf(n)?.at ?? []);
/** Whether steps count on by one. */
const counted = (list: readonly number[]) =>
  list.every((n, k) => k === 0 || n === list[k - 1]! + 1);

/**
 * A merged list's steps numbered as they should read: as the one side that added, took out or moved some has them; counted on from the first
 * where both did and both count by one. None where that can't be told, as two sides that number in ways of their own.
 */
function numbered(
  list: Node[],
  [b, o, t]: readonly [readonly Node[], readonly Node[], readonly Node[]],
  keyOf: (n: Node, side: number) => string
): Node[] | undefined {
  const all = steps(list);
  if (!all.length) {
    return list;
  }
  const keys = [b, o, t].map((x, side) =>
    x.map((n) => keyOf(n, side)).join("\n")
  );
  const [ours, theirs] = [keys[1] !== keys[0], keys[2] !== keys[0]];
  const nums = [b, o, t].map((x) => steps(x)) as [number[], number[], number[]];
  let want: readonly number[];
  if (ours && theirs && keys[1] !== keys[2]) {
    const from = pick(nums[0][0], nums[1][0], nums[2][0], (x, y) => x === y);
    if (from === undefined || !counted(nums[1]) || !counted(nums[2])) {
      return undefined;
    }
    want = all.map((_, k) => from + k);
  } else {
    const same = (x: readonly number[], y: readonly number[]) =>
      x.join(",") === y.join(",");
    const side =
      ours && !theirs
        ? nums[1]
        : theirs && !ours
          ? nums[2]
          : pick(nums[0], nums[1], nums[2], same);
    // One side's own, whole: else a step stands here that it doesn't have
    if (!side || side.length !== all.length) {
      return undefined;
    }
    want = side;
  }
  let k = 0;
  return list.map((n) => {
    const step = stepOf(n);
    if (!step) {
      return n;
    }
    const at = want[k]!;
    k += 1;
    return at === step.at
      ? n
      : {
          ...n,
          spans: parse(
            `x\n└── ${step.before}${at}${step.after}${textOf(n.spans.slice(step.i + 1))}\n`
          ).roots[0]!.children[0]!.spans,
        };
  });
}

/** Every name in a list and under it, by the names it had before (`Before`), each with those of the nodes it stands under. */
function places(
  list: readonly Node[],
  was: Before | undefined,
  under = "",
  out = new Map<string, string[]>()
) {
  for (const n of list) {
    const name = was?.nodes.get(n) ?? label(n);
    out.set(name, [...(out.get(name) ?? []), under]);
    places(n.children, was, name, out);
  }
  return out;
}
/** What of a list the other lacks, one for one. */
function lacks(list: readonly string[] = [], other: readonly string[] = []) {
  const left = [...other];
  return list.filter((x) => {
    const at = left.indexOf(x);
    if (at !== -1) {
      left.splice(at, 1);
    }
    return at === -1;
  });
}
/** The nodes both sides took from one place, one to a place the other didn't: moved to two, or moved here and taken out there. */
function moved(
  [b, o, t]: readonly [Tree, Tree, Tree],
  was: readonly (Before | undefined)[]
) {
  const [had, mine, others] = [b, o, t].map((x, side) =>
    places(x.roots, was[side])
  ) as [Map<string, string[]>, Map<string, string[]>, Map<string, string[]>];
  return [...had].flatMap(([name, at]) => {
    const [x, y] = [mine.get(name), others.get(name)];
    const gone = lacks(at, y);
    return lacks(at, x).some((p) => gone.includes(p)) &&
      lacks(x, at).sort().join("\n") !== lacks(y, at).sort().join("\n")
      ? [name]
      : [];
  });
}

/** How often a tree or a doc's sections say each name. */
const counts = (names: Iterable<string>) => {
  const out = new Map<string, number>();
  for (const x of names) {
    out.set(x, (out.get(x) ?? 0) + 1);
  }
  return out;
};
const labels = (list: readonly Node[]): string[] =>
  list.flatMap((n) => [label(n), ...labels(n.children)]);
/**
 * The names a merge doesn't hold as often as it should, each side's own added to and taken from what was there: the last look, so a case
 * no rule above knows is asked about and never lost without a word.
 */
function amiss(
  base: readonly string[],
  ours: readonly string[],
  theirs: readonly string[],
  made: readonly string[]
) {
  const [b, o, t, m] = [base, ours, theirs, made].map(counts) as [
    Map<string, number>,
    Map<string, number>,
    Map<string, number>,
    Map<string, number>,
  ];
  const names = new Set([...b.keys(), ...o.keys(), ...t.keys(), ...m.keys()]);
  return [...names].filter((name) => {
    const [was, x, y, is] = [b, o, t, m].map((c) => c.get(name) ?? 0) as [
      number,
      number,
      number,
      number,
    ];
    return is !== x + y - was && !(x === y && is === x);
  });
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
  ): Node[] => {
    const keyOf = (n: Node, side: number) =>
      was[side]?.nodes.get(n) ?? label(n);
    const under = () =>
      clash(`the order of ${o.map((n) => label(n)).join(", ")}`);
    const list = sides(
      [b, o, t],
      keyOf,
      sameNode,
      node,
      (n) => clash(label(n)),
      under
    );
    const steps = numbered(list, [b, o, t], keyOf);
    if (!steps) {
      clash(`the numbers of ${list.map((n) => label(n)).join(", ")}`);
    }
    return steps ?? list;
  };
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
    ([sign]) => clash(`the legend's ${sign}`),
    () => clash("the legend's order")
  );
  for (const name of moved([base, ours, theirs], was)) {
    clash(name);
  }
  // A doc has one root as a rule, whatever it's called: its name changed is a change of it, not another tree
  const roots =
    base.roots.length === 1 &&
    ours.roots.length === 1 &&
    theirs.roots.length === 1
      ? [node(base.roots[0], ours.roots[0]!, theirs.roots[0]!)]
      : kids(base.roots, ours.roots, theirs.roots);
  // Each side took out what the other left: a tree of its root alone, which is none
  if (!roots.some((n) => n.children.length)) {
    clash("all of the tree");
  }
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
  // Two that both wrote where nothing was: no line there tells how they go together
  if (!base.trim()) {
    return undefined;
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
  const blank = (l: string) => !l.trim();
  // One that adds a paragraph, with but blank lines between it and the other's: which of those lines is whose can't be told
  const near = (x: Edit, y: Edit) =>
    (x.from === x.to || y.from === y.to) &&
    was
      .slice(Math.min(x.to, y.to), Math.max(x.from, y.from))
      .every((l) => blank(l)) &&
    (Math.min(x.to, y.to) < Math.max(x.from, y.from) ||
      [...x.lines, ...y.lines].some((l) => blank(l)));
  // Two that only add lines, in one place, are both kept; any other two that meet change the same ones
  const meet = (x: Edit, y: Edit) =>
    near(x, y) ||
    ((x.from < x.to || y.from < y.to) &&
      x.from <= y.to &&
      y.from <= x.to &&
      !(x.to === y.from && x.to > x.from && y.to > y.from) &&
      !(y.to === x.from && x.to > x.from && y.to > y.from));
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
  try {
    return made(base, ours, theirs);
  } catch {
    // A tree the core refuses to draw, as one of two sides' own shapes together: whose to settle is a person's, and no review fails of it
    return { both: ["all of it"] };
  }
}
function made(base: string, ours: string, theirs: string): Merged | undefined {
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
    (s) => clash(named(s)),
    // The tree's order is theirs: Tidy has no say in it, but no word is lost
    () => {}
  );
  // One added for a node by the name it had before the other side gave it another
  const now = (s: Section): Section => {
    const to = [was[1], was[2]]
      .flatMap((x) => [...(x?.names ?? [])])
      .find(([, old]) => old === s.heading)?.[0];
    return to !== undefined && !b.sections.some((x) => x.heading === s.heading)
      ? { ...s, heading: to }
      : s;
  };
  const kept = sections.map(now);
  const heads = (list: readonly Section[]) => list.map((x) => x.heading);
  if (new Set(heads(kept)).size < new Set(heads(sections)).size) {
    clash("two sections of one name");
  }
  // A node one side gave a name that the other gave to a new one: two nodes of one name, or one where two were
  for (const [mine, other, tree] of [
    [was[1], was[2], tt],
    [was[2], was[1], ot],
  ] as const) {
    const [had, there] = [labels(bt.roots), labels(tree.roots)];
    for (const [now, old] of mine?.names ?? []) {
      if (
        there.includes(now) &&
        !had.includes(now) &&
        other?.names.get(now) !== old
      ) {
        clash(now);
      }
    }
  }
  if (!both.size) {
    for (const name of [
      ...amiss(
        labels(bt.roots),
        labels(ot.roots),
        labels(tt.roots),
        labels(parse(tree).roots)
      ),
      ...amiss(
        heads(b.sections),
        heads(o.sections),
        heads(t.sections),
        heads(sections)
      ),
    ]) {
      clash(name || "the words under the tree");
    }
  }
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
  const words = kept
    .toSorted((x, y) => Number(!!x.heading) - Number(!!y.heading))
    .map((s) =>
      (s.heading ? `## ${s.heading}\n\n${s.body}` : s.body).trimEnd()
    );
  // Its closing line is of the marks that open it
  const drawn = newDoc(title!, tree)
    .trimEnd()
    .replace(
      /^```tree\n([^]*)\n```$/m,
      (_, lines: string) => `${fence}\n${lines}\n${/^[`~]*/.exec(fence)![0]}`
    );
  return { both: [], text: `${[drawn, ...words].join("\n\n")}\n` };
}
