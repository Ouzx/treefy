import { effect, untracked } from "@preact/signals";
import { revOf } from "@treefy/core";
import type { FileChange, Review } from "@treefy/core";

import { docView, hk } from "../../shared/derive";
import { sideIn } from "../../shared/files";
import { span } from "../../shared/marks";
import { spotsOf, yourMove } from "../../shared/nav";
import type { Spots } from "../../shared/nav";
import { prsHere, viewOn } from "../../shared/prs";
import { flash, reveal } from "../../shared/scroll";
import { store as kept } from "../../shared/util";
import {
  go,
  here,
  isFilling,
  name,
  project,
  reviews,
  route,
} from "../../store";
import type { Route, View } from "../../store";
import type { Anchor } from "../../types";
import { itemAt } from "../diff/items";

/** A place in a change, as any of its pages says it: a node, a file, one of its changes. Each page finds its own way to one (ADR-171). */
export type Place = Pick<Route, "doc" | "node" | "file" | "hunk">;

/**
 * A place as it's kept: of the change as it was then (`rev`), with the node's name and the line, as its agent's next commit gives nodes and
 * changes other numbers.
 */
export type Kept = Place & { rev?: string; name?: string; line?: number };

/** Where a page was left: its route, where that was in the change, its panes' scroll, and how many picks of the change it had seen. */
interface Was {
  route: Route;
  at?: Kept;
  spots: Spots;
  n: number;
}
/** A change's pages as they were left, and the place picked last on one of them, by hand. */
export interface Pages {
  /** Picks made by hand, counted: a page that has seen fewer opens at the last one's place. */
  n: number;
  by?: View;
  place?: Kept;
  was: Partial<Record<View, Was>>;
}

/** A place with only what it has, so it lies over a route without emptying it. */
const said = (p: Place) =>
  Object.fromEntries(
    Object.entries(p).filter(([, v]) => v !== undefined)
  ) as Place;

/** What names a place on a page: one of these changed, by your hand and not by a page filling in what it shows, is a pick. */
const PICKS = [
  "doc",
  "node",
  "file",
  "hunk",
  "step",
  "pick",
  "line",
  "symbol",
] as const;
export const picked = (from: Route, to: Route) =>
  PICKS.some((k) => from[k] !== to[k]);

/** A change's file by its name now, else by the one it had before. */
const fileIn = (review: Review | undefined, path: string | undefined) =>
  review?.files.find((f) => f.path === path) ??
  review?.files.find((f) => f.from !== undefined && f.from === path);

/** The place a page's route names in a change, as the others say it; none where the change has no such file. */
export function placeIn(r: Route, review: Review | undefined): Place {
  if (r.view === "files") {
    const f = fileIn(review, r.file);
    if (!f) {
      return {};
    }
    return { file: f.path, hunk: hunkAt(f, r.line, r.side === "base") };
  }
  const { doc, node, file } = r;
  return said({
    doc,
    node,
    file,
    hunk: file === undefined ? undefined : r.hunk,
  });
}

/** Each node of a doc by its own name under those of the nodes over it, as names come again in a tree ("a failure" of each way to pay). */
const pathsIn = (review: Review, path?: string) => {
  const doc = review.docs.find((d) => d.path === path);
  if (!doc) {
    return new Map<string, string>();
  }
  const { names } = docView(review, doc).m;
  return new Map(
    [...names.keys()].map((id) => [
      id,
      id
        .split(".")
        .map((_, i, parts) => names.get(parts.slice(0, i + 1).join(".")))
        .join("\n"),
    ])
  );
};
/** A place with what finds it again in the change once that is another. */
export function keptAt(p: Place, review: Review | undefined): Kept {
  if (!review) {
    return p;
  }
  const name =
    p.node === undefined ? undefined : pathsIn(review, p.doc).get(p.node);
  const h = review.files.find((f) => f.path === p.file)?.hunks[p.hunk ?? 0];
  return {
    ...p,
    rev: revOf(review),
    ...(name !== undefined && { name }),
    ...(h && { line: h.new }),
  };
}
/** A place kept, in the change as it is now: the node by its name, the change by its line; what's no longer in it, left out. */
export function nowAt(k: Kept, review: Review | undefined): Place {
  const { rev, name, line, ...p } = k;
  if (!review || rev === undefined || rev === revOf(review)) {
    return p;
  }
  const f = review.files.find((x) => x.path === p.file);
  const id =
    name === undefined
      ? p.node
      : // Of a removed line and the one in its place, the one that's there now
        [...pathsIn(review, p.doc)].findLast(([, n]) => n === name)?.[0];
  return said({
    doc: p.doc,
    node: id,
    ...(f && { file: f.path, hunk: hunkAt(f, line) }),
  });
}

