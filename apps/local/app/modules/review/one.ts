import { namesOf, textOf } from "@treefy/core";
import type {
  Attach,
  Catalog,
  Flow,
  NeedlessKind,
  Node,
  Part as CodePart,
  Review,
} from "@treefy/core";

import { docView, needlessOf } from "../../shared/derive";
import type { DocView } from "../../shared/derive";
import { codeCalls } from "../../shared/first";
import type { Units } from "../../shared/marks";
import { outline } from "../../shared/outline";
import type { TourStep } from "../../types";
import { REST, walkOf } from "../wizard/walk";
import type { Fold } from "../wizard/walk";
import { algosOf } from "./algorithms";
import type { Algo } from "./algorithms";
import { changesAt, changesFor } from "./cards";
import type { Item } from "./cards";
import { beforeOf, nameOf, sinceOf } from "./prose";
import type { News } from "./since";

/** The place of what no node of a tree doc holds, as if it were a doc: the tree's last branch, Everything else. */
export const LOOSE = "∅";

/** A node of a tree doc: its doc as the review reads it, and its id there. */
export interface Part {
  v: DocView;
  id: string;
}

/** A node of a doc after the change and before it: both where the change reworded or moved it, one alone where it added, took away or left it. */
export interface Pair {
  now?: Part;
  was?: Part;
}

/** How a node changed: added, removed, its words changed, or the code it names alone. */
export type Kind = "add" | "del" | "chg" | "code" | "";

/**
 * A node of the one tree. It stands for a node of a doc; where a node opens a doc, for both, the doc's root first; for none in
 * Everything else.
 */
export interface One {
  /** Its doc and its name there, which stay its own as its agent adds nodes over it (sameIn). */
  key: string;
  /** Its words on its row, with no code, doc or marker in them. */
  name: string;
  pairs: readonly Pair[];
  /** The name of the node it hung under before, where the change moved it. */
  from?: string;
  /** The change gave it another place, under the same node. */
  turned?: true;
  /** Its name before, where the change gave it another. */
  before?: string;
  /** You read it, and no word of it is another since: only its chips are, or what isn't its words. */
  since?: "chips" | "words";
  kind: Kind;
  /** The must-read marker is on its own line. */
  must: boolean;
  /** The marks of its own words and code. */
  own: readonly string[];
  /** Your agent's ✗ and ? on it, or on its whole doc; on the tree's first node, those on nothing of the change too. */
  said: readonly TourStep[];
  /** Whether there's something to review in it or under it, or a call of your agent's to read. */
  touched: boolean;
  up?: One;
  /** What each of its pairs' words are to you, while the pages hold what's new to you alone. */
  had?: readonly Had[];
  /** What hangs under it, made as it's first asked for: a workspace's untouched docs are read only once unfolded. */
  readonly kids: readonly One[];
  /** A group of Everything else: why it's one, and its changes. */
  group?: Fold;
}

/** The nodes of docs it stands for. */
export const partsOf = (o: Pick<One, "pairs">) =>
  o.pairs.flatMap((p) => [p.now, p.was].filter((x): x is Part => !!x));

/** A doc's node, one the change renamed, reworded or moved with its line before, each removed one still in its place. */
export interface Joined {
  id: string;
  n: Node;
  was?: string;
  /** The node it hung under before, where the change moved it. */
  from?: string;
  /** Moved among the nodes beside it (core's `moved`), whatever else of it changed; or, its line the same before and after, with the node it's under. */
  turned?: true;
  kids: Joined[];
}

const joinedBy = new WeakMap<DocView, Joined[]>();
/**
 * A doc's nodes, a node the change renamed, reworded or moved as one: its removed line and its added line, as the core pairs them
 * (packages/core/src/pairs.ts#pairsOf). What still hangs under the removed line goes with it. Worked out once a doc, as each node of it
 * drawn asks.
 */
export function joined(v: DocView): Joined[] {
  const had = joinedBy.get(v);
  if (had) {
    return had;
  }
  const { m } = v;
  const upOf = (id: string) => id.slice(0, Math.max(0, id.lastIndexOf(".")));
  const gone = new Map(v.doc.pairs);
  const elsewhere = new Set(v.doc.moved);
  const was = new Map([...gone].map(([before, now]) => [now, before]));
  const left = new Map<string, Joined[]>();
  const walk = (n: Node, id: string): Joined[] => {
    const kids = n.children.flatMap((c, i) => walk(c, `${id}.${i}`));
    const to = gone.get(id);
    if (to !== undefined) {
      left.set(to, kids);
      return [];
    }
    const before = was.get(id);
    const above = before === undefined ? "" : upOf(before);
    const moved =
      above && (gone.get(above) ?? above) !== upOf(id) ? above : undefined;
    return [
      {
        id,
        n,
        ...(before !== undefined && { was: before }),
        ...(moved
          ? { from: moved }
          : before !== undefined &&
            (elsewhere.has(id) ||
              textOf(m.byId.get(before)!.spans) === textOf(n.spans)) && {
              turned: true as const,
            }),
        kids,
      },
    ];
  };
  const roots = m.tree.roots.flatMap((n, i) => walk(n, `${i}`));
  const settle = (list: Joined[]) => {
    for (const x of list) {
      x.kids.push(...(left.get(x.id) ?? []));
      left.delete(x.id);
      settle(x.kids);
    }
  };
  settle(roots);
  joinedBy.set(v, roots);
  return roots;
}

