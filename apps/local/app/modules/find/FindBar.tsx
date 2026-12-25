import { signal } from "@preact/signals";
import { changeMark, escapeRegExp } from "@treefy/core";
import type { Anchor, Review } from "@treefy/core";
import type { ComponentChildren } from "preact";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";

import { follow } from "../../shared/camera";
import { body, hk } from "../../shared/derive";
import { placeRoute } from "../../shared/from";
import {
  Book,
  ChevronRight,
  FoldAll,
  PathIcon,
  Search,
  Wand,
  X,
} from "../../shared/icons";
import { light, rangesOf } from "../../shared/lit";
import { useLayer } from "../../shared/Modal";
import { hidden } from "../../shared/NoiseMenu";
import { flash, reveal, scrollerOf, unreveal } from "../../shared/scroll";
import { tip } from "../../shared/Tip";
import { useSearched } from "../../shared/used";
import { splitPath } from "../../shared/util";
import { vlists } from "../../shared/VList";
import {
  fill,
  go,
  patch,
  reviews,
  route,
  shown,
  loadMessage,
} from "../../store";
import { searchCode } from "../files/Search";
import { marked } from "../peek/Peek";
import { LOOSE } from "../review/one";
import { wholeFor } from "../review/since";
import {
  cursorTo,
  find,
  pattern,
  placeIn,
  reviewLines,
  rowOf,
  stepLines,
} from "./find";
import type { Line, StepLike } from "./find";

/** The page's own find, open on Review or the Wizard; what was typed in it last, kept for the next time it opens. */
export const findOpen = signal(false);
const query = signal("");
/** The Wizard's steps as it walks them, for its find: modules/wizard/Wizard.tsx#Walk sets them while it shows. */
export const walked = signal<
  | {
      review: Review;
      steps: readonly StepLike[];
      /** Opens the closing step's group a change is folded in. */
      open: (key: string) => void;
    }
  | undefined
>(undefined);

/**
 * Where the page's find works: Review, the Wizard and Diff, whose code is drawn only near the view, so the browser's find can't reach
 * it. Every match on screen is lit, the one gone to stronger (shared/lit.ts#light).
 */
export const findable = () =>
  route.value.view === "review" ||
  route.value.view === "wizard" ||
  route.value.view === "diff";

/**
 * Ctrl or ⌘ and F, in a field too: on Review and the Wizard, the page's own find opens, its field picked; pressed in it, it closes,
 * and pressed elsewhere while it's open, its field is picked again. On any other page, Files' code search, as before.
 */
export function findKey() {
  if (!findable()) {
    return searchCode();
  }
  const field = document.querySelector<HTMLInputElement>(".fd-q");
  if (findOpen.value && field && document.activeElement !== field) {
    field.focus();
    return field.select();
  }
  findOpen.value = !findOpen.value;
}

/** The find bar, while open on a page it works on; another page closes it. */
export function FindBar() {
  const on = findOpen.value && findable();
  useEffect(() => {
    if (!on) {
      findOpen.value = false;
    }
  }, [on]);
  return on ? (
    <Bar
      key={route.value.view}
      wizard={route.value.view === "wizard"}
      diff={route.value.view === "diff"}
    />
  ) : null;
}

/** A row of the list: what a match is in, and the match lit. */
const at = (l: Line) =>
  l.at.kind === "code"
    ? `${l.at.file}:${l.at.n}`
    : l.at.kind === "node"
      ? `${l.at.title}${l.at.name ? ` › ${l.at.name}` : ""}`
      : l.at.title;

/**
 * Finds in what the page shows, from what it holds already: on Review, every flow's nodes and sections and every change's lines, on
 * both sides; in the Wizard, each step's words, its node and its changes. The matches as "n of N", walked with Enter and Shift and
 * Enter or the bar's arrows, and listed by where they are; ↓ and ↑ in the field move a cursor through the rows listed, going nowhere,
 * and Enter then goes to its row. A pick goes there, its line brought into view and lit, the words marked.
 */
