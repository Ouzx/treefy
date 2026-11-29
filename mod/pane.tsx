import { atom, read, update } from "claude-code";
import type {
  Atom,
  ElementTable,
  EngineInterface,
  RenderElement,
  RenderInput,
  RenderPropsOf,
  UiScrollInput,
} from "claude-code";

import {
  catalog,
  idOf,
  label,
  leads,
  nodes,
  parse,
  reach,
  review,
  targetOf,
  textOf,
} from "../packages/core/src";
import type {
  Attach,
  Catalog,
  Diff,
  DocChange,
  FileChange,
  Hunk,
  Link,
  Node,
  Review,
  ReviewNote,
  Span,
  Target,
  Tour,
} from "../packages/core/src";
import { openDesktop, sessionLines, tourLines } from "./catchup";
import type { Line } from "./catchup";
import { ioOf } from "./io";
import { prLines, prPress, readPrs } from "./prs";
import type { Prs } from "./prs";
import type { PaneData as Stored, PaneView } from "./state";
import { storeOf } from "./store";
import { CHANGE, item, layout, lead, runs } from "./view";
import type { Item, Look, Run } from "./view";

/** The review pane's id, and its state: what it shows, and where it stands. */
export const PANE = "treefy-review";
const FRESH: PaneView = {
  nav: 0,
  tree: 0,
  code: 0,
  col: "tree",
  open: [],
  flip: [],
};
/** The pane's data as the core types it: the contract holds it as plain JSON. */
type PaneData = Omit<
  Stored,
  "catalog" | "review" | "session" | "tour" | "prs"
> & {
  catalog?: Catalog;
  review?: Review;
  session?: { id: string; notes: ReviewNote[] };
  tour?: Tour | null;
  prs?: Prs;
};
const DATA = atom(
  { plugin: "treefy", key: "review" } as const,
  {},
  { shape: "review-1" }
) as Atom<PaneData>;
const VIEW = atom({ plugin: "treefy", key: "pane" } as const, FRESH, {
  shape: "pane-1",
});

/** From this many columns the root tree gets a column of its own; narrower, the flows are a picker above the tree. */
const WIDE = 120;
const DIM: Look = { dimColor: true };
const WARN: Look = { color: "warning" };

type Col = PaneView["col"];
/** One row of a column: its rails, a gutter mark, its words, the node it belongs to, and the Button it is when it has a key. */
type Row = {
  rails: string;
  runs: Run[];
  gutter?: Run;
  look?: Look;
  key?: string;
  node?: string;
};
/** One row of the code: a file's header, a hunk's header, or a line of the hunk (by its place among the lines drawn). */
type CodeRow = { file: FileChange; hunk: number; line?: number; head?: true };
/** A tree doc as the root tree shows it: the variant's version where its review holds the doc, else the working tree's. */
type Shelf = Map<string, { title: string; tree: string; attach: Attach[] }>;

/** A target in words. */
const what = (t: Target) =>
  t.kind === "branch"
    ? `the branch ${t.name}`
    : t.kind === "worktree"
      ? `the uncommitted changes in ${t.path}`
      : `the commit ${t.rev}`;
