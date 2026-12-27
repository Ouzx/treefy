import { merge, removedFirst } from "./diff";
import type { Step } from "./diff";
import { label } from "./doc";
import type { TreeDoc } from "./doc";
import type { Node, Tree } from "./parse";
import { bare, textOf } from "./spans";
import type { Span } from "./spans";
import type { Row } from "./tidy";
import { nodes } from "./view";
import { grouped } from "./works";

// Which removed node of a doc and which added one are one node (ADR-169): a node's id is its place and its name is its words, so one
// that got another name is two lines of a diff, and nothing in them says so

/** A version of a tree doc, its tree read. */
interface Side {
  tree: Tree;
  doc: TreeDoc;
}
/** The nodes under one node, before the change and after it. */
type Level = [Node[], Node[]];

/** A node's name, or its whole line where it has none. */
const nameOf = (n: Node) => label(n) || textOf(n.spans);
/** Its words alone, in any case (`bare`). */
const bareOf = (n: Node) =>
  (label(n, (s) => bare([s])) || textOf(n.spans)).toLowerCase();

const wordsIn = (s: string): string[] =>
  s.toLowerCase().match(/[\p{L}\p{N}_]+/gu) ?? [];
/** Each three words in a row: what two texts have both only where one was made from the other. */
const threes = (words: string[]) =>
  words.slice(2).map((_, i) => words.slice(i, i + 3).join(" "));
/** The code a line names: a file, a symbol, the words its part starts with. */
const codeIn = (list: Span[]): string[] =>
  list.flatMap((s) =>
    "spans" in s
      ? codeIn(s.spans)
      : s.kind === "part" ||
          ((s.kind === "code" || s.kind === "coderef") && s.path)
        ? [s.text]
        : []
  );

const KINDS = ["name", "code", "kids", "text"] as const;
/** What a node says, by kind: its name's words, the code it names, its children's names, and all its other words, its section's too. */
type Says = Record<(typeof KINDS)[number], Set<string>>;
const saysOf = (n: Node, section: string): Says => {
  const lines = [n.spans, ...n.notes.map((x) => x.spans)];
  const [line = "", ...notes] = lines.map(textOf);
  return {
    name: new Set(wordsIn(bareOf(n))),
    code: new Set(lines.flatMap(codeIn)),
    kids: new Set(n.children.map(bareOf)),
    text: new Set(
      threes(
        wordsIn([line.replace(label(n), ""), ...notes, section].join("\n"))
      )
    ),
  };
};
/** How many things of each kind two nodes say that no other node beside them does. */
type Shared = Partial<Record<keyof Says, number>>;
/** Whether both say something of a kind, and nothing of it the same. */
const apart = (a: ReadonlySet<string>, b: ReadonlySet<string>) =>
  a.size > 0 && b.size > 0 && ![...a].some((x) => b.has(x));

/** Whether two nodes left under one node are one whose name changed, by what they say and what of it is theirs alone (`shared`). Each number was read against the history of this repo's docs and its sisters' (ADR-169). */
function alike(w: Node, n: Node, a: Says, b: Says, shared: Shared) {
  const [chips, chips_] = [w, n].map(
    (x) =>
      new Set(
        wordsIn(label(x, (s) => (s.kind === "chip" ? `${bare([s])} ` : "")))
      )
  );
  // Another state, table or route is another case, however alike the rest is
  if (apart(chips!, chips_!)) {
    return false;
  }
  const { name = 0, code = 0, kids = 0, text = 0 } = shared;
  const half = (kind: keyof Says, n: number) =>
    n * 2 >= Math.max(a[kind].size, b[kind].size);
  // The same children, or the same words: a sentence of them or more
  if ((kids > 1 && half("kids", kids)) || (text > 9 && half("text", text))) {
    return true;
  }
  const [x, y] = [wordsIn(bareOf(w)), wordsIn(bareOf(n))];
  const kept = merge(x, y, (p, q) => p === q).filter(
    (s) => s.op === " "
  ).length;
  const most = Math.max(x.length, y.length);
  // Words only added to its name, or only taken away
  const whole = kept > 1 && kept === Math.min(x.length, y.length);
  const some = kept * 2 >= most;
  return (
    (code > 0 && half("code", code) && (some || whole)) ||
    // By its name alone, that way or as a long one most of which stays, where nothing else of it says otherwise
    (name > 0 &&
      ((some && whole) || (name > 6 && kept * 3 >= most * 2)) &&
      !apart(a.code, b.code) &&
      !apart(a.text, b.text))
  );
}
/**
 * Each removed node of a doc that is an added one too, renamed, reworded or moved, with that one: the one place that says so, which
 * sections, Review, the Wizard, the checks and the flags all read (`DocDiff.pairs`). Surest first: the same name, or the same but for
 * its chips, backticks and capitals, under one node, else the only two left of it in the doc; then, of those left under one node, a
 * name that changed (`alike`). Where two would do, neither does: a wrong pair hides more than a missed one.
 */