const atBy = new WeakMap<DocView, ReadonlyMap<string, Joined>>();
/** A node of a doc by any of its ids, before the change or after it. */
function joinedAt(v: DocView, id: string) {
  let at = atBy.get(v);
  if (!at) {
    const all = new Map<string, Joined>();
    const walk = (list: readonly Joined[]) => {
      for (const x of list) {
        all.set(x.id, x);
        if (x.was !== undefined) {
          all.set(x.was, x);
        }
        walk(x.kids);
      }
    };
    walk(joined(v));
    at = all;
    atBy.set(v, at);
  }
  return at.get(id);
}
/** A node of a doc by any of its ids, as it was before the change and as it is after it. */
export function pairAt(v: DocView, id: string): Pair | undefined {
  const x = joinedAt(v, id);
  return x && pairOf(v, x);
}
/** Where the change moved a node from: another node, by its name, or its place among those beside it. */
export function movedOf(v: DocView, id: string): Pick<One, "from" | "turned"> {
  const x = joinedAt(v, id);
  return x?.from
    ? { from: nameOf({ v, id: x.from }) }
    : x?.turned
      ? { turned: true }
      : {};
}
const pairOf = (v: DocView, x: Joined): Pair =>
  x.n.diff === "-"
    ? { was: { v, id: x.id } }
    : {
        now: { v, id: x.id },
        ...(x.was !== undefined && { was: { v, id: x.was } }),
      };

/**
 * What a node's words are to you since you last checked them: `true` where they're as you left them, their lines then where they moved,
 * nothing where the change has none of them or you never checked them.
 */
export type Had = true | readonly string[] | undefined;
export function hadOf(pair: Pair, u: Units, news: News | undefined): Had {
  if (!news) {
    return undefined;
  }
  const keys = [pair.now, pair.was].flatMap(
    (p) =>
      (p && u.node.get(`${p.v.doc.path}#${p.id}`))?.filter((k) =>
        u.words.has(k)
      ) ?? []
  );
  return (
    (keys.length > 0 && keys.every((k) => news.old.has(k))) ||
    keys.map((k) => news.was.get(k)?.lines).find(Boolean)
  );
}

const namesBy = new WeakMap<DocView, ReadonlyMap<string, string>>();
/** A node of a doc by its name, a removed one apart from one of that name now: its id is only its place, which moves. */
function keyOf({ v, id }: Part) {
  let names = namesBy.get(v);
  if (!names) {
    namesBy.set(v, (names = namesOf(v.m.tree)));
  }
  const gone = v.m.byId.get(id)!.diff === "-" ? "-" : "";
  return `${v.doc.path}#${gone}${names.get(id)}`;
}

export interface OneTree {
  root: One;
  /** The nodes with something of their own to review, or a call on them, in the tree's order. */
  walk: readonly One[];
  /** Those as the page beside the tree reads them, an algorithm's cases right after its function: what W and S walk there. */
  order: readonly One[];
  /** The node that stands for a doc's node, or for the whole doc; in Everything else, a group by its title. */
  at: (doc: string, node?: string) => One | undefined;
  /** The node a change is read under: the first that explains it, else its group of Everything else. */
  home: (change: string) => One | undefined;
}

/** A doc the change leaves alone, none of its nodes naming any of it: read once, whatever change it's drawn beside. */
const asItIs = new WeakMap<Flow, DocView>();

/**
 * Every tree doc of the workspace as one tree: the root tree, each doc in the place of the node that opens it, then the docs no root
 * reaches, and last Everything else, the code no node explains and what needs none, grouped as the Wizard's closing step groups them
 * (modules/wizard/walk.ts#walkOf).
 */