const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? "" : "s"}`;
/** A review in a line. */
const summary = (r: Review) =>
  `Reviewing ${what(r.target)}: ${plural(r.docs.length, "flow")}, ${plural(r.files.length, "file")}, ${r.flags.length ? plural(r.flags.length, "flag") : "no flags"}.`;
/** The flow a review opens on: the first doc it changed, else the first that explains its code. */
const first = (r: Review) =>
  (r.docs.find((d) => d.status !== "unchanged") ?? r.docs[0])?.path;
const failed = (err: unknown) =>
  `treefy: ${err instanceof Error ? err.message : String(err)}`;
const toggled = (list: string[], x: string) =>
  list.includes(x) ? list.filter((y) => y !== x) : [...list, x];

/** /treefy-review [word]: reads the change a word names, as `treefy review` does, and what else there is to review, into the pane. */
export async function open(
  $: EngineInterface,
  word: string | undefined
): Promise<string> {
  await update($, DATA, (d) => ({
    ...d,
    loading: `Reading ${word ?? "the change here"}…`,
    error: undefined,
  }));
  await $.ui.open({ id: PANE, title: "Review" });
  const io = ioOf($);
  try {
    const root = (await io.git(["rev-parse", "--show-toplevel"])).trim();
    const target = await targetOf(io, root, word);
    const [r, c, session, tour] = await Promise.all([
      review(io, root, target),
      catalog(io, root),
      sessionOf($, root),
      tourOf($, root, idOf(target)),
    ]);
    await update($, DATA, () => ({
      root,
      catalog: c,
      review: r,
      session,
      tour,
    }));
    await update($, VIEW, () => ({ ...FRESH, doc: first(r) }));
    return summary(r);
  } catch (err) {
    const error = failed(err);
    await update($, DATA, (d) => ({ ...d, loading: undefined, error }));
    return error;
  }
}

/** The review session the app shows, with every note: none before the first. */
export async function sessionOf($: EngineInterface, dir: string) {
  const s = await storeOf($, dir);
  const id = await s.active();
  return id ? { id, notes: await s.notes(id) } : undefined;
}

/** An entry's tour, or null when it has none. */
async function tourOf($: EngineInterface, dir: string, entry: string) {
  return (await (await storeOf($, dir)).tour(entry)) ?? null;
}

/** The review the pane shows, if any. */
export async function shownReview($: EngineInterface) {
  return (await read($, DATA)).review;
}

/** The session read again, as the app's person writes: the Session tab follows. */
export async function catchUp($: EngineInterface) {
  const d = await read($, DATA);
  if (d.root) {
    const session = await sessionOf($, d.root);
    if (JSON.stringify(session) !== JSON.stringify(d.session)) {
      await update($, DATA, (x) => ({ ...x, session }));
    }
  }
}

/** Opens the pane at a tab, reading the change here when it shows none yet. */
export async function openAt(
  $: EngineInterface,
  tab: NonNullable<PaneView["tab"]>
) {
  await ((
    await read($, DATA)
  ).review
    ? $.ui.open({ id: PANE, title: "Review" })
    : open($, undefined));
  await update($, VIEW, (v) => ({ ...v, tab, list: 0 }));
}

/** The variant picker: reads another variant's review, keeping what there is to review. */
async function choose($: EngineInterface, id: string) {
  const d = await read($, DATA);
  const target = d.catalog?.variants.find((v) => v.id === id)?.target;
  if (!d.root || !target || (d.review && idOf(d.review.target) === id)) {
    return;
  }
  await update($, DATA, (x) => ({
    ...x,
    loading: `Reading ${what(target)}…`,
    error: undefined,
  }));
  try {
    const [r, tour] = await Promise.all([
      review(ioOf($), d.root, target),
      tourOf($, d.root, id),
    ]);
    await update($, DATA, (x) => ({
      ...x,
      review: r,
      tour,
      loading: undefined,
    }));
    await update($, VIEW, (v) => ({ ...FRESH, doc: first(r), tab: v.tab }));
  } catch (err) {
    await update($, DATA, (x) => ({
      ...x,
      loading: undefined,
      error: failed(err),
    }));
  }
}

/** Ask about this: a draft about what is selected, put in the prompt for the person to finish. */
async function ask($: EngineInterface) {
  const [d, v] = [await read($, DATA), await read($, VIEW)];
  if (!d.review) {
    return;
  }
  const done = await $.prompt.fill({
    text: draft(d.review, v, model(d, v, columns)),
    mode: "insert",
  });
  if (!done.isFilled) {
    $.ui.toast(
      `The draft did not reach the prompt${done.refusal ? `: ${done.refusal}` : ""}`
    );
  }
}

/** The columns the pane was last drawn across: a scroll lays the rows out as the drawing did. */
let columns = 80;

/** Draws the pane from its state. */
export async function draw($: EngineInterface, e: RenderInput<"Pane">) {
  const [d, v] = [await read($, DATA), await read($, VIEW)];
  columns = e.props.bodyColumns;
  return pane($.ui.resolve(e), d, v, e.props, {
    view: (fn) => update($, VIEW, fn),
    variant: (id) => choose($, id),
    ask: () => ask($),
    desktop: () =>
      d.root && d.review && openDesktop($, d.root, idOf(d.review.target)),
    prs: (key) => prs($, key),
  });
}

/** A wheel or the scroll keys over the pane. */
export async function scroll($: EngineInterface, e: UiScrollInput) {
  const d = await read($, DATA);
  if (d.review) {
    await update($, VIEW, (v) =>
      (v.tab ?? "review") === "review"
        ? scrolled(d, v, e)
        : {
            ...v,
            list: Math.max(
              0,
              Math.min((v.list ?? 0) + e.by, lines(d, v).length - 1)
            ),
          }
    );
  }
}

/** What the Session, the Tour or the PRs tab lists. */
const lines = (d: PaneData, v: PaneView): Line[] => {
  const entry = idOf(d.review!.target);
  return v.tab === "session"
    ? sessionLines(d.session, entry)
    : v.tab === "prs"
      ? prLines(d.prs, d.session?.notes ?? [], v.confirm)
      : tourLines(d.tour, v.step ?? 0, entry);
};

/** A press on the PRs tab: an action asked, confirmed or let go; the PRs read again after one ran, or when asked. */
async function prs($: EngineInterface, key: string) {
  const [d, v] = [await read($, DATA), await read($, VIEW)];
  const { confirm, again } = await prPress($, key, d.prs, v.confirm);
  await update($, VIEW, (x) => ({ ...x, confirm }));
  if (again && d.root) {
    const root = d.root;
    await update($, DATA, (x) => ({ ...x, prs: undefined }));
    const read = await readPrs($, root);
    await update($, DATA, (x) => ({ ...x, prs: read }));
  }
}

/** The column under the pointer (else the one moved last) moves, and the other follows. */
function scrolled(d: PaneData, v: PaneView, e: UiScrollInput): PaneView {
  const m = model(d, v, columns);
  const x = e.pointer?.column;
  const col: Col =
    x === undefined
      ? v.col
      : m.wide && x < m.x.tree
        ? "nav"
        : x < m.x.code
          ? "tree"
          : "code";
  const to = (n: number, rows: number) => Math.max(0, Math.min(n, rows - 1));
  if (col === "nav") {
    return { ...v, col, nav: to(v.nav + e.by, m.nav.rows.length) };
  }
  if (col === "tree") {
    const tree = to(v.tree + e.by, m.tree.length);
    return { ...v, col, tree, code: m.codeAt(tree) ?? v.code };
  }
  const code = to(v.code + e.by, m.code.length);
  return { ...v, col, code, tree: m.treeAt(code) ?? v.tree };
}

/** A hunk's lines as drawn: its ` `, `+` and `-` lines, without git's notes on a missing newline. */
const body = (h: Hunk) => h.lines.filter((l) => l[0] !== "\\");
/** Each line of a hunk as drawn, by its number in the file after the change ('+') or before it ('-'); none where that file lacks it. */
function numbers(h: Hunk, side: Diff) {
  let n = side === "+" ? h.new : h.old;
  return body(h).map((l) =>
    l[0] === (side === "+" ? "-" : "+") ? undefined : n++
  );
}
/** Whether a link's symbol holds a line, by its number in the file the symbol's lines count in. */
const holds = (l: Link, n: number | undefined) =>
  !!l.lines && n !== undefined && n >= l.lines.first && n <= l.lines.last;
/** Text a surface draws: control characters (a carriage return, an escape, a C1 control) as a replacement mark. */
const clean = (s: string) =>
  s.replaceAll(/[\u0000-\u0008\u000B-\u001F\u007F-\u009F]/g, "�");
/** Spans as the pane shows them: a wikilink by its display words, where it has them. */
const shown = (list: Span[]): Span[] =>
  list.map((s) =>
    s.kind === "wikilink" && s.display
      ? { ...s, text: s.display }
      : "spans" in s
        ? { ...s, spans: shown(s.spans) }
        : s
  );
const named = (n: Node) => label(n) || textOf(n.spans);

/** The runs between two places of their text. */
function slice(list: Run[], a: number, b: number): Run[] {
  let at = 0;
  return list.flatMap((r) => {
    const [s, e] = [Math.max(a, at), Math.min(b, at + r.text.length)];
    at += r.text.length;
    return s < e
      ? [
          {
            ...r,
            text: r.text.slice(
              s - (at - r.text.length),
              e - (at - r.text.length)
            ),
          },
        ]
      : [];
  });
}

/** Runs cut into rows, the first `first` wide and the rest `rest`, at a space where one is near. */
function wrap(list: Run[], first: number, rest = first): Run[][] {
  const text = list.map((r) => r.text).join("");
  const out: Run[][] = [];
  let at = 0;
  for (
    let w = Math.max(first, 8);
    text.length - at > w;
    w = Math.max(rest, 8)
  ) {
    const space = text.lastIndexOf(" ", at + w);
    const end = space > at ? space : at + w;
    out.push(slice(list, at, end));
    at = space > at ? space + 1 : end;
  }
  return [...out, slice(list, at, text.length)];
}

/** A hunk's lines from `from` to `to`, under a header of their own: git's header for the whole hunk, a new one for a part. */
function chunk(h: Hunk, from: number, to: number) {
  const lines = body(h);
  let [o, n] = [h.old, h.new];
  for (const l of lines.slice(0, from)) {
    if (l[0] !== "+") {
      o++;
    }
    if (l[0] !== "-") {
      n++;
    }
  }
  const part = lines.slice(from, to);
  const [ol, nl] = [
    part.filter((l) => l[0] !== "+").length,
    part.filter((l) => l[0] !== "-").length,
  ];
  // An empty side names the line before it, as git writes it
  return [
    `@@ -${ol ? o : Math.max(0, o - 1)},${ol} +${nl ? n : Math.max(0, n - 1)},${nl} @@`,
    ...part.map(clean),
  ].join("\n");
}

/** The flow's tree diff as rows: its doc's flags, then each line wrapped to the width, with a node's flags and open section under it. */
function treeRows(
  doc: DocChange,
  r: Review,
  open: string[],
  width: number
): Row[] {
  const rows: Row[] = [];
  const flags = r.flags.filter((f) => "doc" in f && f.doc === doc.path);
  const marked = (text: string, rails: string): Row[] =>
    wrap([{ text, look: WARN }], width - rails.length - 2).map((list, i) => ({
      rails,
      gutter: { text: i ? "  " : "! ", look: WARN },
      runs: list,
    }));
  for (const f of flags) {
    if (!("node" in f)) {
      rows.push(...marked(f.text, ""));
    }
  }
  const sections = new Map(
    doc.sections.flatMap((s) => (s.node ? [[s.node, s] as const] : []))
  );
  let under: Row[] = [];
  for (const l of layout(
    parse(doc.tree).roots.map((n, i) => item(n, `${i}`, 0)),
    () => true,
    () => true
  )) {
    const node = l.it.id;
    const look = l.diff && CHANGE[l.diff];
    if (!l.note) {
      (rows.push(...under), (under = []));
    }
    if (l.gap) {
      rows.push({ rails: l.rails || " ", runs: [], node, look });
    } else if (l.note) {
      rows.push(
        ...wrap(runs(shown(l.note)), width - l.rails.length).map((list) => ({
          rails: l.rails,
          runs: list,
          node,
          look,
        }))
      );
    } else {
      // What follows the node's line (its rest, its flags, its section) lines up with its text
      const rails = l.rails
        ? l.rails.replace("├──", "│  ").replace("└──", "   ")
        : l.it.kids.length
          ? "│ "
          : "  ";
      const section = sections.get(node);
      const mine = flags.filter((f) => "node" in f && f.node === node);
      const marks: Run[] = [
        ...(section ? [{ text: " §", look: section.change ? WARN : DIM }] : []),
        ...(mine.length ? [{ text: " !", look: WARN }] : []),
      ];
      const parts = wrap(
        [...runs(shown(lead(l.it.node.spans, l.pad))), ...marks],
        width - l.rails.length,
        width - rails.length
      );
      rows.push(
        ...parts.map((list, i) => ({
          rails: i ? rails : l.rails,
          runs: list,
          node,
          look,
          key: i ? `n:${node}:${i}` : `n:${node}`,
        }))
      );
      const name = `${doc.path} › ${named(l.it.node)}: `;
      for (const f of mine) {
        under.push(
          ...marked(
            f.text.startsWith(name) ? f.text.slice(name.length) : f.text,
            rails
          ).map((x) => ({ ...x, node }))
        );
      }
      for (const line of section && open.includes(node) ? section.lines : []) {
        const change =
          line[0] === "+" || line[0] === "-" ? CHANGE[line[0]] : undefined;
        const parts = wrap(
          [{ text: line.slice(1), look: {} }],
          width - rails.length - 2
        );
        under.push(
          ...parts.map((list) => ({
            rails,
            gutter: { text: "┆ ", look: DIM },
            runs: list,
            node,
            look: change,
          }))
        );
      }
    }
  }
  return [...rows, ...under];
}

/** Every changed file as rows: its header, then each hunk's header and lines; a file with no hunks has one row for the whole. */
const codeRows = (files: FileChange[]): CodeRow[] =>
  files.flatMap((file): CodeRow[] => [
    { file, hunk: file.hunks.length ? 0 : -1, head: true },
    ...(file.hunks.length
      ? file.hunks.flatMap((h, hunk): CodeRow[] => [
          { file, hunk },
          ...body(h).map((_, line) => ({ file, hunk, line })),
        ])
      : [{ file, hunk: -1 }]),
  ]);

/** The tree docs as the root tree shows them. */
function shelf(d: PaneData): Shelf {
  const out: Shelf = new Map((d.catalog?.flows ?? []).map((f) => [f.path, f]));
  for (const doc of d.review?.docs ?? []) {
    out.set(doc.path, doc);
  }
  return out;
}

/**
 * The root tree as rows: each tree a node attaches opened in place under it (open when it leads to a change, or flipped by
 * hand), a tree already open higher up the same path left as a plain link; then the trees the root can't reach.
 */
function navOf(d: PaneData, docs: Shelf, flip: string[]) {
  const graph = new Map(
    [...docs].map(([p, x]) => [p, x.attach.map((a) => a.doc)])
  );
  const lit = leads(
    graph,
    new Set(
      d.review!.docs.filter((x) => x.status !== "unchanged").map((x) => x.path)
    )
  );
  const meta = new Map<
    string,
    { doc: string; node: string; opens: string[]; lit: boolean }
  >();
  const grow = (
    doc: string,
    node: Node,
    id: string,
    depth: number,
    chain: string[],
    pre: string
  ): Item => {
    const key = `${pre}${doc}#${id}`;
    const attach = docs.get(doc)!.attach.filter((a) => a.node === id);
    const opens = attach.filter(
      (a) => !chain.includes(a.doc) && docs.has(a.doc)
    );
    meta.set(key, {
      doc,
      node: id,
      opens: opens.map((a) => a.doc),
      lit: attach.some((a) => lit.has(a.doc)),
    });
    const open = opens.some((a) => lit.has(a.doc)) !== flip.includes(key);
    const kids = node.children.map((c, i) =>
      grow(doc, c, `${id}.${i}`, depth + 1, chain, pre)
    );
    return {
      id: key,
      node,
      depth,
      kids: [
        ...(open
          ? opens.flatMap((a) =>
              plant(a, depth + 1, [...chain, a.doc], `${key}>`)
            )
          : []),
        ...kids,
      ],
    };
  };
  const plant = (
    a: { doc: string; at?: string },
    depth: number,
    chain: string[],
    pre: string
  ): Item[] => {
    const tree = parse(docs.get(a.doc)!.tree);
    const at = a.at?.replaceAll(/\s+/g, " ");
    const picked = at
      ? nodes(tree)
          .filter(([, n]) => n.diff !== "-" && label(n) === at)
          .slice(0, 1)
      : tree.roots.map((n, i): [string, Node] => [`${i}`, n]);
    return picked.map(([id, n]) => grow(a.doc, n, id, depth, chain, pre));
  };
  const root =
    d.catalog?.root && docs.has(d.catalog.root) ? d.catalog.root : undefined;
  const reached = reach(root, graph);
  const tops = [
    ...(root ? [root] : []),
    ...[...docs.keys()].filter((p) => !reached.has(p)).sort(),
  ].flatMap((p) => plant({ doc: p }, 0, [p], ""));
  const lights = (it: Item): boolean =>
    meta.get(it.id)!.lit ||
    it.node.notes.some((n) => !!n.diff) ||
    it.kids.some((k) => !!k.node.diff || lights(k));
  const rows = layout(
    tops,
    () => true,
    () => true
  ).flatMap((l): Row[] => {
    if (l.note) {
      return [];
    }
    const look = l.diff && CHANGE[l.diff];
    if (l.gap) {
      return [{ rails: l.rails || " ", runs: [], look }];
    }
    const mark: Run[] = lights(l.it) ? [{ text: " ±", look: WARN }] : [];
    return [
      {
        rails: l.rails,
        runs: [...runs(shown(lead(l.it.node.spans, l.pad))), ...mark],
        look,
        key: `r:${l.it.id}`,
      },
    ];
  });
  return { rows, meta };
}