function Bar({ wizard, diff }: { wizard: boolean; diff: boolean }) {
  const q = query.value;
  // Every match in the code on screen, lit while the bar is open
  useEffect(() => {
    light("fd-all", q ? pattern(q) : undefined);
    return () => light("fd-all", undefined);
  }, [q]);
  const w = walked.value;
  const review = wizard ? w?.review : reviews.value.get(shown.value ?? "");
  const lines = useMemo(
    () =>
      wizard
        ? w
          ? stepLines(w.review, w.steps)
          : []
        : review
          ? // Diff shows no flows: its code alone
            reviewLines(review).filter((l) => !diff || l.at.kind === "code")
          : [],
    [wizard ? w : review]
  );
  // Found a moment after the typing stops, so a long change never holds a key back; at once when Enter comes first
  const got = useRef({ ...find([], ""), q: "", of: lines });
  const [cur, setCur] = useState(-1);
  // The row the arrows moved to in the list, not gone to yet; -1 before they move
  const [pick, setPick] = useState(-1);
  const [, redraw] = useState(0);
  const fresh = () => {
    if (got.current.q !== q || got.current.of !== lines) {
      got.current = { ...find(lines, q), q, of: lines };
      setCur(-1);
      setPick(-1);
      unmark();
    }
    return got.current;
  };
  useEffect(() => {
    const t = setTimeout(
      () => {
        const was = got.current;
        if (fresh() !== was) {
          redraw((x) => x + 1);
        }
      },
      q ? 90 : 0
    );
    return () => clearTimeout(t);
  }, [lines, q]);
  const [list, setList] = useState(true);
  const [shut, setShut] = useState<ReadonlySet<string>>(new Set());
  const field = useRef<HTMLInputElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useLayer(true, () => (findOpen.value = false));
  // Its field picked as it draws, before the next key: what's typed right after the key goes in it, never to the page's keys
  useLayoutEffect(() => {
    field.current?.focus();
    field.current?.select();
    return unmark;
  }, []);
  // The match walked to, or the cursor, stays in sight in the list
  useLayoutEffect(
    () =>
      follow(
        box.current?.querySelector(pick < 0 ? ".sx-h.on" : ".sx-h.fd-cur")
      ),
    [cur, pick]
  );
  const re = pattern(q);
  const { found, more } = got.current;
  const n = found.length;
  const picked = useSearched("find", { chars: q.length, found: n });
  const open = (k: number, list = found) => {
    picked(k);
    setCur(k);
    setPick(-1);
    if (review && re) {
      void goTo(list[k]!, re, review, wizard);
    }
  };
  const walk = (by: 1 | -1) => {
    const was = got.current;
    const now = fresh();
    const m = now.found.length;
    // Results found just now are walked from their first
    const at = now === was ? cur : -1;
    if (m) {
      open(at < 0 ? (by > 0 ? 0 : m - 1) : (at + by + m) % m, now.found);
    }
  };
  // The list by where each match is: the flows, then the code by file; in the Wizard, by step
  const groups = useMemo(() => {
    const out = new Map<
      string,
      { head: ComponentChildren; rows: [Line, number][] }
    >();
    found.forEach((l, k) => {
      const key = wizard
        ? `s${l.step}`
        : l.at.kind === "code"
          ? `c${l.at.file}`
          : `f${l.at.kind === "node" ? l.at.doc : ""}`;
      let g = out.get(key);
      if (!g) {
        const p = l.at.kind === "code" ? splitPath(l.at.file) : undefined;
        g = {
          head: wizard ? (
            <>
              <Wand size={13} />
              <span class="sx-n">
                {l.step! + 1}. {w?.steps[l.step!]?.title}
              </span>
            </>
          ) : p ? (
            <>
              <PathIcon path={(l.at as { file: string }).file} size={14} />
              <span class="sx-n">{p.name}</span>
              <span class="sx-d">{p.dir}</span>
            </>
          ) : (
            <>
              <Book size={13} />
              <span class="sx-n">{l.at.kind === "node" ? l.at.title : ""}</span>
              <span class="sx-d">{l.at.kind === "node" ? l.at.doc : ""}</span>
            </>
          ),
          rows: [],
        };
        out.set(key, g);
      }
      g.rows.push([l, k]);
    });
    return [...out];
  }, [found]);
  const flip = (key: string) =>
    setShut((x) => {
      const s = new Set(x);
      if (!s.delete(key)) {
        s.add(key);
      }
      return s;
    });
  const count = `${n}${more ? "+" : ""}`;
  return (
    <div
      class="fd"
      role="search"
      aria-label={wizard ? "Find in the steps" : "Find in this review"}
    >
      <div class="fd-bar">
        <Search size={15} />
        <input
          ref={field}
          class="fd-q"
          value={q}
          placeholder={
            wizard
              ? "Find in the steps"
              : "Find in this review's flows and code"
          }
          aria-label={
            wizard
              ? "Find in the steps"
              : "Find in this review's flows and code"
          }
          spellcheck={false}
          onInput={(e) => (query.value = e.currentTarget.value)}
          aria-activedescendant={pick < 0 ? undefined : `fd-r${pick}`}
          onKeyDown={(e) => {
            if (e.isComposing) {
              return;
            }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              // Through the rows listed, a folded group's left out, from the cursor, else from the match gone to
              const listed = list
                ? groups.flatMap(([key, g]) =>
                    shut.has(key) ? [] : g.rows.map(([, k]) => k)
                  )
                : [];
              const to = cursorTo(
                listed,
                pick < 0 ? cur : pick,
                e.key === "ArrowDown" ? 1 : -1
              );
              if (to !== undefined) {
                e.preventDefault();
                setPick(to);
              }
            } else if (e.key === "Enter") {
              e.preventDefault();
              if (pick < 0) {
                walk(e.shiftKey ? -1 : 1);
              } else {
                open(pick);
              }
            }
          }}
        />
        <span class="fd-n" aria-live="polite">
          {q
            ? n
              ? cur < 0
                ? `${count} ${n === 1 && !more ? "line" : "lines"}`
                : `${cur + 1} of ${count}`
              : "No match"
            : ""}
        </span>
        <button
          type="button"
          class="iconbtn sm"
          disabled={!n}
          onClick={() => walk(-1)}
          aria-label="Previous match"
          {...tip("Previous match: Shift and Enter")}
        >
          <ChevronRight size={14} class="fd-up" />
        </button>
        <button
          type="button"
          class="iconbtn sm"
          disabled={!n}
          onClick={() => walk(1)}
          aria-label="Next match"
          {...tip(
            "Next match: Enter. ↓ and ↑ move through the list, Enter goes"
          )}
        >
          <ChevronRight size={14} class="fd-dn" />
        </button>
        <button
          type="button"
          class={`iconbtn sm ${list ? "" : "fd-shut"}`}
          aria-pressed={list}
          onClick={() => setList(!list)}
          aria-label={
            list ? "Fold the list of matches" : "Show the list of matches"
          }
          {...tip(
            list ? "Fold the list of matches" : "Show the list of matches"
          )}
        >
          <FoldAll size={14} />
        </button>
        <button
          type="button"
          class="iconbtn sm"
          onClick={() => (findOpen.value = false)}
          aria-label="Close the find"
          {...tip("Close", "close")}
        >
          <X size={14} />
        </button>
      </div>
      {list && q && (
        <div class="fd-list" ref={box}>
          {n ? (
            groups.map(([key, g]) => (
              <div class="sx-g" key={key}>
                <button
                  type="button"
                  class="sx-gh"
                  aria-expanded={!shut.has(key)}
                  onClick={() => flip(key)}
                >
                  <ChevronRight
                    size={13}
                    class={`xchev ${shut.has(key) ? "" : "open"}`}
                  />
                  {g.head}
                  <span class="sx-c">{g.rows.length}</span>
                </button>
                {!shut.has(key) &&
                  g.rows.map(([l, k]) => (
                    <button
                      type="button"
                      key={k}
                      id={`fd-r${k}`}
                      class={`sx-h ${l.at.kind === "code" ? "" : "fd-words"} ${k === cur ? "on" : ""} ${k === pick ? "fd-cur" : ""}`}
                      title={at(l)}
                      onClick={() => open(k)}
                    >
                      <span class="ln">
                        {l.at.kind === "code"
                          ? `${l.at.sign === "-" ? "−" : l.at.sign === "+" ? "+" : ""}${l.at.n}`
                          : ""}
                      </span>
                      <span class="sx-t">
                        {l.at.kind === "node" && l.at.name && (
                          <span class="fd-in">{l.at.name}</span>
                        )}
                        {wizard && l.at.kind === "code" && (
                          <span class="fd-in">{splitPath(l.at.file).name}</span>
                        )}
                        <span
                          dangerouslySetInnerHTML={{
                            __html: marked(l.text, re!),
                          }}
                        />
                      </span>
                    </button>
                  ))}
              </div>
            ))
          ) : (
            <p class="sx-none faint">
              Nothing {wizard ? "in the Wizard's steps" : "in this review"}{" "}
              holds “{q}”.
            </p>
          )}
          {more && (
            <p class="sx-none faint">
              The first {n} lines: type more to narrow it.
            </p>
          )}
        </div>
      )}
    </div>
  );
}