/** A page left: kept as it is, and, where the last pick was made on it, the place that is now. */
export function left(c: Pages, r: Route, spots: Spots, place: Kept): Pages {
  return {
    ...c,
    ...(c.by === r.view && { place }),
    was: { ...c.was, [r.view]: { route: r, at: place, spots, n: c.n } },
  };
}

/**
 * Where a page of a change opens: at the place picked on another of its pages since it was left, where it has a way to it; else as it
 * was left, its scroll with it; else at `first`, as a page never opened does.
 */
export function opens(
  c: Pages | undefined,
  first: Route,
  review?: Review
): { route: Route; spots?: Spots } {
  const { view } = first;
  const was = c?.was[view];
  const place = c?.place && nowAt(c.place, review);
  if (c && place && c.by !== view && c.n > (was?.n ?? 0)) {
    // Diff has the code alone: a node's is at its first change
    const it =
      view === "diff" && review
        ? itemAt(
            place,
            review,
            review.docs
              .filter((d) => d.path === place.doc)
              .map((d) => docView(review, d))
          )
        : undefined;
    if (it) {
      return { route: { ...first, file: it.f.path, hunk: it.i } };
    }
    // The Wizard finds the step that reads it, and with none stays at the one it was left at
    if (view === "wizard") {
      return { route: { ...first, ...was?.route, ...said(place) } };
    }
    if (view === "review") {
      return { route: { ...first, ...said(place) } };
    }
    if (view === "files" && place.file !== undefined) {
      const h = review?.files.find((x) => x.path === place.file)?.hunks[
        place.hunk ?? 0
      ];
      const line = h && span(h)?.[0];
      return {
        route: { ...first, ...inFiles(place, review, line) },
      };
    }
  }
  if (!was) {
    return { route: first };
  }
  // The change is another by now: at the same place of it, by its name or its line, and no scroll of what it was
  const { rev } = was.at ?? {};
  if (
    review &&
    rev !== undefined &&
    rev !== revOf(review) &&
    !was.route.commits
  ) {
    const at = nowAt(was.at!, review);
    if (view === "wizard" || (view === "diff" && at.file !== undefined)) {
      return {
        route: { ...was.route, file: undefined, hunk: undefined, ...at },
      };
    }
    if (view === "review") {
      // It finds its own way by name (modules/review/Panes.tsx)
      return { route: first };
    }
  }
  return { route: was.route, spots: was.spots };
}

/** The pages a change's code is on, each of which the others' menu goes to. */
export const READ = ["review", "wizard", "diff", "files"] as const;
export type Read = (typeof READ)[number];
export const isRead = (view: View): view is Read =>
  (READ as readonly View[]).includes(view);

/** Whether a change has a file, by its name now or before it, or changes it as a tree doc: Files has more than that. */
export const holds = (review: Review, path: string) =>
  !!fileIn(review, path) ||
  review.docs.some((d) => d.path === path && d.status !== "unchanged");