/** Where a doc hangs in the root tree: the root's title, the label of each node that attaches the next tree, the doc's title. */
function crumbs(d: PaneData, docs: Shelf, doc: string): string[] {
  const title = (p: string) => docs.get(p)?.title ?? p;
  const root = d.catalog?.root;
  const from = new Map<string, Attach & { by: string }>();
  const seen = new Set(root && docs.has(root) ? [root] : []);
  for (const queue = [...seen]; queue.length;) {
    const p = queue.shift()!;
    for (const a of docs.get(p)?.attach ?? []) {
      if (!seen.has(a.doc)) {
        (seen.add(a.doc), from.set(a.doc, { ...a, by: p }), queue.push(a.doc));
      }
    }
  }
  if (!root || !seen.has(doc)) {
    return [title(doc)];
  }
  const path: string[] = [];
  for (let a = from.get(doc); a; a = from.get(a.by)) {
    const n = nodes(parse(docs.get(a.by)!.tree)).find(
      ([id]) => id === a!.node
    )?.[1];
    path.unshift(n ? label(n) : a.node);
  }
  return doc === root ? [title(root)] : [title(root), ...path, title(doc)];
}

/** What a drawing, a press and a scroll compute from the state: the layout, each column's rows, and how the two sides match. */
function model(d: PaneData, v: PaneView, columns: number) {
  const r = d.review!;
  const doc =
    r.docs.find((x) => x.path === v.doc) ??
    r.docs.find((x) => x.path === first(r));
  const wide = columns >= WIDE;
  const nav = wide ? Math.min(32, Math.floor(columns * 0.22)) : 0;
  const rest = columns - nav - (wide ? 2 : 1);
  const w = {
    nav,
    tree: Math.floor(rest * 0.45),
    code: rest - Math.floor(rest * 0.45),
  };
  const x = {
    tree: wide ? nav + 1 : 0,
    code: (wide ? nav + 1 : 0) + w.tree + 1,
  };
  const docs = shelf(d);
  const tree: Row[] = doc
    ? treeRows(doc, r, v.open, w.tree)
    : [
        {
          rails: "",
          runs: [{ text: "No flow explains this change.", look: DIM }],
        },
      ];
  const code = codeRows(r.files);
  const links = doc ? r.links.filter((l) => l.doc === doc.path) : [];
  const names = new Map(
    doc ? nodes(parse(doc.tree)).map(([id, n]) => [id, named(n)]) : []
  );
  // Each node's first row; each hunk's anchor (the header of its file for a file's first hunk, else its own) and its first line's row
  const rowOf = new Map<string, number>();
  tree.forEach(
    (row, i) =>
      row.key &&
      row.node !== undefined &&
      !rowOf.has(row.node) &&
      rowOf.set(row.node, i)
  );
  const anchor = new Map<string, number>();
  const start = new Map<string, number>();
  code.forEach((row, i) => {
    const k = `${row.file.path}:${row.hunk}`;
    if (row.line === undefined) {
      anchor.has(k) || anchor.set(k, i);
    } else if (row.line === 0) {
      start.set(k, i);
    }
  });
  const least = (list: (number | undefined)[]) =>
    list.filter((n): n is number => n !== undefined).sort((a, b) => a - b)[0];
  /** The code row a link goes to: its symbol's first line in the hunk, when that comes after the hunk's first change; else the hunk's anchor. */
  const landing = (l: Link) => {
    const k = `${l.file}:${l.hunk}`;
    const h = l.lines && r.files.find((f) => f.path === l.file)?.hunks[l.hunk];
    const i = h ? numbers(h, l.lines!.side).findIndex((n) => holds(l, n)) : -1;
    return h && i > body(h).findIndex((x) => x[0] !== " ")
      ? start.get(k)! + i
      : anchor.get(k);
  };
  /** The code row a node's hunks start at: its own, else the ones of the nodes below it. */
  const codeOf = (node: string) => {
    const own = links.filter((l) => l.node === node);
    return least(
      (own.length
        ? own
        : links.filter((l) => l.node.startsWith(`${node}.`))
      ).map(landing)
    );
  };
  /** The tree row a hunk's nodes start at. */
  const treeOf = (file: string, hunk: number) =>
    least(
      links
        .filter((l) => l.file === file && l.hunk === hunk)
        .map((l) => rowOf.get(l.node))
    );
  /** The tree row a line of a hunk brings: the nodes whose symbol holds it, else the ones whose symbol holds the nearest line above it. */
  const nodeAt = (c: CodeRow) => {
    const h = c.file.hunks[c.hunk]!;
    const own = links.filter(
      (l) => l.file === c.file.path && l.hunk === c.hunk && l.lines
    );
    const at = { "+": numbers(h, "+"), "-": numbers(h, "-") };
    for (let j = c.line!; j >= 0 && own.length; j--) {
      const n = least(
        own
          .filter((l) => holds(l, at[l.lines!.side][j]))
          .map((l) => rowOf.get(l.node))
      );
      if (n !== undefined) {
        return n;
      }
    }
  };
  /** Where one side goes when the other's top row is at `at`: the match of the nearest item at or above it that has one, else below. */
  const follow = <T,>(
    items: T[],
    at: number,
    match: (x: T) => number | undefined
  ) => {
    const i = Math.max(0, at);
    for (const x of [
      ...items.slice(0, i + 1).reverse(),
      ...items.slice(i + 1),
    ]) {
      const n = match(x);
      if (n !== undefined) {
        return n;
      }
    }
    return undefined;
  };
  const order = [...rowOf.keys()];
  const hunks = [...anchor.keys()].map(
    (k) =>
      [
        k.slice(0, k.lastIndexOf(":")),
        +k.slice(k.lastIndexOf(":") + 1),
      ] as const
  );
  return {
    doc,
    wide,
    w,
    x,
    top: wide || !r.docs.length ? 1 : 2,
    tree,
    code,
    nav: wide
      ? navOf(d, docs, v.flip)
      : {
          rows: [] as Row[],
          meta: new Map<
            string,
            { doc: string; node: string; opens: string[] }
          >(),
        },
    links,
    sections: new Set(
      doc?.sections.flatMap((s) => (s.node ? [s.node] : [])) ?? []
    ),
    name: (node: string) => clean(names.get(node) ?? node),
    crumbs: (p: string) => crumbs(d, docs, p).map(clean),
    codeOf,
    treeOf,
    codeAt: (t: number) =>
      follow(order, order.indexOf(tree[t]?.node ?? ""), codeOf),
    treeAt: (c: number) => {
      const row = code[c];
      const near = row?.line === undefined ? undefined : nodeAt(row);
      return (
        near ??
        follow(
          hunks,
          row
            ? hunks.findIndex(([f, h]) => f === row.file.path && h === row.hunk)
            : 0,
          ([f, h]) => treeOf(f, h)
        )
      );
    },
  };
}
type Model = ReturnType<typeof model>;

