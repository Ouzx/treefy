import { signal } from "@preact/signals";
import type { Review } from "@treefy/core";
import type { ComponentChildren } from "preact";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";

import { body, hk } from "../lib/derive";
import { find, pattern, reviewLines, rowOf, stepLines } from "../lib/find";
import type { Line, StepLike } from "../lib/find";
import { splitPath } from "../lib/util";
import { patch, reviews, route, shown } from "../store";
import { flash, scrollerOf, tip, unreveal, useLayer } from "./bits";
import {
  Book,
  ChevronRight,
  FoldAll,
  PathIcon,
  Search,
  Wand,
  X,
} from "./icons";
import { hidden } from "./Noise";
import { marked } from "./Peek";
import { LOOSE } from "./Review";
import { searchCode } from "./Search";
import { vlists } from "./VList";

/** The page's own find, open on Review or the Wizard; what was typed in it last, kept for the next time it opens. */
export const findOpen = signal(false);
const query = signal("");
/** The Wizard's steps as it walks them, for its find: ui/Wizard.tsx#Walk sets them while it shows. */
export const walked = signal<
  { review: Review; steps: readonly StepLike[] } | undefined
>(undefined);

/** Where the page's find works: Review and the Wizard, whose code is drawn only near the view, so the browser's find can't reach it. */
const findable = () =>
  route.value.view === "review" || route.value.view === "wizard";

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
    <Bar key={route.value.view} wizard={route.value.view === "wizard"} />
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
 * Enter or the arrows, and listed by where they are; a pick goes there, its line brought into view and lit, the words marked.
 */
function Bar({ wizard }: { wizard: boolean }) {
  const q = query.value;
  const w = walked.value;
  const review = wizard ? w?.review : reviews.value.get(shown.value ?? "");
  const lines = useMemo(
    () =>
      wizard
        ? w
          ? stepLines(w.review, w.steps)
          : []
        : review
          ? reviewLines(review)
          : [],
    [wizard ? w : review]
  );
  // Found a moment after the typing stops, so a long change never holds a key back; at once when Enter comes first
  const got = useRef({ ...find([], ""), q: "", of: lines });
  const [cur, setCur] = useState(-1);
  const [, redraw] = useState(0);
  const fresh = () => {
    if (got.current.q !== q || got.current.of !== lines) {
      got.current = { ...find(lines, q), q, of: lines };
      setCur(-1);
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
  // The match walked to stays in sight in the list
  useLayoutEffect(
    () =>
      box.current
        ?.querySelector(".sx-h.on")
        ?.scrollIntoView({ block: "nearest" }),
    [cur]
  );
  const re = pattern(q);
  const { found, more } = got.current;
  const n = found.length;
  const open = (k: number, list = found) => {
    setCur(k);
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
      aria-label={wizard ? "Find in the Wizard's steps" : "Find in this review"}
    >
      <div class="fd-bar">
        <Search size={15} />
        <input
          ref={field}
          class="fd-q"
          value={q}
          placeholder={
            wizard
              ? "Find in the Wizard's steps"
              : "Find in this review's flows and code"
          }
          aria-label={
            wizard
              ? "Find in the Wizard's steps"
              : "Find in this review's flows and code"
          }
          spellcheck={false}
          onInput={(e) => (query.value = e.currentTarget.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.isComposing) {
              e.preventDefault();
              walk(e.shiftKey ? -1 : 1);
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
          {...tip("Next match: Enter")}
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
                      class={`sx-h ${l.at.kind === "code" ? "" : "fd-words"} ${k === cur ? "on" : ""}`}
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

/** Marks every match in some elements' text, across the spans a line's colors split it into. */
function mark(els: Element[], re: RegExp) {
  if (!CSS.highlights) {
    return;
  }
  const ranges: Range[] = [];
  for (const el of els) {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    const texts: Text[] = [];
    const starts: number[] = [];
    let all = "";
    for (let t = walker.nextNode(); t; t = walker.nextNode()) {
      starts.push(all.length);
      texts.push(t as Text);
      all += (t as Text).data;
    }
    const point = (i: number, end: boolean) => {
      let k = texts.length - 1;
      while (k > 0 && (end ? starts[k]! >= i : starts[k]! > i)) {
        k--;
      }
      return [texts[k]!, i - starts[k]!] as const;
    };
    for (const m of all.matchAll(re)) {
      const r = new Range();
      r.setStart(...point(m.index, false));
      r.setEnd(...point(m.index + m[0].length, true));
      ranges.push(r);
    }
  }
  CSS.highlights.set("fd-hit", new Highlight(...ranges));
}

/** Waits for something to draw: asked each frame, a second and a half at most. */
const until = <T,>(get: () => T | null | undefined) =>
  new Promise<T | undefined>((done) => {
    const end = performance.now() + 1500;
    const ask = () => {
      const x = get();
      if (x || performance.now() > end) {
        return done(x ?? undefined);
      }
      requestAnimationFrame(ask);
    };
    ask();
  });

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
    const r = route.value;
    const links = review.links.filter(
      (x) => x.file === s.file && x.hunk === s.hunk
    );
    const here = links.some((x) => x.doc === r.doc && x.node === r.node);
    patch({
      mode: "split",
      ...(!here && { doc: links[0]?.doc ?? LOOSE, node: links[0]?.node }),
      file: s.file,
      hunk: s.hunk,
    });
  }
  // What the move draws, drawn: the place before it may still be on screen a frame
  await new Promise((done) =>
    requestAnimationFrame(() => requestAnimationFrame(done))
  );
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
              `.flowpane [data-node="${CSS.escape((s.kind === "node" && s.node) || "")}"], .chgpane .nodecard`
            ),
          ];
      return got.length ? got : undefined;
    });
    if (els && me === walking) {
      mark(els, re);
      els.forEach(flash);
    }
    return;
  }
  const key = hk(s.file, s.hunk);
  // Its card: by its change, else, folded, by its file, as a file's changes share one card
  const card = await until(() => {
    const cards = [...document.querySelectorAll<HTMLElement>(`${view} .chg`)];
    return (
      cards.find(
        (c) =>
          c.dataset.hunk === key ||
          [...c.querySelectorAll<HTMLElement>(".hpart")].some(
            (p) => p.dataset.hunk === key
          )
      ) ?? cards.find((c) => c.dataset.hunk?.startsWith(`${s.file}\u0000`))
    );
  });
  if (!card || me !== walking) {
    return;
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
  const h = review.files.find((f) => f.path === s.file)?.hunks[s.hunk];
  if (me !== walking) {
    return;
  }
  if (!part || !list || !h) {
    // Read as what moved since your review: the change itself, lit
    return flash(card);
  }
  const split = list.classList.contains("split");
  const k = rowOf(body(h.lines), s.i, split, hidden.value.includes("space"));
  const pane = scrollerOf(list);
  if (pane) {
    unreveal(pane);
  }
  vlists.get(list)?.show(k, "center");
  const row = await until(() =>
    list.querySelector<HTMLElement>(`:scope > [data-vi="${k}"]`)
  );
  const el = split ? row?.children[s.sign === "-" ? 0 : 1] : row;
  if (el && me === walking) {
    lit = el;
    el.classList.add("fd-on");
    mark([el.querySelector(".src") ?? el], re);
  }
}
