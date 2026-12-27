import { blocks, closes, opener } from "./fences";
import type { Fence } from "./fences";
import { spans, textOf } from "./spans";
import type { Span } from "./spans";

/** A fence's language: the first word of its info string. */
const tag = (fence?: Fence) => fence?.info.split(/\s/)[0];

export interface Tree {
  legend: Record<string, string>;
  roots: Node[];
}
export interface Node {
  spans: Span[];
  notes: Note[];
  children: Node[];
  gap?: Gap;
  diff?: Diff;
}
export interface Note {
  spans: Span[];
  diff?: Diff;
}
/** A blank or rails-only line before a node. */
export interface Gap {
  diff?: Diff;
}
/** In a diff tree: an added or a removed line. Unchanged lines have none. */
export type Diff = "+" | "-";

/** A source line as written: what it is, its diff mark, what comes before its text, and the text as spans. */
export interface Line {
  kind: "root" | "node" | "note" | "gap" | "legend" | "fence";
  diff?: Diff;
  /** Rails, branch and spaces before the text (tabs read as 4 spaces). */
  rails: string;
  spans: Span[];
}

/** A version of the tree: '+' after the change (skips removed lines), '-' before it (skips added ones). */
type View = Diff;
type Open = { col: number; text: number; node: Node };

const BRANCH = /^([ │]*)(├──|└──) ?/;
const LEGEND = /^Legend:\s*(?=[①-⑳])/;

/**
 * Whether a block holds a tree: a branch after only │ and spaces, past any diff mark. A block
 * with a fence inside it (a Markdown example) is code, and so is a diff fence with a line that
 * has no mark (git diff output, with its headers and @@ lines). Pass the fence lines along.
 */
export function isTree(text: string) {
  let body = text.replaceAll(/\r\n?/g, "\n").split("\n");
  const fence = opener(body[0] ?? "");
  if (fence) {
    body = body.slice(1);
    const end = body.findIndex((line) => closes(line, fence));
    if (end !== -1) {
      body = body.slice(0, end);
    }
  }
  if (body.some((line) => opener(line))) {
    return false;
  }
  if (tag(fence) === "diff" && body.some((line) => /^[^-+ ]/.test(line))) {
    return false;
  }
  return body.some((line) => /^[-+ ]?[ │]*[├└]──/.test(line));
}

/** The trees in a text, as pasted: each fenced block that holds one, fence lines and all, else the whole text when it is one. */
export function treesIn(text: string) {
  const fenced = blocks(text).flatMap((b) =>
    b.code !== undefined && isTree(b.code) ? [b.code] : []
  );
  return fenced.length || !isTree(text) ? fenced : [text];
}

/** A tree's name: the words after `tree` on its fence line, a diff tree's after `diff` (FORMAT.md). */
export const titleOf = (src: string) =>
  /^(?:tree|diff)\s+(.+)$/.exec(
    opener(src.split(/\r?\n/)[0] ?? "")?.info ?? ""
  )?.[1];

/** Every source line of a block, classified. */
export function lines(src: string): Line[] {
  const out: Line[] = [];
  let fence: Fence | undefined;
  for (const raw of src.split(/\r\n?|\n/)) {
    const open = fence ? undefined : opener(raw);
    if (open || (fence && closes(raw, fence))) {
      fence = open;
      out.push({
        kind: "fence",
        rails: "",
        spans: [{ kind: "text", text: raw }],
      });
      continue;
    }
    const mark = tag(fence) === "diff" && /^[-+ ]/.test(raw) ? raw[0]! : "";
    const diff = mark === "+" || mark === "-" ? { diff: mark as Diff } : {};
    const line = raw
      .slice(mark.length)
      .replaceAll("	", "    ")
      .replaceAll("\u00A0", " ")
      .trimEnd();
    const lead = /^[ │]*/.exec(line)![0];
    const rest = line.slice(lead.length);
    const branch = BRANCH.exec(line);
    const text = branch ? line.slice(branch[0].length).trim() : rest;
    if (!rest) {
      out.push({ kind: "gap", ...diff, rails: line, spans: [] });
    } else if (branch) {
      out.push({
        kind: "node",
        ...diff,
        rails: line.slice(0, line.length - text.length),
        spans: spans(text, true),
      });
    } else if (lead) {
      out.push({ kind: "note", ...diff, rails: lead, spans: spans(text) });
    } else if (LEGEND.test(text)) {
      out.push({ kind: "legend", ...diff, rails: "", spans: spans(text) });
    } else {
      out.push({ kind: "root", ...diff, rails: "", spans: spans(text, true) });
    }
  }
  return out;
}