/** Where a page has a place of the change, by what was right-clicked: its route there, or why it has none. */
export function reads(
  view: Read,
  at: Anchor,
  review: Review,
  /** The line it's on, in the file as the change leaves it. */
  line = at.lines?.[0]
): Place | string {
  if (at.pr || at.text || (at.doc === undefined && at.file === undefined)) {
    return "It's no place in the code or the tree";
  }
  const doc = review.docs.find((d) => d.path === (at.doc ?? at.file));
  const v = doc && docView(review, doc);
  if (at.doc === undefined) {
    const f = fileIn(review, at.file);
    if (!f) {
      if (view === "files") {
        return { file: at.file };
      }
      if (!v) {
        return "This change leaves the file alone";
      }
      return view === "diff"
        ? "Diff has the code alone, not the tree docs"
        : { doc: v.doc.path };
    }
    return { file: f.path, hunk: hunkAt(f, line) };
  }
  // By its id, as a renamed node has two names
  const id =
    v?.m.order.find((x) => x === at.node || v.m.names.get(x) === at.node) ??
    at.node;
  const place = said({ doc: at.doc, node: id });
  if (view === "review" || view === "files") {
    return place;
  }
  const under = (x: string) =>
    id === undefined || x === id || x.startsWith(`${id}.`);
  if (view === "diff") {
    const it = v && itemAt(place, review, [v]);
    return it
      ? { file: it.f.path, hunk: it.i }
      : "It names no code this change touches";
  }
  return v &&
    [...v.changed, ...v.chips, ...v.links.keys()].some((x) => under(x))
    ? place
    : "This change leaves the node alone";
}

/** The change of a file a line is in, else the nearest to it, else its first; -1 for a file with none. */
function hunkAt(f: FileChange, line: number | undefined, gone = false) {
  if (!f.hunks.length) {
    return -1;
  }
  if (line === undefined) {
    return 0;
  }
  const far = f.hunks.map((h) => {
    const from = gone ? h.old : h.new;
    const to = from + Math.max(1, gone ? h.oldLines : h.newLines) - 1;
    return line < from ? from - line : Math.max(0, line - to);
  });
  return far.indexOf(Math.min(...far));
}

const KEY = "treefy:pages";
/** How many changes' pages are kept, the ones left last, as Review keeps its places (modules/review/Panes.tsx). */
const MANY = 80;
let all: Map<string, Pages> | undefined;
const pagesOf = () => (all ??= new Map(kept.get<[string, Pages][]>(KEY, [])));
const keyOf = (project: string, entry: string | undefined) =>
  `${project} ${entry ?? ""}`;
function put(key: string, c: Pages) {
  const m = pagesOf();
  m.delete(key);
  m.set(key, c);
  for (const k of [...m.keys()].slice(0, -MANY)) {
    m.delete(k);
  }
}

/** Keeps a change's pages for the next time the app opens, each other change's as another window left them. */
function store(key: string) {
  const all = new Map(kept.get<[string, Pages][]>(KEY, []));
  all.delete(key);
  all.set(key, pagesOf().get(key)!);
  kept.set(KEY, [...all].slice(-MANY));
}

/** The page on screen, kept as it is now. */
function leave(r: Route, at: string) {
  const key = keyOf(at, r.entry);
  const c = pagesOf().get(key) ?? { n: 0, was: {} };
  // Commits of it picked, those are what's on screen
  const review = reviews
    .peek()
    .get(r.commits ? `commit:${r.commits}` : (r.entry ?? ""));
  put(
    key,
    left(
      c,
      r,
      spotsOf((s) => document.querySelector<HTMLElement>(s)),
      keptAt(said(here.place?.() ?? placeIn(r, review)), review)
    )
  );
  store(key);
}

/** The scroll each route a tab made is to be put back at, for its step (main.tsx). */
const scrolls = new WeakMap<Route, Spots>();
export const scrollFor = (r: Route) => scrolls.get(r);
/** The routes no hand picked: a tab's, the right-click menu's, and a step of history's or a reload's. */
const made = new WeakMap<Route, "tab" | "menu" | "step">();
/** A page come back to by its tab: its place is where it was, not one asked for, so it brings back nothing "since your last check" hides. */
export const byTab = (r: Route) => made.get(r) === "tab";
/** A route a step back or forward, or a reload, goes to: it picks nothing. */
export const came = (r: Route) => void made.set(r, "step");

/**
 * Where a tab, its key, the box or the change switcher goes for a view: the page on screen, or another change's, as it was left, or at
 * what was picked since on another page of the change.
 */
export function viewTo(view: View, entry = route.value.entry): Route {
  const r = route.value;
  if (view === r.view && entry === r.entry) {
    return r;
  }
  untracked(() => leave(r, name.value));
  const first = viewOn(view, project.value?.entries ?? [], prsHere(), entry);
  const { route: to, spots } = opens(
    pagesOf().get(keyOf(name.value, first.entry)),
    first,
    reviews.peek().get(first.entry ?? "")
  );
  // Its own object, as the scroll goes by it
  const mine = { ...to };
  made.set(mine, "tab");
  if (spots) {
    scrolls.set(mine, spots);
  }
  return mine;
}