/** What the find lit last: the row, and the words marked in it (CSS.highlights, as rows are plain text); the walk under way. */
let lit: Element | undefined;
let walking = 0;
/** Unlights it, and ends a walk still waiting for its place to draw, so only the newest lights anything. */
const unmark = () => {
  walking++;
  lit?.classList.remove("fd-on");
  lit = undefined;
  CSS.highlights?.delete("fd-hit");
};

/** Marks every match in some elements' text, the one gone to, over the others lit (shared/lit.ts#rangesOf). */
function mark(els: Element[], re: RegExp) {
  if (!CSS.highlights) {
    return;
  }
  const h = new Highlight(...rangesOf(els, re));
  h.priority = 1;
  CSS.highlights.set("fd-hit", h);
}

/** Waits for something to draw: asked each frame, a second and a half at most, or longer for what GitHub is asked for. */
const until = <T,>(get: () => T | null | undefined, most = 1500) =>
  new Promise<T | undefined>((done) => {
    const end = performance.now() + most;
    const ask = () => {
      const x = get();
      if (x || performance.now() > end) {
        return done(x ?? undefined);
      }
      requestAnimationFrame(ask);
    };
    ask();
  });

/** Picks a change as a match in it does: under the node the route has, when that node explains it, else under the first that does. */
function pickChange(review: Review, file: string, hunk: number) {
  const r = route.value;
  const links = review.links.filter((x) => x.file === file && x.hunk === hunk);
  const here = links.some((x) => x.doc === r.doc && x.node === r.node);
  patch({
    mode: "split",
    ...(!here && { doc: links[0]?.doc ?? LOOSE, node: links[0]?.node }),
    file,
    hunk,
  });
}

