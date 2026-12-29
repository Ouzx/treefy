import { effect, untracked } from "@preact/signals";
import type { Review } from "@treefy/core";

import { docView } from "../../shared/derive";
import { span } from "../../shared/marks";
import { spotsOf } from "../../shared/nav";
import type { Spots } from "../../shared/nav";
import { prsHere, viewOn } from "../../shared/prs";
import { store as kept } from "../../shared/util";
import { here, isFilling, name, project, reviews, route } from "../../store";
import type { Route, View } from "../../store";
import { itemAt } from "../diff/items";

/** A place in a change, as any of its pages says it: a node, a file, one of its changes. Each page finds its own way to one (ADR-171). */
export type Place = Pick<Route, "doc" | "node" | "file" | "hunk">;

/** Where a page was left: its route, its panes' scroll, and how many picks of the change it had seen. */
interface Was {
  route: Route;
  spots: Spots;
  n: number;
}
/** A change's pages as they were left, and the place picked last on one of them, by hand. */
export interface Pages {
  /** Picks made by hand, counted: a page that has seen fewer opens at the last one's place. */
  n: number;
  by?: View;
  place?: Place;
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

/** The place a page's route names in a change, as the others say it; none where the change has no such file. */
export function placeIn(r: Route, review: Review | undefined): Place {
  const f = review?.files.find((x) => x.path === r.file);
  if (r.view === "files") {
    if (!f) {
      return {};
    }
    const at = f.hunks.findIndex((h) => {
      const lines = span(h);
      return (
        lines &&
        r.line !== undefined &&
        lines[0] <= r.line &&
        r.line <= lines[1]
      );
    });
    return { file: f.path, hunk: f.hunks.length ? Math.max(0, at) : -1 };
  }
  // Commits of it picked: a change's number is another in the whole of it
  const hunk = r.commits
    ? f && (f.hunks.length ? 0 : -1)
    : r.file === undefined
      ? undefined
      : r.hunk;
  const { doc, node, file } = r;
  return said({ doc, node, file: r.commits ? f?.path : file, hunk });
}

/** A page left: kept as it is, and, where the last pick was made on it, the place that is now. */
export function left(c: Pages, r: Route, spots: Spots, place: Place): Pages {
  return {
    ...c,
    ...(c.by === r.view && { place }),
    was: { ...c.was, [r.view]: { route: r, spots, n: c.n } },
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
  const { place } = c ?? {};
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
        route: { ...first, file: place.file, ...(line && { line }) },
      };
    }
  }
  return was ? { route: was.route, spots: was.spots } : { route: first };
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

/** The page on screen, kept as it is now. */
function leave(r: Route, at: string) {
  const key = keyOf(at, r.entry);
  const c = pagesOf().get(key) ?? { n: 0, was: {} };
  const place = placeIn(r, reviews.peek().get(r.entry ?? ""));
  put(
    key,
    left(
      c,
      r,
      spotsOf((s) => document.querySelector<HTMLElement>(s)),
      said(here.place?.() ?? place)
    )
  );
  kept.set(KEY, [...pagesOf()]);
}

/** The scroll each route a tab made is to be put back at, for its step (main.tsx). */
const scrolls = new WeakMap<Route, Spots>();
export const scrollFor = (r: Route) => scrolls.get(r);
/** The routes a tab made: arriving by one picks nothing. */
const tabbed = new WeakSet<Route>();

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
  tabbed.add(mine);
  if (spots) {
    scrolls.set(mine, spots);
  }
  return mine;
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
      if (moved && !filling && was.entry && from) {
        leave(was, from);
      }
      if (filling || !r.entry || !now) {
        return;
      }
      const hand = moved
        ? !tabbed.has(r) && PICKS.some((k) => r[k] !== undefined)
        : picked(was, r);
      if (hand) {
        const key = keyOf(now, r.entry);
        const c = pagesOf().get(key) ?? { n: 0, was: {} };
        put(key, { ...c, n: c.n + 1, by: r.view });
      }
    });
  });
}