export function pairsOf(
  steps: readonly Step<Row>[],
  before: Side,
  after: Side
): [was: Node, now: Node][] {
  if (!(["-", "+"] as const).every((op) => steps.some((s) => s.op === op))) {
    return [];
  }
  const out: [Node, Node][] = [];
  const [olds, news] = [new Set<Node>(), new Set<Node>()];
  const levels: Level[] = [[before.tree.roots, after.tree.roots]];
  const join = (w: Node, n: Node) => {
    olds.add(w);
    news.add(n);
    levels.push([w.children, n.children]);
  };
  const pair = (w: Node, n: Node) => {
    out.push([w, n]);
    join(w, n);
  };
  const left = ([ws, ns]: Level): Level => [
    ws.filter((w) => !olds.has(w)),
    ns.filter((n) => !news.has(n)),
  ];
  for (const { a, b } of steps) {
    if (a?.node && b?.node) {
      join(a.node, b.node);
    }
  }

  /** Those of one name, in their order; `far` from each other, only where they're the only two. */
  const named = (level: Level, far = false) => {
    for (const of of [nameOf, bareOf]) {
      const [ws, ns] = left(level);
      if (!ws.length || !ns.length) {
        return;
      }
      const by = grouped(ns, of);
      for (const [name, its] of grouped(ws, of)) {
        const to = by.get(name) ?? [];
        if (!far || (its.length === 1 && to.length === 1)) {
          its.slice(0, to.length).forEach((w, i) => pair(w, to[i]!));
        }
      }
    }
  };
  // Those found on the way are gone through too, as what's under a renamed node is under one node
  for (const level of levels) {
    named(level);
  }
  // A root's name is its whole line: its two lines are one root whatever they say
  const [[root, ...roots], [top, ...tops]] = left(levels[0]!);
  if (root && top && !roots.length && !tops.length) {
    pair(root, top);
  }
  named(
    [before, after].map(({ tree }) => nodes(tree).map(([, n]) => n)) as Level,
    true
  );

  const sections = [before, after].map(
    ({ doc }) =>
      new Map(
        doc.sections.map((s) => [s.heading.replaceAll(/\s+/g, " "), s.body])
      )
  );
  const like = (level: Level) => {
    const [ws, ns] = left(level);
    if (!ws.length || !ns.length) {
      return;
    }
    const says = new Map<Node, Says>();
    // Each thing said there, by the one node that says it: none where two do
    const [was, now] = level.map((list, side) => {
      const by = new Map<string, Node | undefined>();
      for (const n of list) {
        const its = saysOf(n, sections[side]!.get(label(n) || " ") ?? "");
        says.set(n, its);
        for (const kind of KINDS) {
          for (const x of its[kind]) {
            const key = `${kind} ${x}`;
            by.set(key, by.has(key) ? undefined : n);
          }
        }
      }
      return by;
    });
    const shared = new Map(ws.map((w) => [w, new Map<Node, Shared>()]));
    for (const [key, w] of was!) {
      const n = now!.get(key);
      const its = w && n && !news.has(n) && shared.get(w);
      if (its) {
        const kind = key.slice(0, key.indexOf(" ")) as keyof Says;
        const have = its.get(n) ?? {};
        its.set(n, { ...have, [kind]: (have[kind] ?? 0) + 1 });
      }
    }
    const fits = [...shared].flatMap(([w, its]) =>
      [...its].flatMap(([n, x]): [Node, Node][] =>
        alike(w, n, says.get(w)!, says.get(n)!, x) ? [[w, n]] : []
      )
    );
    const times = new Map<Node, number>();
    for (const x of fits.flat()) {
      times.set(x, (times.get(x) ?? 0) + 1);
    }
    for (const [w, n] of fits) {
      if (times.get(w) === 1 && times.get(n) === 1) {
        pair(w, n);
      }
    }
  };
  for (const level of levels) {
    named(level);
    like(level);
  }
  return out;
}