/** What a move draws, drawn: the place before it may still be on screen a frame. */
const drawn = () =>
  new Promise((done) =>
    requestAnimationFrame(() => requestAnimationFrame(done))
  );

/** A change's card in a view: by its change, else, folded, by its file, as a file's changes share one card. */
const cardIn = (view: string, file: string, key: string) => {
  const cards = [...document.querySelectorAll<HTMLElement>(`${view} .chg`)];
  return (
    cards.find(
      (c) =>
        c.dataset.hunk === key ||
        [...c.querySelectorAll<HTMLElement>(".hpart")].some(
          (p) => p.dataset.hunk === key
        )
    ) ?? cards.find((c) => c.dataset.hunk?.startsWith(`${file}\u0000`))
  );
};

/**
 * Brings lines `i` to `j` of a change into view where a view draws it, once drawn: its card unfolded when reviewed, the first line's row
 * brought where asked by the list that draws it (shared/VList.tsx), however far off it is; then the rows drawn of those lines, and whether
 * they're old beside new. With no lines, the card alone. Undefined when a newer walk began.
 */
async function linesIn(
  view: string,
  review: Review,
  file: string,
  hunk: number,
  at: "center" | "third",
  i?: number,
  j = i
) {
  const me = walking;
  const key = hk(file, hunk);
  walked.value?.open(key);
  const card = await until(() => cardIn(view, file, key));
  if (!card || me !== walking) {
    return undefined;
  }
  if (!card.classList.contains("open")) {
    card.querySelector<HTMLElement>(":scope > .ch")?.click();
  }
  const part = await until(() =>
    [...card.querySelectorAll<HTMLElement>(".hpart")].find(
      (p) => p.dataset.hunk === key
    )
  );
  const list = part?.querySelector(":scope > .vlist");
  const h = review.files.find((f) => f.path === file)?.hunks[hunk];
  if (me !== walking) {
    return undefined;
  }
  if (!list || !h || i === undefined || j === undefined) {
    return { card, rows: [] as HTMLElement[], split: false };
  }
  const split = list.classList.contains("split");
  const ws = hidden.value.includes("space");
  const lines = body(h.lines);
  const [a, b] = [rowOf(lines, i, split, ws), rowOf(lines, j, split, ws)];
  const [k, last] = [Math.min(a, b), Math.max(a, b)];
  const pane = scrollerOf(list);
  if (pane) {
    unreveal(pane);
  }
  vlists.get(list)?.show(k, at);
  const first = await until(() =>
    list.querySelector<HTMLElement>(`:scope > [data-vi="${k}"]`)
  );
  if (!first || me !== walking) {
    return me === walking
      ? { card, rows: [] as HTMLElement[], split }
      : undefined;
  }
  const rows = [...(list.children as HTMLCollectionOf<HTMLElement>)].filter(
    (r) => Number(r.dataset.vi) >= k && Number(r.dataset.vi) <= last
  );
  return { card, rows, split };
}