export function oneTree(
  cat: Catalog,
  review: Review,
  views: readonly DocView[],
  u: Units,
  excused: ReadonlyMap<string, string>,
  /** What the tree is called where no doc is its root. */
  title: string,
  /** Your agent's ✗ and ? on the change (treefy prereview). */
  calls: readonly TourStep[] = [],
  /** What's new to you alone (since.ts): what's old is as what the change leaves alone. */
  news?: News
): OneTree {
  const isNew = (k: string) => !news?.old.has(k);
  if (news) {
    // What it says of what you've read and nobody touched since, you've read too
    calls = calls.filter(({ at: { doc, node } }) => {
      const v = views.find((x) => x.doc.path === doc);
      const keys =
        v && node
          ? [...v.m.names].flatMap(([id, n]) =>
              n === node ? (u.node.get(`${doc}#${id}`) ?? []) : []
            )
          : (u.doc.get(doc ?? "") ?? []);
      return !keys.length || keys.some(isNew);
    });
  }
  // The docs as the change leaves them: the review's own over the working tree's
  const mine = new Map(views.map((v) => [v.doc.path, v]));
  const attachOf = new Map<string, Attach[]>(
    [...cat.flows, ...review.docs].map((d) => [d.path, d.attach])
  );
  const flows = new Map(cat.flows.map((f) => [f.path, f]));
  const viewOf = (path: string) => {
    let v = mine.get(path);
    if (!v) {
      const f = flows.get(path)!;
      v = asItIs.get(f);
      if (!v) {
        v = docView({ links: [] }, { ...f, status: "unchanged", sections: [] });
        asItIs.set(f, v);
      }
      mine.set(path, v);
    }
    return v;
  };
  const rows = outline({
    ...cat,
    flows: [
      ...cat.flows.map((f) => ({ ...f, attach: attachOf.get(f.path)! })),
      ...review.docs.flatMap((d) =>
        flows.has(d.path)
          ? []
          : [
              {
                path: d.path,
                title: d.title,
                tree: d.tree,
                attach: d.attach,
                variants: [],
              },
            ]
      ),
    ],
  });
  // Where each doc hangs: the first node of its parent doc that opens it, one the change leaves rather than one it takes away
  const homes = new Map<string, Part>();
  const hung = new Map<string, string[]>();
  const tops: string[] = [];
  const chain: string[] = [];
  for (const row of rows) {
    chain.length = row.depth;
    const parent = chain.at(-1);
    chain.push(row.path);
    if (parent === undefined) {
      tops.push(row.path);
      continue;
    }
    const v = viewOf(parent);
    const all = attachOf
      .get(parent)!
      .filter((a) => a.doc === row.path && v.m.byId.has(a.node));
    const at = all.find((a) => v.m.byId.get(a.node)!.diff !== "-") ?? all[0];
    const id = at?.node ?? v.m.order[0]!;
    homes.set(row.path, { v, id });
    const place = `${parent}#${id}`;
    hung.set(place, [...(hung.get(place) ?? []), row.path]);
  }
  // Your agent's calls by the node they're on, or the whole doc
  const saidAt = Map.groupBy(
    calls.filter(({ at: { doc, node } }) => {
      const has = doc !== undefined && (flows.has(doc) || mine.has(doc));
      return has && (!node || [...viewOf(doc).m.names.values()].includes(node));
    }),
    ({ at }) => `${at.doc}#${at.node ?? ""}`
  );
  const saidOn = ({ v, id }: Part) =>
    saidAt.get(`${v.doc.path}#${v.m.names.get(id) ?? id}`) ?? [];
  // The docs that hold something to review or a call, and those over them
  const busy = new Set<string>();
  for (const doc of [
    ...views.flatMap((v) =>
      u.doc.get(v.doc.path)?.some(isNew) ? [v.doc.path] : []
    ),
    ...[...saidAt.values()].map(([c]) => c!.at.doc!),
  ]) {
    let at: string | undefined = doc;
    while (at !== undefined && !busy.has(at)) {
      busy.add(at);
      at = homes.get(at)?.v.doc.path;
    }
  }

  const byPlace = new Map<string, One>();
  const byDoc = new Map<string, One>();
  /** A node with its children made as they're first asked for, each told what it hangs under. */
  const made = (x: Omit<One, "kids">, grow: () => readonly One[]): One => {
    let kids: readonly One[] | undefined;
    const one: One = {
      ...x,
      get kids() {
        if (!kids) {
          kids = grow();
          for (const k of kids) {
            k.up = one;
          }
        }
        return kids;
      },
    };
    for (const p of partsOf(x)) {
      byPlace.set(`${p.v.doc.path}#${p.id}`, one);
    }
    return one;
  };
  const kindOf = ({ now, was }: Pair): Kind => {
    if (!now) {
      return "del";
    }
    const { v, id } = now;
    // One whose chips alone changed says what it said
    if (was && !v.chips.has(id)) {
      return "chg";
    }
    return !was && v.m.byId.get(id)!.diff === "+"
      ? "add"
      : v.changed.has(id)
        ? "chg"
        : [now, was].some((p) => p && v.links.has(p.id))
          ? "code"
          : "";
  };
  const mustAt = ({ v, id }: Part) =>
    v.must.has(id) &&
    !v.must.has(id.slice(0, Math.max(0, id.lastIndexOf("."))));
  const ownOf = (pairs: readonly Pair[]) => [
    ...new Set(
      partsOf({ pairs }).flatMap(
        (p) => u.node.get(`${p.v.doc.path}#${p.id}`)?.filter(isNew) ?? []
      )
    ),
  ];
  const docsAt = (v: DocView, x: Joined) =>
    hung.get(`${v.doc.path}#${x.id}`) ?? [];
  /** Whether a node of a doc, or anything under it, has something to review. */
  const live = (v: DocView, x: Joined): boolean =>
    busy.has(v.doc.path) &&
    (ownOf([pairOf(v, x)]).length > 0 ||
      partsOf({ pairs: [pairOf(v, x)] }).some((p) => saidOn(p).length > 0) ||
      docsAt(v, x).some((d) => busy.has(d)) ||
      x.kids.some((k) => live(v, k)));
  const node = (v: DocView, x: Joined): One => {
    const docs = docsAt(v, x);
    return docs.length === 1
      ? whole(docs[0]!, { v, x })
      : made(factsOf([pairOf(v, x)], { x, touched: live(v, x) }), () => [
          ...x.kids.map((k) => node(v, k)),
          ...docs.map((d) => whole(d)),
        ]);
  };
  const factsOf = (
    pairs: Pair[],
    {
      x,
      title: called = "",
      touched,
    }: { x?: Joined; title?: string; touched: boolean }
  ): Omit<One, "kids"> => {
    const [main, place] = pairs;
    const lead = pairs.at(-1);
    const own = ownOf(pairs);
    const had = news && pairs.map((p) => hadOf(p, u, news));
    // Since your last check its words may be as you left them, or changed from what you read, though they're new to the change
    const read = had?.some(Boolean);
    const kinds = pairs.map((p, i): Kind => {
      const kind = kindOf(p);
      // One the change took away is no node of now, though you read that it went
      return kind === "del"
        ? kind
        : !own.length && news
          ? ""
          : had?.[i] === true
            ? p.now?.v.links.has(p.now.id)
              ? "code"
              : ""
            : had?.[i]
              ? "chg"
              : kind;
    });
    const said = main ? kinds[0]! : "";
    return {
      key: partsOf({ pairs }).map(keyOf)[0]!,
      // Under the name its place gives it, else its own
      name:
        (lead && nameOf(lead.now ?? lead.was!)) ||
        (main && nameOf(main.now ?? main.was!)) ||
        called,
      pairs,
      ...(read && { had }),
      ...(!read && x && movedOf((main!.now ?? main!.was!).v, x.id)),
      before: beforeOf(pairs, had),
      since: sinceOf({ pairs, had }),
      kind:
        (said === "" || said === "code") && place && kinds[1] ? "chg" : said,
      must: partsOf({ pairs }).some(mustAt),
      own,
      said: [...new Set(partsOf({ pairs }).flatMap(saidOn))],
      touched,
    };
  };
  /** A whole doc in the place of the node that opens it, the two one node where its tree has one root; what else hangs there first. */
  const whole = (path: string, place?: { v: DocView; x: Joined }): One => {
    const v = viewOf(path);
    const list = joined(v);
    const [root] = list.length === 1 ? list : [];
    const pairs = [
      ...(root ? [pairOf(v, root)] : []),
      ...(place ? [pairOf(place.v, place.x)] : []),
    ];
    const facts = factsOf(pairs, {
      title: v.doc.title,
      touched: busy.has(path) || (!!place && live(place.v, place.x)),
    });
    const one = made(
      {
        ...facts,
        key: `${path}#`,
        said: [...(saidAt.get(`${path}#`) ?? []), ...facts.said],
      },
      () => [
        ...(place?.x.kids.map((k) => node(place.v, k)) ?? []),
        ...(root ? root.kids : list).map((x) => node(v, x)),
        ...(root ? docsAt(v, root).map((d) => whole(d)) : []),
      ]
    );
    byDoc.set(path, one);
    return one;
  };

  const rest = restOf(review, u, excused, isNew);
  const more = () => [
    ...tops.slice(1).map((d) => whole(d)),
    ...(rest
      ? [made(rest.facts, () => rest.groups.map((g) => made(g, () => [])))]
      : []),
  ];
  // On nothing the change holds: a file it leaves alone, lines past its changes, a node gone since
  const lost = calls.filter(
    (c) =>
      ![...saidAt.values()].some((list) => list.includes(c)) &&
      !review.files.some(
        (f) => codeCalls({ steps: [c] }, f.path, f.hunks).length
      )
  );
  const [first] = tops;
  const main = first === undefined ? undefined : whole(first);
  const root = made(
    {
      ...(main ?? {
        key: "#",
        name: title,
        pairs: [],
        kind: "" as const,
        must: false,
        own: [],
      }),
      said: [...(main?.said ?? []), ...lost],
      touched: true,
    },
    () => [...(main?.kids ?? []), ...more()]
  );
  if (first !== undefined) {
    byDoc.set(first, root);
  }

  const walk: One[] = [];
  const order = new Set<One>();
  const reads = (o: One) =>
    o.own.length > 0 || (o.said.length > 0 && o !== root);
  const go = (o: One) => {
    if (reads(o)) {
      walk.push(o);
    }
    for (const x of [o, ...casesOf(o).map((c) => c.o)]) {
      if (reads(x)) {
        order.add(x);
      }
    }
    for (const k of o.kids) {
      if (k.touched) {
        go(k);
      }
    }
  };
  go(root);
  const homeOf = new Map<string, One>();
  for (const o of order) {
    for (const x of itemsOf(o, review)) {
      if (!homeOf.has(x.key)) {
        homeOf.set(x.key, o);
      }
    }
  }

  /** Makes a doc's nodes down to its root, from the root tree on. */
  const reach = (doc: string): One | undefined => {
    if (!byDoc.has(doc)) {
      const home = homes.get(doc);
      if (home) {
        reach(home.v.doc.path);
        find(home.v.doc.path, home.id)?.kids;
      }
    }
    return byDoc.get(doc);
  };
  const find = (doc: string, id: string): One | undefined => {
    const place = `${doc}#${id}`;
    const look = (o: One) => {
      for (const k of byPlace.has(place) ? [] : o.kids) {
        if (partsOf(k).some((p) => p.v.doc.path === doc)) {
          look(k);
        }
      }
    };
    const from = byPlace.has(place) ? undefined : reach(doc);
    if (from) {
      look(from);
    }
    return byPlace.get(place);
  };
  return {
    root,
    walk,
    order: [...order],
    at: (doc, id) =>
      doc
        ? doc === LOOSE
          ? id === undefined
            ? byKey(root, LOOSE)
            : byKey(root, `${LOOSE}#${id}`)
          : id === undefined
            ? reach(doc)
            : find(doc, id)
        : root,
    home: (change) => homeOf.get(change),
  };
}