const node = (list: Span[], diff?: Diff): Node => ({
  spans: list,
  notes: [],
  children: [],
  ...(diff && { diff }),
});

/** The spans of a line, with outcome, cross-link and label groups opened up; asides stay whole. */
const outside = (list: Span[]): Span[] =>
  list.flatMap((s) =>
    "spans" in s && s.kind !== "aside" ? outside(s.spans) : [s]
  );

/** A block's tree; `made` is given each node that has a line, in the lines' order, as a diff tree's own order is another. */
export function parse(src: string, made: Node[] = []): Tree {
  const tree: Tree = { legend: {}, roots: [] };
  const open: Record<View, Open[]> = { "+": [], "-": [] }; // per version: its root at column -1, then each open node
  const gaps: Partial<Record<View, Gap>> = {};
  const legend: Tree["legend"] = {}; // what every legend line but a removed one names
  const start = (n: Node, views: View[]) => {
    tree.roots.push(n);
    for (const v of views) {
      open[v] = [{ col: -1, text: 0, node: n }];
    }
  };

  for (const { kind, diff, rails, spans: list } of lines(src)) {
    const views: View[] = diff ? [diff] : ["+", "-"];
    const view = views[0]!; // the version a line finds its parent in
    if (kind === "fence") {
      continue;
    }
    if (kind === "gap") {
      if (rails || tree.roots.length) {
        gaps[view] = diff ? { diff } : {};
      }
      continue;
    }
    if (kind === "legend") {
      // Each marker outside an aside starts an entry; a marker named twice keeps both names.
      const entries: [string, string][] = [];
      for (const s of outside(list)) {
        if (s.kind === "marker") {
          entries.push([s.text, ""]);
        } else if (entries.length) {
          entries.at(-1)![1] += textOf([s]);
        }
      }
      // A removed line's names give way to the ones the other lines give
      const named = diff === "-" ? {} : legend;
      for (const [m, raw] of entries) {
        named[m] = [named[m], raw.replace(/[\s·;,|]+$/, "").trim()]
          .filter(Boolean)
          .join(" · ");
      }
      Object.assign(tree.legend, named, legend);
      continue;
    }
    if (kind === "root") {
      const root = node(list, diff);
      made.push(root);
      start(root, views);
      for (const v of views) {
        delete gaps[v];
      }
      continue;
    }
    if (views.some((v) => !open[v].length)) {
      // A bare root for every version that has no root yet; it is marked if only one version has it.
      const bare = (["+", "-"] as View[]).filter((v) => !open[v].length);
      start(node([], bare.length === 1 ? bare[0] : undefined), bare);
    }
    const gap = views.map((v) => gaps[v]).find(Boolean);
    for (const v of views) {
      delete gaps[v];
    }
    if (kind === "node") {
      const col = rails.search(/[├└]/);
      for (const v of views) {
        while (open[v].at(-1)!.col >= col) {
          open[v].pop();
        }
      }
      const n = node(list, diff);
      if (gap) {
        n.gap = gap;
      }
      made.push(n);
      open[view].at(-1)!.node.children.push(n);
      for (const v of views) {
        open[v].push({ col, text: rails.length, node: n });
      }
    } else {
      open[view]
        .findLast((o) => o.text <= rails.length)!
        .node.notes.push({ spans: list, ...(diff && { diff }) });
    }
  }
  return tree;
}