/** A change to be read whole, though the page holds what's new to you alone: its lines are counted in all of it. */
const allOf = (review: Review, file: string, hunk: number) => {
  const f = review.files.find((x) => x.path === file);
  if (f) {
    wholeFor(changeMark(f, hunk));
  }
};

/** Lights a view's lines a moment, each side of them old beside new. */
const flashRows = (rows: HTMLElement[]) => {
  for (const row of rows) {
    (row.classList.contains("cl")
      ? [row]
      : [...row.querySelectorAll(":scope > .cl")]
    ).forEach((el) => flash(el));
  }
};

/**
 * Goes to a match as the app goes there: a node picked in its flow, a change picked under the node that explains it (the one picked,
 * when it does), a Wizard step; then, once drawn, a line of code brought into the middle of the view by its list, its card unfolded
 * when reviewed, the row lit and the words marked, as a node's row and card, or a step's words, are.
 */
async function goTo(l: Line, re: RegExp, review: Review, wizard: boolean) {
  unmark();
  const me = walking;
  const s = l.at;
  if (wizard) {
    patch({ step: l.step });
  } else if (s.kind === "node") {
    patch({
      mode: "split",
      doc: s.doc,
      node: s.node,
      file: undefined,
      hunk: undefined,
    });
  } else if (s.kind === "code") {
    pickChange(review, s.file, s.hunk);
  }
  if (s.kind === "code") {
    allOf(review, s.file, s.hunk);
  }
  await drawn();
  if (me !== walking) {
    return;
  }
  const view = wizard ? ".wmain" : ".chgpane";
  if (s.kind !== "code") {
    const els = await until(() => {
      const got = wizard
        ? [
            ...document.querySelectorAll(
              ".wcard > h2, .wcard > .prose, .wctx [data-node][aria-selected=true], .wcard .nodecard"
            ),
          ]
        : [
            ...document.querySelectorAll(
              ".flowpane .onerow.sel, :is(.blk, .case)[data-on] :is(.onetitle, .says)"
            ),
          ];
      return got.length ? got : undefined;
    });
    if (els && me === walking) {
      mark(els, re);
      els.forEach((el) => flash(el));
    }
    return;
  }
  const got = await linesIn(view, review, s.file, s.hunk, "center", s.i);
  if (!got) {
    return;
  }
  const row = got.rows[0];
  if (!row) {
    return flash(got.card);
  }
  const el = got.split ? row.children[s.sign === "-" ? 0 : 1] : row;
  if (el) {
    lit = el;
    el.classList.add("fd-on");
    mark([el.querySelector(".src") ?? el], re);
  }
}

/**
 * A changed file on the page its change is read on: its card brought up and lit, under its node in Review, in its step in the Wizard; at
 * `lines` of it after the change, those lines. Whether the page has it, as a filter may hide it and lines may be of no change.
 */
export async function showFile(file: string, lines?: [number, number]) {
  unmark();
  const me = walking;
  const { view } = route.value;
  const walk = view === "wizard" ? walked.value : undefined;
  const review = walk?.review ?? reviews.value.get(shown.value ?? "");
  const f = review?.files.find((x) => x.path === file);
  const at = f && placeIn(review!.files, { file, lines });
  if (!at || (lines && at.i === undefined)) {
    return false;
  }
  const hunk = f.hunks.length ? at.hunk : -1;
  if (walk) {
    const has = (s: { items: StepLike["items"] }) =>
      s.items.some((x) => x.f.path === file && x.i === hunk);
    const step = walk.steps.findIndex((s) => has(s) || s.folds?.some(has));
    if (step === -1) {
      return false;
    }
    patch({ step });
  } else if (view === "diff") {
    patch({ file, hunk });
  } else {
    pickChange(review!, file, hunk);
  }
  allOf(review!, file, hunk);
  await drawn();
  const pane = walk ? ".wmain" : ".chgpane";
  walk?.open(hk(file, hunk));
  if (!(await until(() => cardIn(pane, file, hk(file, hunk)), 500))) {
    return false;
  }
  const got = await linesIn(pane, review!, file, hunk, "third", at.i, at.j);
  if (got && me === walking) {
    if (got.rows.length) {
      flashRows(got.rows);
    } else {
      reveal(got.card, true);
      flash(got.card);
    }
  }
  return true;
}