/** A place as Files opens it: its file on the side its line is on, `was` that line's number before the change where it took it away. */
export function inFiles(
  place: Place,
  review: Review | undefined,
  line?: number,
  was?: number
): Pick<Route, "file" | "line" | "side"> {
  const path = place.file ?? place.doc;
  const f = review?.files.find((x) => x.path === path);
  const file = was === undefined ? path : (f?.from ?? path);
  const side =
    file === undefined
      ? undefined
      : sideIn(review?.files, file, was === undefined ? "head" : "base");
  const at = was ?? line;
  return { file, ...(at && { line: at }), ...(side && { side }) };
}

/**
 * Opens a place on another page of the change, as the right-click's menu asks (modules/session/Mention.tsx), at its line where the page
 * draws it, lit, and in Files on its side (`was`, inFiles); Back is the page left, exactly as it was, and so is its tab.
 */
export function openOn(
  view: Read,
  place: Place,
  line?: number,
  gone = false,
  was?: number
) {
  const r = route.value;
  leave(r, name.value);
  const key = keyOf(name.value, r.entry);
  const c = pagesOf().get(key)!;
  const review = reviews.peek().get(r.entry ?? "");
  // A file the change leaves alone is nowhere on its other pages, so it's no pick for them
  if (place.doc !== undefined || place.hunk !== undefined) {
    const n = c.n + 1;
    put(key, {
      n,
      by: r.view,
      place: keptAt(place, review),
      was: { ...c.was, [r.view]: { ...c.was[r.view]!, n } },
    });
    store(key);
  }
  const to: Route = {
    view,
    entry: r.entry,
    ...(view === "files" ? inFiles(place, review, line, was) : place),
  };
  made.set(to, "menu");
  go(to);
  if (view !== "files" && line !== undefined && place.file !== undefined) {
    void lineOf(place, line, gone);
  }
}
/** Brings a line of a change's card into view once it's drawn, lit a moment; nothing where the page draws it not, or you moved on. */
async function lineOf(place: Place, line: number, gone: boolean) {
  const { view } = route.value;
  const stop = yourMove();
  for (let i = 0; i < 90; i++) {
    await new Promise((done) => requestAnimationFrame(done));
    if (stop() || route.value.view !== view) {
      return;
    }
    const card = [...document.querySelectorAll<HTMLElement>("main [data-hunk]")]
      .find((x) => x.dataset.hunk === hk(place.file!, place.hunk ?? 0))
      ?.closest(".chg");
    const row = [
      ...(card?.querySelectorAll<HTMLElement>(
        `[data-pos="${line}"], [data-line="${line}"]`
      ) ?? []),
    ].find((x) => x.classList.contains("del") === gone);
    // A card reading its file still moves its lines
    if (row && !card!.hasAttribute("data-reading") && i > 8) {
      reveal(row, false, true, 60);
      flash(row);
      return;
    }
  }
}

/** Follows where you are, for the pages to come back to: each page as you leave it, and what you pick by hand on one. */
export function watchPages() {
  let last = route.peek();
  let at = name.peek();
  effect(() => {
    const r = route.value;
    const now = name.value;
    const was = last;
    const from = at;
    last = r;
    at = now;
    const filling = isFilling();
    untracked(() => {
      const moved =
        was.view !== r.view || was.entry !== r.entry || from !== now;
      // A tab, and the menu, kept the page they left already
      const how = made.get(r);
      if (
        moved &&
        !filling &&
        was.entry &&
        from &&
        how !== "tab" &&
        how !== "menu"
      ) {
        leave(was, from);
      }
      if (filling || !r.entry || !now) {
        return;
      }
      const hand = moved
        ? how === undefined && PICKS.some((k) => r[k] !== undefined)
        : picked(was, r);
      if (hand) {
        const key = keyOf(now, r.entry);
        const c = pagesOf().get(key) ?? { n: 0, was: {} };
        put(key, { ...c, n: c.n + 1, by: r.view });
      }
    });
  });
}
