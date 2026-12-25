import { idWords } from "@treefy/core";

import type { Route } from "../store";
import type { Anchor, NoteFrom, Review } from "../types";
import { model } from "./tree";

// Where in the app a note, or one of its places, was written (packages/core/src/notes.ts#NoteFrom), and the way back there: the
// route it was written on, exactly, so pressing a note goes back to the part you wrote it in, not to where it points

/** What the route alone doesn't say: the trees its node is in, and the app's tour on screen, by its name and step from 0. */
export interface Here {
  review?: Pick<Review, "docs" | "files">;
  flows?: readonly { path: string; tree: string }[];
  tour?: { name: string; step: number };
}

/** What of a route a note keeps: the change, and what's picked in it; never Files' search, nor a key the server doesn't know. */
const KEPT = [
  "entry",
  "mode",
  "doc",
  "node",
  "file",
  "hunk",
  "side",
  "line",
  "to",
  "symbol",
  "commits",
  "step",
  "pr",
] as const;
const VIEWS: Record<Exclude<NoteFrom["view"], "tour">, string> = {
  overview: "Overview",
  review: "Review",
  wizard: "Wizard",
  files: "Files",
  docs: "Docs",
  prs: "PRs",
  diff: "Diff",
};
const base = (path: string) => path.slice(path.lastIndexOf("/") + 1);
const fileWords = (file: string, lines?: [number, number], symbol?: string) =>
  `${base(file)}${lines ? ` ${lines[0]}${lines[1] > lines[0] ? `–${lines[1]}` : ""}` : symbol ? ` #${symbol}` : ""}`;
const docWords = (doc: string) => base(doc).replace(/\.md$/, "");
/** A node's name as far as its colon, at most 40 characters. */
const nodeWords = (node: string) => {
  const name = node.split(": ")[0]!;
  return name.length > 40 ? `${name.slice(0, 39).trimEnd()}…` : name;
};
/** A place in a few words: a change's text and a node of a tree in it, its file and lines, its node, its PR, its doc. */
const placeWords = (a: Anchor) =>
  a.text
    ? `${a.text === "message" ? "review message" : `${a.pr ? `${idWords(a.pr)} ` : ""}description`}${a.node ? ` › ${nodeWords(a.node)}` : ""}`
    : a.file
      ? fileWords(a.file, a.lines, a.symbol)
      : a.node
        ? nodeWords(a.node)
        : a.pr
          ? idWords(a.pr)
          : a.doc && docWords(a.doc);

/** A doc's tree as a view shows it: Docs the catalog's, the others the review's, with its changes. */
function treeOf(doc: string, docsFirst: boolean, here: Here) {
  const inReview = here.review?.docs.find((d) => d.path === doc)?.tree;
  const inFlows = here.flows?.find((f) => f.path === doc)?.tree;
  return docsFirst ? (inFlows ?? inReview) : (inReview ?? inFlows);
}

/**
 * Where the app stands, as a note or a place added now keeps it: the tour's step while one runs, else the route, without Files' search,
 * and the part in words: the view, what it picks, and the place given, else the change or file picked. A drawn tree's page has none.
 */
export function fromRoute(
  r: Route,
  here: Here = {},
  at?: Anchor
): NoteFrom | undefined {
  if (here.tour) {
    const { name, step } = here.tour;
    return {
      view: "tour",
      tour: name,
      step,
      label: `Tour › ${name} › step ${step + 1}`,
    };
  }
  if (r.view === "draw" || r.view === "time") {
    return undefined;
  }
  const kept = Object.fromEntries(
    KEPT.flatMap((k) => (r[k] === undefined ? [] : [[k, r[k]]]))
  ) as Pick<Route, (typeof KEPT)[number]>;
  const tree = r.doc && treeOf(r.doc, r.view === "docs", here);
  const named =
    tree && r.node !== undefined ? model(tree).names.get(r.node) : undefined;
  const node = named && nodeWords(named);
  const picks = {
    overview: [],
    // The code no flow holds is a doc of its own there, whose nodes go by their names (modules/review/one.ts#LOOSE)
    review: [
      r.mode === "pr" && "PR",
      node ??
        (r.doc === "∅"
          ? (r.node ?? "Everything else")
          : r.doc && docWords(r.doc)),
    ],
    wizard: [`step ${(r.step ?? 0) + 1}`],
    files: [],
    docs: [r.doc && docWords(r.doc), node],
    prs: [],
    diff: [],
  }[r.view];
  const shown =
    r.view === "review" || r.view === "diff"
      ? r.file && base(r.file)
      : r.view === "files"
        ? r.file &&
          fileWords(
            r.file,
            r.line ? [r.line, r.to ?? r.line] : undefined,
            r.symbol
          )
        : r.view === "prs"
          ? r.pr && idWords(r.pr)
          : undefined;
  const words = [VIEWS[r.view], ...picks].filter((w): w is string => !!w);
  const place = at ? placeWords(at) : undefined;
  const last = place ?? shown;
  if (last && last !== words.at(-1)) {
    words.push(last);
  }
  return { ...kept, view: r.view, label: words.join(" › ").slice(0, 200) };
}

/** Where a note's place goes back to: the route it was written on, as it was; or one of the app's tours, by its name, at its step. */
export function routeOf(f: NoteFrom): Route | { tour: string; step: number } {
  if (f.view === "tour") {
    return { tour: f.tour ?? "", step: f.step ?? 0 };
  }
  const { label: _, tour: __, mode, ...r } = f;
  // A note written on Review's map or flags, before it was one tree, goes to the change
  return {
    ...r,
    ...((mode === "pr" || mode === "split") && { mode }),
    view: f.view,
  };
}

/**
 * Where a note from before it kept its place goes: where it points, on the change it was written on. Lines or a symbol in Files, on
 * that change's head side, never a working tree that may not have the file; a node in its review; a file's changes there, else the
 * file; a PR in the PRs; its description or its review message in Review's header.
 */
export function placeRoute(
  a: Anchor,
  entry: string | undefined,
  here: Here = {}
): Route {
  if (a.text) {
    return { view: "review", mode: "pr", entry };
  }
  if (a.pr) {
    return { view: "prs", pr: a.pr };
  }
  const side = entry ? ("head" as const) : undefined;
  if (a.file && (a.lines || a.symbol)) {
    return {
      view: "files",
      entry,
      side,
      file: a.file,
      line: a.lines?.[0],
      to: a.lines?.[1],
      symbol: a.lines ? undefined : a.symbol,
    };
  }
  if (a.doc && a.node) {
    const tree = treeOf(a.doc, false, here);
    const id = tree
      ? [...model(tree).names].find(([, n]) => n === a.node)?.[0]
      : undefined;
    return { view: "review", mode: "split", entry, doc: a.doc, node: id };
  }
  if (a.file) {
    const f = here.review?.files.find((x) => x.path === a.file);
    return f
      ? {
          view: "review",
          mode: "split",
          entry,
          file: a.file,
          hunk: f.hunks.length ? 0 : -1,
        }
      : { view: "files", entry, side, file: a.file };
  }
  return { view: "review", mode: "split", entry, doc: a.doc };
}