/** A PR's description or a review message where the view shows it, by the place it says it is. */
const textBox = (a: Anchor) =>
  [
    ...document.querySelectorAll<HTMLElement>(
      ".prd-body[data-at], .dmsg-body[data-at]"
    ),
  ].find((el) => {
    const at = JSON.parse(el.dataset.at!) as Anchor;
    return at.text === a.text && at.pr === a.pr;
  });

/**
 * Goes to a note's place in a PR's description or a review message: its card opened when folded, then the words it quotes, else its node
 * of a tree there, else the text itself brought into view and lit a moment. A description whose place in Review's header a review
 * message took since is shown in Diff, which always has the PR's.
 */
async function showText(a: Anchor) {
  const me = walking;
  // A review message still to come takes a description's place once it's here
  const { entry } = route.value;
  if (entry) {
    await loadMessage(entry);
    await drawn();
  }
  // Folded in Review's header, it opens there
  if (route.value.view === "review" && !textBox(a)) {
    fill({ mode: "pr" });
  }
  let box = await until(() => textBox(a));
  if (!box && a.text === "description" && me === walking) {
    go({ view: "diff", entry: route.value.entry });
    box = await until(() => textBox(a));
  }
  const card = box?.closest("details");
  if (card) {
    card.open = true;
  }
  // Drawn once GitHub's answer is here
  const scope = await until(
    () =>
      a.node === undefined
        ? box?.querySelector<HTMLElement>(".md-parts")
        : box?.querySelector<HTMLElement>(
            `[data-name="${CSS.escape(a.node)}"]`
          ),
    5000
  );
  const at = scope ?? box;
  if (!at || me !== walking) {
    return;
  }
  // As picked, whatever the page puts between its words: a selection's lines are its blocks'
  const words =
    a.quote &&
    new RegExp(a.quote.trim().split(/\s+/).map(escapeRegExp).join("\\s*"), "g");
  const [first] = words ? rangesOf([at], words) : [];
  reveal(first?.startContainer.parentElement ?? at, false);
  if (first && words) {
    mark([at], words);
    setTimeout(() => me === walking && unmark(), 2400);
  } else {
    flash(at);
  }
}

/**
 * The place itself, once a press on a note's place went back where it was added (modules/session/Session.tsx#goBack): on Review's flows or in the
 * Wizard, lines of a change it reads brought a third down the pane by the list that draws them and lit a moment, their card picked
 * under its node first when the view doesn't list it; with no lines, the words it quotes, else its card; a node, picked and lit.
 * A PR's description or a review message at its words (showText). Elsewhere, Files at its lines, a PR, the route said it all.
 */
export async function showPlace(a: Anchor) {
  unmark();
  const me = walking;
  await drawn();
  const r = route.value;
  const wizard = r.view === "wizard";
  if (me === walking && a.text) {
    return showText(a);
  }
  if (
    me !== walking ||
    !(wizard || (r.view === "review" && (r.mode ?? "split") === "split"))
  ) {
    return;
  }
  // The review the route shows, read once it's read
  const review = await until(() =>
    wizard ? walked.value?.review : reviews.value.get(shown.value ?? "")
  );
  if (!review || me !== walking) {
    return;
  }
  const view = wizard ? ".wmain" : ".chgpane";
  const at = placeIn(review.files, a);
  if (at) {
    if (!wizard && !cardIn(view, a.file!, hk(a.file!, at.hunk))) {
      pickChange(review, a.file!, at.hunk);
      await drawn();
    }
    const got = await linesIn(
      view,
      review,
      a.file!,
      at.hunk,
      "third",
      at.i,
      at.j
    );
    if (got && me === walking) {
      if (got.rows.length) {
        flashRows(got.rows);
      } else {
        reveal(got.card, true);
        flash(got.card);
      }
    }
    return;
  }
  if (!wizard && a.doc && a.node && !a.file) {
    const id = placeRoute(a, r.entry, { review }).node;
    if (id === undefined) {
      return;
    }
    if (r.doc !== a.doc || r.node !== id) {
      patch({ doc: a.doc, node: id, file: undefined, hunk: undefined });
      await drawn();
    }
    const els = await until(() => {
      const got = [
        ...document.querySelectorAll(
          ".flowpane .onerow.sel, .blk[data-on] :is(.onetitle, .says)"
        ),
      ];
      return got.length ? got : undefined;
    });
    if (els && me === walking) {
      els.forEach((el) => flash(el));
    }
  }
}