/** A node's press: select it, open or close its section, and bring the hunks it explains to the top of the code. */
const pressNode = (m: Model, v: PaneView, node: string): PaneView => ({
  ...v,
  col: "tree",
  sel: { node },
  open: m.sections.has(node) ? toggled(v.open, node) : v.open,
  code: m.codeOf(node) ?? v.code,
});

/** A hunk's press: select it, and bring the nodes that explain it to the top of the tree, in the flow its first link names when this one has none. */
function pressHunk(
  d: PaneData,
  m: Model,
  v: PaneView,
  file: string,
  hunk: number,
  columns: number
): PaneView {
  const doc =
    m.treeOf(file, hunk) === undefined
      ? d.review!.links.find((l) => l.file === file && l.hunk === hunk)?.doc
      : undefined;
  const x = doc ? { ...show(v, doc), code: v.code } : v;
  return {
    ...x,
    col: "code",
    sel: { file, hunk },
    tree: (doc ? model(d, x, columns) : m).treeOf(file, hunk) ?? x.tree,
  };
}

/** Shows a flow of the review: the center starts over, the root tree stays as it is. */
const show = (v: PaneView, doc: string): PaneView => ({
  ...FRESH,
  nav: v.nav,
  flip: v.flip,
  doc,
  col: v.col,
});