/** The way down the tree to a node: which child, a level each. */
const wayDown = (o: One): number[] =>
  o.up ? [...wayDown(o.up), o.up.kids.indexOf(o)] : [];
/** The same as the page reads it: an algorithm's case comes before all else under its function. */
export function wayRead(o: One): number[] {
  for (let f = o.up; f; f = f.up) {
    const i = casesOf(f).findIndex((c) => c.o === o);
    if (i !== -1) {
      return [...wayDown(f), -1, i];
    }
  }
  return wayDown(o);
}

/**
 * The node next to one in a walk of its tree, after it or before, from one the walk leaves out too: a heading, one the change leaves alone,
 * by the `way` to each in that walk.
 */
export function beside(
  walk: readonly One[],
  from: One,
  down: boolean,
  way = wayDown
): One | undefined {
  const i = walk.indexOf(from);
  if (i !== -1) {
    return walk[i + (down ? 1 : -1)];
  }
  const at = way(from);
  const after = (o: One) => {
    const to = way(o);
    const k = to.findIndex((x, j) => x !== at[j]);
    return k !== -1 && (at[k] === undefined || to[k]! > at[k]);
  };
  return down ? walk.find(after) : walk.findLast((o) => !after(o));
}

/** A node in the change read again, by its key: the one of its name in its doc, wherever that is now, else the one that had that name before the change. */
export function sameIn(tree: OneTree, key: string): One | undefined {
  const doc = key.slice(0, key.indexOf("#"));
  const look = (x: One, is: (x: One) => boolean): One | undefined => {
    if (is(x)) {
      return x;
    }
    for (const k of x.kids) {
      const got =
        (doc === LOOSE || partsOf(k).some((p) => p.v.doc.path === doc)) &&
        look(k, is);
      if (got) {
        return got;
      }
    }
    return undefined;
  };
  const top = tree.at(key === LOOSE || doc === LOOSE ? LOOSE : doc);
  return (
    top &&
    (look(top, (x) => x.key === key) ??
      look(top, (x) =>
        x.pairs.some(
          ({ now, was }) =>
            now && was && keyOf(was) === key.replace(/#-?/, "#-")
        )
      ))
  );
}

/** Everything else, or a group of it: always at the root's end. */
const byKey = (root: One, key: string) => {
  const rest = root.kids.findLast((k) => k.key === LOOSE);
  return key === LOOSE ? rest : rest?.kids.find((k) => k.key === key);
};

/** Everything else: a group each for the code that misses its node, what its agent says needs none, and what needs none by rule. */
function restOf(
  review: Review,
  u: Units,
  excused: ReadonlyMap<string, string>,
  isNew: (mark: string) => boolean
) {
  const keyOf = (x: Item) => u.change.get(x.key);
  const items = changesFor("loose", review).filter((x) =>
    isNew(keyOf(x) ?? "")
  );
  const chips = u.chips && isNew(u.chips.mark) ? u.chips : undefined;
  if (!items.length && !chips) {
    return undefined;
  }
  const steps = walkOf({
    auto: [
      {
        title: "",
        text: "",
        at: {},
        items,
        keys: items.flatMap((x) => keyOf(x) ?? []),
      },
    ],
    needless: needlessOf(review) as ReadonlyMap<string, NeedlessKind>,
    excused,
    chips,
    keyOf,
  });
  const branch = {
    kind: "" as const,
    must: false,
    pairs: [],
    said: [],
    touched: true,
  };
  return {
    facts: { ...branch, key: LOOSE, name: REST, own: [] },
    groups: steps
      .flatMap(
        (s): Fold[] =>
          s.folds ?? [
            {
              title: s.title,
              why: s.text,
              items: s.items,
              keys: s.keys,
              files: [],
            },
          ]
      )
      .map((group) => ({
        ...branch,
        key: `${LOOSE}#${group.title}`,
        name: group.title,
        own: group.keys,
        group,
      })),
  };
}

/** Changes each once, a file's together: a card each. */
const byFile = (items: readonly Item[]): Item[] =>
  [
    ...Map.groupBy(
      new Map(items.map((x) => [x.key, x])).values(),
      (x) => x.f.path
    ).values(),
  ].flat();
/** The changes a node's own lines explain, before the change and after it, each once, a file's together. */
export const itemsOf = (o: One, review: Review): Item[] =>
  o.group
    ? o.group.items
    : byFile(partsOf(o).flatMap(({ v, id }) => changesAt(review, v, id)));
/** An algorithm's changes, its function's and its cases', whatever node before it they're read under too. */
export const codeOf = (o: One, review: Review): Item[] =>
  byFile([o, ...casesOf(o).map((c) => c.o)].flatMap((x) => itemsOf(x, review)));

/** The algorithm a node names the function of, or none. */
export const algoOf = (o: One): Algo | undefined => {
  const [p] = partsOf(o);
  return p && algosOf(p.v, joined(p.v)).get(p.id);
};
const casesBy = new WeakMap<One, readonly Case[]>();
/** A case of an algorithm, and how deep it is under the ones beside the first. */
export interface Case {
  o: One;
  depth: number;
  /** How many nodes with something to review its row has folded away under it. */
  away?: number;
}
/** The cases of the algorithm a node names the function of, in the tree's order, those the change leaves alone too. */
export function casesOf(o: One): readonly Case[] {
  let cases = casesBy.get(o);
  if (!cases) {
    const at = new Map(algoOf(o)?.cases.map((c) => [c.id, c.depth]));
    const [from] = partsOf(o);
    const under = (x: One): Case[] =>
      x.kids.flatMap((k) => {
        const [p] = partsOf(k);
        const depth = p?.v === from?.v ? at.get(p?.id ?? "") : undefined;
        return depth === undefined ? [] : [{ o: k, depth }, ...under(k)];
      });
    cases = at.size ? under(o) : [];
    casesBy.set(o, cases);
  }
  return cases;
}

/** The lines a node says are its own, in the file after the change: none for one that names no part of its code, never a guess. */
export const linesAt = (o: One): readonly CodePart[] =>
  partsOf(o)
    .flatMap(({ v, id }) => v.parts.get(id) ?? [])
    .filter((x) => x.side === "+");
/** The case a line of code is of: the one whose lines it's in, the shortest where one is in another's. */
export function caseOn(
  cases: readonly Case[],
  file: string,
  line: number
): One | undefined {
  let best: { o: One; n: number } | undefined;
  for (const { o } of cases) {
    for (const { file: at, first, last } of linesAt(o)) {
      const n = last - first;
      if (
        at === file &&
        line >= first &&
        line <= last &&
        n < (best?.n ?? 1e9)
      ) {
        best = { o, n };
      }
    }
  }
  return best?.o;
}

/**
 * What a pick shows and its check marks: the node alone, or, naming an algorithm's function, with its cases; folded, or with nothing of
 * its own to review, every node under it too.
 */
export function covers(o: One, folded: boolean): One[] {
  const cases = folded ? [] : casesOf(o).filter((c) => c.o.own.length);
  if (cases.length) {
    return [...(o.own.length ? [o] : []), ...cases.map((c) => c.o)];
  }
  const under = (x: One): One[] => [
    ...(x.own.length ? [x] : []),
    ...x.kids.flatMap((k) => (k.touched ? under(k) : [])),
  ];
  return o.own.length && !folded ? [o] : under(o);
}

/** Where a node is, as a route names it. */
export const placeOf = (o: One): { doc?: string; node?: string } => {
  const [part] = partsOf(o);
  if (part) {
    return { doc: part.v.doc.path, node: part.id };
  }
  const at = o.key.indexOf("#");
  return at === -1
    ? { doc: o.key, node: undefined }
    : { doc: o.key.slice(0, at), node: o.key.slice(at + 1) || undefined };
};

/** Marks, each once. */
export const marksOf = (list: readonly One[]) => [
  ...new Set(list.flatMap((o) => o.own)),
];

/** A row of the tree: a node, or the nodes in a row the change leaves alone, folded to one line. */
export type Row = {
  key: string;
  depth: number;
  /** For each level above: whether a line of a node there passes it. */
  guides: boolean[];
  last: boolean;
} & ({ one: One; open: boolean } | { same: One[] });

/** The fold of a row of nodes the change leaves alone, by its first. */
const sameKey = (first: One) => `~${first.key}`;

/**
 * The tree's rows: what the change touches unfolded, the rest folded, two or more in a row to one line; `folds` holds what was folded or
 * unfolded by hand, `all` unfolds the rest.
 */
export function rowsOf(
  root: One,
  folds: ReadonlyMap<string, boolean>,
  all: boolean
): Row[] {
  const out: Row[] = [];
  const add = (o: One, depth: number, guides: boolean[], last: boolean) => {
    // One with nothing under it is never open, so its row says the same whatever is unfolded, and stays as it's drawn
    const open =
      o.kids.length > 0 &&
      (folds.get(o.key) ??
        (all || (o.touched && o.kids.some((k) => k.touched))));
    out.push({ key: o.key, one: o, depth, guides, last, open });
    if (!open) {
      return;
    }
    const below = depth > 0 ? [...guides, !last] : guides;
    const { kids } = o;
    for (let i = 0; i < kids.length;) {
      let j = i;
      while (o.touched && j < kids.length && !kids[j]!.touched) {
        j++;
      }
      const same = kids.slice(i, j);
      if (same.length > 1 && !(folds.get(sameKey(same[0]!)) ?? all)) {
        out.push({
          key: sameKey(same[0]!),
          same,
          depth: depth + 1,
          guides: below,
          last: j === kids.length,
        });
        i = j;
        continue;
      }
      const to = Math.max(j, i + 1);
      for (; i < to; i++) {
        add(kids[i]!, depth + 1, below, i === kids.length - 1);
      }
    }
  };
  add(root, 0, [], true);
  return out;
}

/** How many rows a stretch holds before the next open node starts another: about a screen of them. */
const STRETCH = 30;
/**
 * The tree's rows in stretches, each laid out only as it comes near the view (one.css, .onerows): the root by itself, held at the top over
 * all of them, then a screen of rows or more, each stretch from an open node on, so a fold in one leaves the others as they're drawn.
 */
export function stretches(rows: readonly Row[]): Row[][] {
  const out: Row[][] = [rows.slice(0, 1), []];
  for (const r of rows.slice(1)) {
    if ("one" in r && r.open && out.at(-1)!.length >= STRETCH) {
      out.push([]);
    }
    out.at(-1)!.push(r);
  }
  return out.filter((x) => x.length);
}

/** Whether a row hides something to review: its check stands for that too. */
export const folded = (r: Row) =>
  "one" in r && !r.open && r.one.kids.some((k) => k.touched);

/** A node as the page beside the tree reads it. */
export interface Piece {
  o: One;
  /** How deep its row is in the tree. */
  depth: number;
  /** A heading over what follows it: nothing of its own to review. */
  bare: boolean;
  /**
   * How it's set apart from what's over it: a flow starts something new, a node is set apart more quietly, and one of a sentence reads
   * on from the node it's under.
   */
  level: "flow" | "node" | "short";
  /** The headings right over it, said with it in a line. */
  over: One[];
  /** Naming an algorithm's function, its cases, read with it as one: each as deep as it is, those the change leaves alone too. */
  cases: readonly Case[];
  /** Its changes the filter lets through, each under the first node on the page that explains it, and how many it hides. */
  items: Item[];
  off: number;
  /** What its cards show: its own changes, and in an algorithm's function those read under a node before it too, as it's read whole. */
  code: Item[];
  /** The nodes its other changes are read under. */
  under: One[];
  /** How many nodes with something to review its row has folded away. */
  away: number;
}

/**
 * The flow a node reads in, by the node that stands for it: its doc's, or Everything else; in the root tree, the one right under the root
 * that groups it with others, else the root.
 */
function flowOf(o: One): One {
  const whole = (x: One) => x.key === LOOSE || x.key.endsWith("#");
  let at = o;
  while (!whole(at) && at.up?.up) {
    at = at.up;
  }
  return whole(at) || at.kids.some((k) => k.touched) ? at : (at.up ?? at);
}
/** Whether a flow starts with it. */
const heads = (o: One) => flowOf(o) === o;

/**
 * The page beside the tree, a node after another as its rows have them (ADR-158): each one the change touches, a heading by its name
 * alone, and what the change leaves alone only where it was picked by hand (`asked`). What a row folds away is folded here too. Each says
 * how it's set apart from what's over it, and the headings a flow's name comes after are said with it, not each on its own. An
 * algorithm's cases are read with the node that names its function, not each on its own (ADR-164).
 */
export function pageOf(
  rows: readonly Row[],
  review: Review,
  asked: ReadonlySet<string>,
  shown: (it: Item) => boolean,
  /** What's as you left it when you checked it: there only on a node asked for. */
  old: (it: Item) => boolean = () => false
): Piece[] {
  const home = new Map<string, One>();
  const out: Piece[] = [];
  let flow: One | undefined;
  /** How deep the node is that short ones read on from. */
  let head = 0;
  let over: { o: One; depth: number }[] = [];
  const put = (
    p: Pick<Piece, "o" | "depth" | "bare"> & Partial<Piece>,
    short = false
  ) => {
    const now = flowOf(p.o);
    const starts = now !== flow;
    const before = over.map((x) => x.o);
    over = [];
    // In the middle of a flow again, after another that hangs in it: it says which
    const back = starts && now !== p.o && now.up && !before.includes(now);
    flow = now;
    if (!short || starts) {
      head = p.depth;
    }
    out.push({
      level: starts ? "flow" : short ? "short" : "node",
      over: back ? [now, ...before] : before,
      items: [],
      off: 0,
      code: [],
      under: [],
      away: 0,
      cases: [],
      ...p,
    });
  };
  /** The headings met since the last piece, now that something is read under them: a flow's name, then the last after it. */
  const headings = () => {
    const k = over.findLastIndex((x) => heads(x.o));
    const after = over.slice(k + 1);
    if (k !== -1) {
      over = over.slice(0, k + 1);
      put({ ...over.pop()!, bare: true });
    }
    const last = after.pop();
    over = after;
    if (last) {
      put({ ...last, bare: true });
    }
  };
  const read = new Set<One>();
  /** An algorithm's cases: those the change leaves alone, and those it touches as the rows show them, one folded away not there. */
  const casesAt = (i: number, o: One): Case[] => {
    const all = casesOf(o);
    const { depth } = rows[i]!;
    const shown = new Map<One, number>();
    for (let j = i + 1; all.length && (rows[j]?.depth ?? 0) > depth; j++) {
      const r = rows[j]!;
      if ("one" in r) {
        const under = folded(r) ? covers(r.one, true) : [];
        shown.set(r.one, under.filter((x) => x !== r.one).length);
      }
    }
    const its = all.flatMap((c) => {
      const away = shown.get(c.o);
      return c.o.touched && away === undefined
        ? []
        : [away ? { ...c, away } : c];
    });
    // One that says nothing new itself and leads to a node that isn't a case is that node's heading as well
    const cased = new Set(all.map((c) => c.o));
    const leads = (x: One): boolean =>
      x.kids.some((k) => k.touched && (!cased.has(k) || leads(k)));
    for (const c of its) {
      if (c.o.own.length || c.o.said.length || !leads(c.o)) {
        read.add(c.o);
      }
    }
    return its;
  };
  for (const [i, r] of rows.entries()) {
    if (!("one" in r) || read.has(r.one)) {
      continue;
    }
    const { one: o, depth } = r;
    const cases = o.touched && !folded(r) ? casesAt(i, o) : [];
    const bare =
      !o.own.length &&
      (depth === 0 || !o.said.length) &&
      !cases.some((c) => c.o.own.length || c.o.said.length);
    // The tree's first is the page's too only with something in it to read: its name is the project's
    if (
      !asked.has(o.key) &&
      (!o.touched || (depth === 0 && bare && !o.said.length))
    ) {
      continue;
    }
    const away = folded(r) ? covers(o, true).filter((x) => x !== o).length : 0;
    if (bare && !away && !asked.has(o.key)) {
      over.push({ o, depth });
      continue;
    }
    if (!heads(o)) {
      headings();
    }
    const all = byFile([
      ...(o.own.length || asked.has(o.key)
        ? itemsOf(o, review).filter((x) => !old(x) || !o.own.length)
        : []),
      ...cases.flatMap((c) => itemsOf(c.o, review)).filter((x) => !old(x)),
    ]);
    const mine = all.filter((x) => !home.has(x.key));
    const under = cases.length ? [] : all.flatMap((x) => home.get(x.key) ?? []);
    for (const x of mine) {
      home.set(x.key, o);
    }
    const items = mine.filter(shown);
    const code = cases.length ? all.filter(shown) : items;
    put(
      {
        o,
        depth,
        bare,
        items,
        off: (cases.length ? all : mine).length - code.length,
        code,
        under: [...new Set(under)],
        away,
        cases,
      },
      // A sentence, with no code and nothing under it, reads on from the node it's under
      !bare &&
        !o.group &&
        !all.length &&
        !cases.length &&
        depth > head &&
        !o.kids.some((k) => k.touched) &&
        !partsOf(o).some(({ v, id }) => v.sections.has(id))
    );
  }
  headings();
  return out;
}

/** The folds that show a node: each one above it open, and the row of untouched ones it's folded in. */
export function shows(o: One): string[] {
  const out: string[] = [];
  for (let x = o; x.up; x = x.up) {
    out.push(x.up.key);
    if (!x.touched && x.up.touched) {
      const { kids } = x.up;
      let i = kids.indexOf(x);
      while (i > 0 && !kids[i - 1]!.touched) {
        i--;
      }
      out.push(sameKey(kids[i]!));
    }
  }
  return out;
}