/** Of the nodes under one node, in their order now and each with its place there before (`i`), those another went past: one before it now that came after it, or the other way round. */
function past<T extends { i: number }>(list: readonly T[]): T[] {
  let [first, last] = [-1, Infinity];
  const later = new Set(
    list.toReversed().filter(({ i }) => {
      const went = i > last;
      last = Math.min(last, i);
      return went;
    })
  );
  return list.filter((x) => {
    const went = x.i < first;
    first = Math.max(first, x.i);
    return went || later.has(x);
  });
}
/**
 * A doc's lines and pairs once a line kept under another node is a move, gone there and new here, so nothing changes its place unsaid
 * (ADR-169): the node above it, or the one a note is of, has to be one before the change and after it, or the first gone and the second
 * new, both read whole. And, of the pairs, those that aren't where they were: under another node, or past one beside them.
 */
export function movesOf(
  steps: readonly Step<Row>[],
  pairs: readonly (readonly [was: Node, now: Node])[],
  before: Tree,
  after: Tree
) {
  const above = new Map<Node, Node>();
  for (const tree of [before, after]) {
    for (const [, n] of nodes(tree)) {
      for (const c of n.children) {
        above.set(c, n);
      }
    }
  }
  const to = new Map(pairs);
  for (const { a, b } of steps) {
    if (a?.node && b?.node) {
      to.set(a.node, b.node);
    }
  }
  const from = new Map([...to].map(([was, now]) => [now, was]));
  const out = [...pairs];
  const placed = removedFirst(
    steps.flatMap((s): Step<Row>[] => {
      const [p, q] = [s.a, s.b].map(
        (r) => r?.of ?? (r?.node && above.get(r.node))
      );
      if (!p || !q || to.get(p) === q || !(to.has(p) || from.has(q))) {
        return [s];
      }
      if (s.a!.node) {
        out.push([s.a!.node, s.b!.node!]);
      }
      return [
        { op: "-", a: s.a! },
        { op: "+", b: s.b! },
      ];
    })
  );

  const moved = new Set(
    out.flatMap(([w, n]) => {
      const [p, q] = [above.get(w), above.get(n)];
      return p === q || (p && q && to.get(p) === q) ? [] : [n];
    })
  );
  const levels = [
    [before.roots, after.roots] as const,
    ...[...to].map(([w, n]) => [w.children, n.children] as const),
  ];
  const paired = new Set(out.map(([, n]) => n));
  const keyOf = new Map(
    steps.flatMap(({ a, b }) =>
      [a, b].flatMap((r) => (r?.node ? [[r.node, r.key] as const] : []))
    )
  );
  for (const [ws, ns] of levels) {
    const at = new Map(ws.map((w, i) => [w, i]));
    const both = ns.flatMap((n) => {
      const i = at.get(from.get(n)!);
      return i === undefined ? [] : [{ n, i }];
    });
    // One written as it was says itself that it moved, so those it went past are where they were but for that
    const alike = new Set(
      past(both).filter(
        ({ n }) => paired.has(n) && keyOf.get(from.get(n)!) === keyOf.get(n)
      )
    );
    const rest = both.filter((x) => !alike.has(x));
    for (const { n } of [...alike, ...past(rest)]) {
      moved.add(n);
    }
  }
  return { steps: placed, pairs: out, moved };
}