/** A press in the root tree: open or close the tree the line attaches, and show the flow it leads to, when the review has it. */
function pressNav(d: PaneData, m: Model, v: PaneView, key: string): PaneView {
  const it = m.nav.meta.get(key);
  if (!it) {
    return v;
  }
  const flip = it.opens.length ? toggled(v.flip, key) : v.flip;
  const doc = [...it.opens, it.doc].find((p) =>
    d.review!.docs.some((x) => x.path === p)
  );
  return doc && doc !== m.doc?.path
    ? { ...show(v, doc), flip, col: "nav" }
    : { ...v, flip, col: "nav" };
}

/** Lines of a file: `path:first-last`, or `path:line` for one. */
const span = (file: string, first: number, last: number) =>
  `${file}:${first}${last > first ? `-${last}` : ""}`;
/** A hunk's place: its file and the lines it covers after the change (before it, for a hunk that only removes). */
const place = (file: string, h?: Hunk) =>
  h
    ? h.newLines
      ? span(file, h.new, h.new + h.newLines - 1)
      : span(file, h.old, h.old)
    : file;

/** The draft Ask about this puts in the prompt: the review, then the node or hunk selected and what it ties to, else the flow. */
function draft(r: Review, v: PaneView, m: Model) {
  const head = `In the review of ${what(r.target)}, about`;
  const at = (file: string, hunk: number) =>
    place(file, r.files.find((f) => f.path === file)?.hunks[hunk]);
  const sel = v.sel;
  if (sel && "node" in sel && m.doc) {
    // A node's code: its symbol's lines, else the hunks it explains
    // A symbol's lines name its code only where they count in the file after the change; else the hunk's place does
    const code = [
      ...new Set(
        m.links
          .filter((l) => l.node === sel.node)
          .map((l) =>
            l.lines?.side === "+"
              ? span(l.file, l.lines.first, l.lines.last)
              : at(l.file, l.hunk)
          )
      ),
    ];
    return `${head} "${m.name(sel.node)}" in ${m.doc.path}${code.length ? `, and its code at ${code.join(", ")}` : ""}: `;
  }
  if (sel && "file" in sel) {
    const name = (doc: string, id: string) => {
      const n = nodes(
        parse(r.docs.find((x) => x.path === doc)?.tree ?? "")
      ).find(([x]) => x === id)?.[1];
      return n ? named(n) : id;
    };
    const by = [
      ...new Set(
        r.links
          .filter((l) => l.file === sel.file && l.hunk === sel.hunk)
          .map((l) => `"${name(l.doc, l.node)}" in ${l.doc}`)
      ),
    ];
    return `${head} the change at ${at(sel.file, sel.hunk)}${by.length ? `, which ${by.join(" and ")} explain${by.length > 1 ? "" : "s"}` : ""}: `;
  }
  return m.doc
    ? `${head} the flow ${m.doc.title} (${m.doc.path}): `
    : `${head} its code: `;
}

type Els = Pick<ElementTable, "Box" | "Text" | "Button" | "Select" | "Code">;
/** What the pane's presses do: change where it stands (from the latest state), read another variant, put a draft in the prompt. */
type Acts = {
  view: (fn: (v: PaneView) => PaneView) => unknown;
  variant: (id: string) => unknown;
  ask: () => unknown;
  desktop: () => unknown;
  prs: (key: string) => unknown;
};

/**
 * The review pane: the variant at the top; the root tree (a column when the pane is wide) or a picker of the flows (when it
 * isn't); the flow's tree diff beside the code. Each column draws only the rows its window shows, from its own first row.
 */
function pane(
  els: Els,
  d: PaneData,
  v: PaneView,
  props: Pick<RenderPropsOf["Pane"], "bodyColumns" | "scroll" | "placement">,
  act: Acts
): RenderElement {
  const { Box, Text, Button, Select, Code } = els;
  // A read that fails keeps the review shown, and says why beside its picker
  if (d.error && !d.review) {
    return <Text color="warning">{clean(d.error)}</Text>;
  }
  if (d.loading) {
    return <Text dimColor>{clean(d.loading)}</Text>;
  }
  if (!d.review) {
    return (
      <Text dimColor>
        Run /treefy-review to review a change: a branch, a worktree or a commit.
      </Text>
    );
  }
  const r = d.review;
  if (props.placement === "widget") {
    return <Text>{clean(summary(r))}</Text>;
  }
  const tab = v.tab ?? "review";
  const open = d.session?.notes.filter((n) => !n.resolved).length ?? 0;
  const tabs = (
    [
      ["review", "Change"],
      ["session", open ? `Session ${open}` : "Session"],
      ["tour", "Tour"],
      ["prs", "PRs"],
    ] as const
  ).map(([k, name]) => (
    <Button
      key={`tab:${k}`}
      plain
      onPress={async () => {
        await act.view((x) => ({ ...x, tab: k, list: 0 }));
        if (k === "prs") {
          await act.prs("prs:again");
        }
      }}
    >
      <Text inverse={tab === k}>{name}</Text>
    </Button>
  ));
  if (tab !== "review") {
    const rows = Math.max(1, props.scroll.bodyRows - 1);
    const steps = d.tour?.steps.length ?? 0;
    const step = (by: number) => () =>
      act.view((x) => ({
        ...x,
        list: 0,
        step: Math.max(0, Math.min(steps - 1, (x.step ?? 0) + by)),
      }));
    // A tour step's node, opened in the review: its flow shown, the node pressed
    const shown = () =>
      act.view((x) => {
        const at = d.tour?.steps[x.step ?? 0]?.at;
        const doc = r.docs.find((y) => y.path === at?.doc);
        if (!doc) {
          return { ...x, tab: "review" };
        }
        const y: PaneView = { ...show(x, doc.path), tab: "review" };
        const id = nodes(parse(doc.tree)).find(
          ([, n]) => label(n) === at?.node
        )?.[0];
        return id ? pressNode(model(d, y, props.bodyColumns), y, id) : y;
      });
    return (
      <Box flexDirection="column">
        <Box flexDirection="row" gap={1} height={1} overflow="hidden">
          {tabs}
          {tab === "tour" && steps > 0 && (
            <>
              <Button key="tour:back" plain onPress={step(-1)}>
                ‹ Back
              </Button>
              <Button key="tour:next" plain onPress={step(1)}>
                Next ›
              </Button>
              <Button key="tour:show" plain onPress={shown}>
                Show in review
              </Button>
            </>
          )}
        </Box>
        <Box key={tab} flexDirection="column" height={rows} overflow="hidden">
          {lines(d, v)
            .slice(v.list ?? 0, (v.list ?? 0) + rows)
            .map((l) => (
              <Box flexDirection="row" gap={1} height={1} overflow="hidden">
                <Text wrap="truncate-end" {...l.look}>
                  {clean(l.text) || " "}
                </Text>
                {l.press?.map((b) => (
                  <Button key={b.key} plain onPress={() => act.prs(b.key)}>
                    {b.label}
                  </Button>
                ))}
              </Box>
            ))}
        </Box>
      </Box>
    );
  }
  const m = model(d, v, props.bodyColumns);
  const height = Math.max(1, props.scroll.bodyRows - m.top);
  const sel = v.sel;
  const nodeMarked = (node?: string) =>
    !!sel &&
    node !== undefined &&
    ("node" in sel
      ? sel.node === node
      : m.links.some(
          (l) => l.file === sel.file && l.hunk === sel.hunk && l.node === node
        ));
  const hunkMarked = (file: string, hunk: number) =>
    !!sel &&
    ("node" in sel
      ? m.links.some(
          (l) => l.node === sel.node && l.file === file && l.hunk === hunk
        )
      : sel.file === file && sel.hunk === hunk);
  const at = (fn: (m: Model, v: PaneView) => PaneView) => () =>
    act.view((x) => fn(model(d, x, props.bodyColumns), x));

  const texts = (list: Run[], look?: Look) =>
    list.length
      ? list.map((run) => (
          <Text {...run.look} {...look}>
            {clean(run.text)}
          </Text>
        ))
      : " ";
  const row = (x: Row, press?: () => unknown, marked = false) => (
    <Box flexDirection="row" height={1} overflow="hidden">
      <Text dimColor mono>
        {x.rails}
      </Text>
      {x.gutter && (
        <Text {...x.gutter.look} mono>
          {x.gutter.text}
        </Text>
      )}
      {x.key && press ? (
        <Button key={x.key} plain onPress={press}>
          <Text wrap="truncate-end" inverse={marked} {...x.look}>
            {texts(x.runs, x.look)}
          </Text>
        </Button>
      ) : (
        <Text wrap="truncate-end" {...x.look}>
          {texts(x.runs, x.look)}
        </Text>
      )}
    </Box>
  );

  const head = (f: FileChange) => {
    const lines = f.hunks.flatMap(body);
    const count = (c: string) => lines.filter((l) => l[0] === c).length;
    const status = f.from
      ? ` (renamed from ${f.from})`
      : f.binary
        ? " (binary)"
        : f.status === "modified"
          ? ""
          : ` (${f.status})`;
    return (
      <Box height={1} overflow="hidden">
        <Text wrap="truncate-end">
          <Text weight="bold">{clean(f.path)}</Text>
          {clean(status)}
          <Text dimColor>{` +${count("+")} −${count("-")}`}</Text>
        </Text>
      </Box>
    );
  };
  const hunkHead = (f: FileChange, i: number) => {
    // Not `h`: that name is the JSX factory
    const hunk = f.hunks[i];
    const here = [
      ...new Set(
        m.links
          .filter((l) => l.file === f.path && l.hunk === i)
          .map((l) => m.name(l.node))
      ),
    ];
    const elsewhere = here.length
      ? []
      : [
          ...new Set(
            r.links
              .filter((l) => l.file === f.path && l.hunk === i)
              .map((l) => m.crumbs(l.doc).at(-1)!)
          ),
        ];
    const loose = r.flags.some(
      (x) =>
        x.kind === "unexplained" &&
        x.file === f.path &&
        (i < 0 || x.hunks.includes(i))
    );
    return (
      <Box height={1} overflow="hidden">
        <Button
          key={`h:${f.path}:${i}`}
          plain
          onPress={at((m, x) =>
            pressHunk(d, m, x, f.path, i, props.bodyColumns)
          )}
        >
          <Text wrap="truncate-end" inverse={hunkMarked(f.path, i)}>
            <Text dimColor>
              {hunk
                ? `@@ -${hunk.old},${hunk.oldLines} +${hunk.new},${hunk.newLines} @@`
                : f.binary
                  ? "binary"
                  : "no lines"}
            </Text>
            {here.length > 0 && (
              <Text color="claude">{` → ${here.join(", ")}`}</Text>
            )}
            {elsewhere.length > 0 && (
              <Text dimColor>{` → ${elsewhere.join(", ")}`}</Text>
            )}
            {loose && <Text color="warning"> · no node explains it</Text>}
            {hunk?.context && <Text dimColor>{` ${clean(hunk.context)}`}</Text>}
          </Text>
        </Button>
      </Box>
    );
  };
  // The code's window: headers as rows, each run of a hunk's lines as one diff, cut where the window cuts it
  const window = m.code.slice(v.code, v.code + height);
  const code: RenderElement[] = [];
  for (let i = 0; i < window.length;) {
    const c = window[i]!;
    if (c.line === undefined) {
      code.push(c.head ? head(c.file) : hunkHead(c.file, c.hunk));
      i++;
      continue;
    }
    let j = i;
    while (
      j < window.length &&
      window[j]!.line !== undefined &&
      window[j]!.file === c.file &&
      window[j]!.hunk === c.hunk
    ) {
      j++;
    }
    code.push(
      <Code
        format="diff"
        path={clean(c.file.path)}
        wrap="truncate-end"
        source={chunk(c.file.hunks[c.hunk]!, c.line, window[j - 1]!.line! + 1)}
      />
    );
    i = j;
  }

  const current = idOf(r.target);
  const t = r.target;
  const variants = (d.catalog?.variants ?? []).map((x) => ({
    value: x.id,
    label: x.label,
  }));
  if (!variants.some((x) => x.value === current)) {
    variants.unshift({
      value: current,
      label:
        t.kind === "branch"
          ? t.name
          : t.kind === "commit"
            ? `commit ${t.rev}`
            : `${t.path.slice(t.path.lastIndexOf("/") + 1)} · uncommitted`,
    });
  }
  // A picker's values are places in its list: a path or a branch's name may hold what a value can't
  return (
    <Box flexDirection="column">
      <Box flexDirection="row" gap={1} height={1} overflow="hidden">
        {tabs}
        <Select
          key="variant"
          label="Review"
          options={variants.map((x, i) => ({
            value: `${i}`,
            label: clean(x.label),
          }))}
          value={`${variants.findIndex((x) => x.value === current)}`}
          onSelect={(i) => void act.variant(variants[+i]!.value)}
        />
        <Button key="ask" plain onPress={() => act.ask()}>
          Ask about this
        </Button>
        <Button key="open" plain onPress={() => act.desktop()}>
          Open in treefy
        </Button>
        {d.error ? (
          <Text color="warning" wrap="truncate-end">
            {clean(d.error)}
          </Text>
        ) : (
          m.wide &&
          m.doc && (
            <Text dimColor wrap="truncate-end">
              {m.crumbs(m.doc.path).join(" › ")}
            </Text>
          )
        )}
      </Box>
      {m.top > 1 && (
        <Box height={1} overflow="hidden">
          <Select
            key="flow"
            label="Flow"
            options={r.docs.map((x, i) => ({
              value: `${i}`,
              label: m.crumbs(x.path).join(" › "),
            }))}
            value={`${r.docs.findIndex((x) => x.path === m.doc?.path)}`}
            onSelect={(i) => void act.view((x) => show(x, r.docs[+i]!.path))}
          />
        </Box>
      )}
      <Box flexDirection="row" gap={1}>
        {m.wide && (
          <Box
            key="nav"
            flexDirection="column"
            width={m.w.nav}
            height={height}
            overflow="hidden"
          >
            {m.nav.rows.slice(v.nav, v.nav + height).map((x) => {
              const it = x.key && m.nav.meta.get(x.key.slice(2));
              return row(
                x,
                at((m, y) => pressNav(d, m, y, x.key!.slice(2))),
                !!it && it.doc === m.doc?.path && it.node === "0"
              );
            })}
          </Box>
        )}
        <Box
          key="tree"
          flexDirection="column"
          width={m.w.tree}
          height={height}
          overflow="hidden"
        >
          {m.tree.slice(v.tree, v.tree + height).map((x) =>
            row(
              x,
              at((m, y) => pressNode(m, y, x.node!)),
              nodeMarked(x.node)
            )
          )}
        </Box>
        {/* A column never outgrows its window, however a surface draws a diff */}
        <Box
          key="code"
          flexDirection="column"
          width={m.w.code}
          height={height}
          overflow="hidden"
        >
          {code}
        </Box>
      </Box>
    </Box>
  );
}
