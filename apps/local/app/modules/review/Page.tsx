import type { Review } from "@treefy/core";
import type { ComponentChildren, RefObject, VNode } from "preact";
import {
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from "preact/hooks";

import { Words } from "../../shared/bits";
import { byHand, glide, gliding } from "../../shared/camera";
import type { Units } from "../../shared/marks";
import { hidden } from "../../shared/NoiseMenu";
import { restTop } from "../../shared/scroll";
import { plural, zoomOf } from "../../shared/util";
import { marks, rowHeight } from "../../store";
import { MISSING } from "../wizard/walk";
import { Algo, readAt, wayTo } from "./Algo";
import { cardsOf } from "./cards";
import type { Item } from "./cards";
import { ChangeCard } from "./ChangeCard";
import { eyeAt, lastAt } from "./eye";
import { NodeWords } from "./NodeCard";
import { partsOf } from "./one";
import type { One, Part, Piece } from "./one";
import type { News } from "./since";
import { Called, NodeList, ReadUnder, Side } from "./Title";

/** What a press on the page does. */
export interface PageActs {
  /** Picks a node, or a card of it, right where it is. */
  pick: (o: One, it?: Item) => void;
  /** Goes to a node's place on the page. */
  goTo: (o: One | Part) => void;
  check: (o: One) => void;
  checkCard: (o: One, it: Item) => void;
  unfold: (o: One) => void;
}

/** A place on the page: what's at the pane's top, and how far under its own top that is, in the pane's pixels. */
export interface Spot {
  id: string;
  off: number;
}

/** What the keys ask of the page. */
export interface PageApi {
  /** Brings a node's title to the pane's top, or, `cut`, puts it there; false while the page doesn't have it. */
  land: (o: One, cut: boolean) => boolean;
  /** Puts the page back at a place it was left at; false where the page has it no more. */
  back: (at: Spot) => boolean;
  /** Goes to the page's end, where the verdict is; false when it's in sight. */
  end: () => boolean;
  /** Tells what's read where the page stands, with no scroll. */
  look: () => void;
  spot: () => Spot | undefined;
  /** What's in sight, each where it is, the pick first and then what's nearest to it: for `keep`, once the page holds other things. */
  sight: () => Spot[];
  /** Puts back the first of them the page still has where it was; false where it has none. */
  keep: (at: readonly Spot[]) => boolean;
  /**
   * The cards near the view, in order, and one past them either way: a change of thousands is never asked for all of its. Each with where
   * its block's top is on screen, drawn or not.
   */
  near: () => { its: Item[]; top: number }[];
}

/** How many blocks past the view are drawn while the page is idle: some checks ahead of you. */
const SOON = 8;
/** Not one guessed higher than this, in pixels: a card of thousands of lines holds the page up as it's made, wherever that is. */
const HUGE = 40_000;
/** How long the page has been still before, in ms: a scroll of yours has each frame to itself. */
const STILL = 200;
const whenIdle = (act: () => void): number =>
  // Safari has none
  "requestIdleCallback" in window
    ? requestIdleCallback(act)
    : (setTimeout(act, 100) as unknown as number);

/** How far under the pane's top a node picked has its title. */
const TITLE = 16;

/** What the page is made of: a node's title and words, or a card under them; an algorithm's words and its code are one. */
interface Block {
  id: string;
  /** What it was drawn by: a card by any of its changes, as its first may go. */
  by: readonly string[];
  p: Piece;
  its?: Item[];
  /** Its file's first card there: the calls on the whole file are read on it. */
  lead?: boolean;
  /** Right under a flow's name alone. */
  led?: boolean;
  /** How high it's guessed to be till it's drawn. */
  high: number;
}

function blocksOf(page: readonly Piece[], u: Units): Block[] {
  const done = (x: Item) => marks.value.has(u.change.get(x.key) ?? "");
  const lines = (x: Item) => (x.f.hunks[x.i]?.lines.length ?? -1) + 1;
  const words = (p: Piece, over?: Piece) => {
    const led = p.level === "node" && over?.level === "flow" && over.bare;
    const high = { flow: 124, node: 92, short: 60 }[p.level];
    return {
      id: p.o.key,
      by: [p.o.key],
      p,
      led,
      high: high - (p.bare ? 40 : 0) - (led ? 16 : 0),
    };
  };
  return page.flatMap((p, i) => {
    if (p.cases.length) {
      // Open till all of it is read, its cases too
      const read =
        p.code.every(done) &&
        p.cases.every((c) => c.o.own.every((k) => marks.value.has(k)));
      const code = read
        ? 0
        : p.code.reduce((n, x) => n + lines(x), 0) * rowHeight.value;
      const its = words(p, page[i - 1]);
      return [{ ...its, high: its.high + p.cases.length * 48 + code + 50 }];
    }
    return [
      words(p, page[i - 1]),
      ...cardsOf(p.items).map(({ its, lead }) => ({
        id: `${p.o.key}\n${its[0]!.key}`,
        by: its.map((x) => `${p.o.key}\n${x.key}`),
        p,
        its,
        lead,
        // Reviewed, a card is folded to its bar
        high:
          50 +
          (its.every(done)
            ? 0
            : its.reduce((n, x) => n + lines(x), 0) * rowHeight.value),
      })),
    ];
  });
}

/**
 * All the change says and does as one page beside its tree (ADR-158), a node after another, each its title, its words and its code. The
 * page and the pick go together: a node picked elsewhere is brought to the pane's top (PageApi), and your own scroll tells what's read
 * then (`onRead`), a card of it where the keys are among the cards. A scroll the app makes tells nothing.
 *
 * A block is drawn as it comes in view, on the scroll itself, or before that once it's within a screen of it, and stays drawn, so what you opened in it stays
 * open; the others are empty room, about as high as they'd be. What's in sight is held where it is, by the browser, as one over it is
 * drawn.
 */
export function Page({
  page,
  review,
  u,
  news,
  pick,
  change,
  covered,
  asked,
  among,
  start,
  box,
  api,
  acts,
  onRead,
  children,
}: {
  page: readonly Piece[];
  review: Review;
  u: Units;
  news?: News;
  pick: One;
  /** The change picked, by its key. */
  change?: string;
  /** What a check of the pick marks: a line at its left says so. */
  covered: readonly One[];
  /** What the change leaves alone and was picked by hand, by its key: a heading's own words show then. */
  asked: ReadonlySet<string>;
  /** Whether the keys are among the cards. */
  among: () => boolean;
  /** Where it opens, when it's been open before. */
  start?: Spot;
  /** The pane it scrolls in. */
  box: RefObject<HTMLElement | null>;
  api: RefObject<PageApi | null>;
  acts: PageActs;
  onRead: (o: One, it?: Item) => void;
  /** Where the reading ends. */
  children: ComponentChildren;
}) {
  const blocks = useMemo(() => blocksOf(page, u), [page, u]);
  // A heading said in the line over another node is where that is; a case, where its algorithm is
  const at = useMemo(
    () =>
      new Map(
        blocks.flatMap((b, i) => [
          ...(b.its
            ? []
            : [...b.p.over, ...b.p.cases.map((c) => c.o)].map(
                (o) => [o.key, i] as const
              )),
          [b.id, i] as const,
        ])
      ),
    [blocks]
  );
  /** The block a node lands by: its title, with the headings right over it. */
  const firstOf = (o: One) => {
    let i = at.get(o.key);
    while (
      i !== undefined &&
      i > 0 &&
      !blocks[at.get(o.key)!]!.p.bare &&
      blocks[i - 1]!.p.bare
    ) {
      i -= 1;
    }
    return i;
  };

  // The blocks drawn, by their ids, so they stay drawn as the page changes around them: the pick's always, for the keys to go to
  const [drawn] = useState(() => new Set(start && [start.id]));
  const has = (b: Block) => b.by.some((k) => drawn.has(k));
  const put = (b: Block) => b.by.forEach((k) => drawn.add(k));
  const [, redraw] = useState(0);
  const own = at.get(pick.key);
  for (let i = firstOf(pick) ?? 0; own !== undefined && i <= own; i++) {
    put(blocks[i]!);
  }
  const held = (b: Block) =>
    b.p.o === pick && b.its?.some((x) => x.key === change);
  const card = change === undefined ? undefined : blocks.find(held);
  if (card) {
    put(card);
  }

  // A block that says what it said is passed over, as a change read to its end has hundreds of cards
  const now = useRef(acts);
  now.current = acts;
  const [kept] = useState(
    () => new Map<string, { b: Block; sel: boolean; sig: string; v: VNode }>()
  );
  const of = useRef<unknown[]>([]);
  if ([review, u, news].some((x, i) => of.current[i] !== x)) {
    of.current = [review, u, news];
    kept.clear();
  }
  const draw = (b: Block) => {
    const { p, its, lead } = b;
    /** The case picked in it, and the change picked in it. */
    const inIt = p.cases.find((c) => c.o === pick)?.o;
    const on = p.cases.length && (inIt || p.o === pick) ? change : undefined;
    const sel = b === card;
    const known = kept.get(b.id);
    if (known?.b === b && known.sel === sel && !p.cases.length) {
      return known.v;
    }
    const sig = JSON.stringify(
      its
        ? [its.map((x) => x.key), lead]
        : [
            [p.level, p.bare, b.led, p.off, p.away, p.items.length > 0],
            asked.has(p.o.key),
            [p.over, p.under, p.cases.map((c) => c.o)].map((list) =>
              list.map((o) => o.key)
            ),
            p.cases.map((c) => c.away),
            [
              p.cases.length &&
                [p.items, p.code].map((l) => l.map((x) => x.key)),
            ],
            [inIt?.key, on],
          ]
    );
    if (known?.sig === sig && known.sel === sel && known.b.p.o === p.o) {
      known.b = b;
      return known.v;
    }
    const v = (
      <div
        key={b.id}
        class={`blk ${its ? "code" : `${p.level} ${p.bare ? "over" : ""} ${b.led ? "led" : ""} ${p.cases.length ? "whole" : ""}`}`}
      >
        {its ? (
          <ChangeCard
            its={its}
            review={review}
            u={u}
            news={news}
            sel={sel}
            lead={lead}
            parts={partsOf(p.o)}
            onPick={() => now.current.pick(p.o, its[0])}
            onCheck={() => now.current.checkCard(p.o, its[0]!)}
          />
        ) : p.cases.length ? (
          <Algo
            o={p.o}
            cases={p.cases}
            items={p.items}
            code={p.code}
            review={review}
            u={u}
            news={news}
            pick={inIt}
            change={on}
            acts={{
              pick: (o, it) => now.current.pick(o, it),
              check: (o) => now.current.check(o),
              checkCard: (it) => now.current.checkCard(p.o, it),
              unfold: (o) => now.current.unfold(o),
            }}
          >
            <Node p={p} asked acts={now} />
          </Algo>
        ) : (
          <Node p={p} asked={asked.has(p.o.key)} acts={now} />
        )}
      </div>
    );
    kept.set(b.id, { b, sel, sig, v });
    return v;
  };
  const out: VNode[] = [];
  /** The first block each child of the page stands for: itself, or those a room is for. */
  const from: number[] = [];
  let room = 0;
  const shut = () => {
    if (room) {
      const id = blocks[from.at(-1)!]!.id;
      out.push(
        <div key={`~${id}`} class="room" style={{ height: `${room}px` }} />
      );
      room = 0;
    }
  };
  for (const [i, b] of blocks.entries()) {
    if (has(b)) {
      shut();
      from.push(i);
      out.push(draw(b));
    } else {
      if (!room) {
        from.push(i);
      }
      room += b.high;
    }
  }
  shut();

  const root = useRef<HTMLElement>(null);
  const els = useRef<HTMLElement[]>([]);
  // Everything below reads the page on screen; heights guessed are the page's own pixels, which its size zooms
  const topOf = restTop;
  const paneOf = () => {
    const el = box.current;
    const r = el?.getBoundingClientRect();
    return el && r?.height ? { el, top: r.top, high: r.height } : undefined;
  };
  /** The block at a height on screen, the nearest where none is. */
  const blockAt = (y: number) => {
    const k = lastAt(els.current.length, (i) => topOf(els.current[i]!), y);
    let i = from[k]!;
    if (!has(blocks[i]!)) {
      const z = zoomOf();
      const end = from[k + 1] ?? blocks.length;
      let top = topOf(els.current[k]!);
      while (i < end - 1 && top + blocks[i]!.high * z <= y) {
        top += blocks[i]!.high * z;
        i += 1;
      }
    }
    return i;
  };
  /** Where a block's top is on screen; past the last, where the page's end is. */
  const topAt = (i: number) => {
    if (i >= blocks.length) {
      return topOf(root.current!.lastElementChild!);
    }
    const k = lastAt(from.length, (j) => from[j]!, i);
    let top = topOf(els.current[k]!);
    for (let j = from[k]!; j < i; j++) {
      top += blocks[j]!.high * zoomOf();
    }
    return top;
  };
  /**
   * Draws what's in view and isn't yet, at once, and what's within a screen of it a block a frame, the nearest first: a check folds a card
   * and brings the next ones near all together, and drawn so too they held up the press. As the page opens, only what's in view.
   */
  const opened = useRef(false);
  const ahead = useRef(0);
  const rest = useRef(0);
  /** When the page last scrolled, but on its way to a pick. */
  const moved = useRef(0);
  const fill = () => {
    const pane = blocks.length ? paneOf() : undefined;
    if (!pane) {
      return;
    }
    const [a, b] = [blockAt(pane.top), blockAt(pane.top + pane.high)];
    const seen = blocks.slice(a, b + 1).filter((x) => !has(x));
    seen.forEach(put);
    let more = seen.length > 0;
    if (opened.current) {
      const from = blockAt(pane.top - pane.high);
      const to = blockAt(pane.top + pane.high * 2.2);
      const near = [
        ...blocks.slice(b + 1, to + 1),
        ...blocks.slice(from, a).reverse(),
      ].filter((x) => !has(x));
      if (!more && near.length) {
        put(near.shift()!);
        more = true;
      }
      if (near.length) {
        ahead.current ||= requestAnimationFrame(() => {
          ahead.current = 0;
          filled.current();
        });
      } else {
        rest.current ||= whenIdle(() => {
          rest.current = 0;
          later.current();
        });
      }
    }
    if (more) {
      redraw((n) => n + 1);
    }
  };
  const filled = useRef(fill);
  /**
   * The next blocks past those, drawn one at a time while nothing else is asked of the page and it stands still: you read before you press, and a check that
   * folds a card then finds what it brings near drawn.
   */
  const soon = () => {
    const pane = blocks.length ? paneOf() : undefined;
    if (!pane) {
      return;
    }
    const from = blockAt(pane.top);
    const next = blocks
      .slice(from, blockAt(pane.top + pane.high) + SOON + 1)
      .find((x) => !has(x) && x.high < HUGE);
    if (next) {
      if (!gliding(pane.el) && performance.now() - moved.current > STILL) {
        put(next);
        redraw((n) => n + 1);
      }
      rest.current ||= whenIdle(() => {
        rest.current = 0;
        later.current();
      });
    }
  };
  const later = useRef(soon);

  // What you read on: the line down the pane; and what stood at the pane's top at the last scroll, whoever made it
  const line = useRef<number>(undefined);
  const stood = useRef<{ id: string; y: number; top: number }>(undefined);
  const stand = () => {
    const pane = blocks.length ? paneOf() : undefined;
    if (pane) {
      const i = blockAt(pane.top + 1);
      stood.current = {
        id: blocks[i]!.id,
        y: topAt(i) - pane.top,
        top: pane.el.scrollTop,
      };
    }
  };
  const isDrawn = (i: number) => has(blocks[i]!);
  /**
   * Tells what's read once the page is scrolled by hand; `anew`, by where the page stands alone: after a jump into what wasn't drawn, or
   * a change of the page under what was read.
   */
  const read = (anew = false) => {
    const pane = blocks.length ? paneOf() : undefined;
    if (!pane) {
      return;
    }
    const z = zoomOf();
    const was = stood.current;
    const old = was && at.get(was.id);
    const by =
      was === undefined || old === undefined
        ? pane.el.scrollTop - (was?.top ?? 0)
        : (was.y - (topAt(old) - pane.top)) / z;
    stand();
    // The pane moved and what it shows didn't: something over it is higher or lower than it was
    if (!anew && Math.abs(by) < 1) {
      return;
    }
    // What was read, as it stood before the scroll
    const first = card ? at.get(card.id) : own;
    let last = first;
    while (last !== undefined && !card && blocks[last + 1]?.p.o === pick) {
      last += 1;
    }
    line.current = eyeAt(
      line.current,
      by,
      anew || first === undefined || last === undefined
        ? undefined
        : [
            (topAt(first) - pane.top) / z + by,
            (topAt(last + 1) - pane.top) / z + by,
          ],
      {
        high: pane.el.clientHeight,
        top: pane.el.scrollTop,
        most: pane.el.scrollHeight - pane.el.clientHeight,
      }
    );
    // A heading is read with what it's over
    let i = blockAt(pane.top + line.current * z);
    const over = (k: number) =>
      blocks[k]!.p.bare && !asked.has(blocks[k]!.p.o.key);
    while (i < blocks.length - 1 && over(i)) {
      i += 1;
    }
    while (i > 0 && over(i)) {
      i -= 1;
    }
    const { p, its } = blocks[i]!;
    const el = p.cases.length ? els.current[from.indexOf(i)] : undefined;
    if (el) {
      const y = pane.top + line.current * z;
      onRead(readAt(el, p.o, p.cases, y, pick));
    } else if (!over(i)) {
      onRead(p.o, among() ? its?.[0] : undefined);
    }
  };
  // Jumped to where nothing is drawn yet, what's there is told once it is
  const jumped = useRef(false);
  const scrolled = () => {
    const pane = blocks.length ? paneOf() : undefined;
    if (!pane) {
      return;
    }
    if (!byHand(pane.el)) {
      stand();
    } else if (isDrawn(blockAt(pane.top + pane.high / 4))) {
      read();
    } else {
      jumped.current = true;
    }
    fill();
  };
  const latest = useRef(scrolled);
  useLayoutEffect(() => {
    latest.current = scrolled;
    filled.current = fill;
    later.current = soon;
    els.current = [
      ...(root.current!.children as HTMLCollectionOf<HTMLElement>),
    ].slice(0, from.length);
    if (jumped.current) {
      jumped.current = false;
      read(true);
    }
  });
  useEffect(() => {
    // Two frames on: the first asked for here is the one that shows the page, and what's past the view would hold it up
    let wait = requestAnimationFrame(() => {
      wait = requestAnimationFrame(() => {
        opened.current = true;
        latest.current();
      });
    });
    const pane = box.current!;
    const on = () => latest.current();
    const scroll = () => {
      // On its way to a pick it's no scroll of yours, and is over by itself
      if (!gliding(pane)) {
        moved.current = performance.now();
      }
      on();
    };
    pane.addEventListener("scroll", scroll, { passive: true });
    // The pane's height as the window or zen changes it, and the page's as its cards fold: either brings more of it near the view
    const sized = new ResizeObserver(on);
    sized.observe(pane);
    sized.observe(root.current!);
    return () => {
      cancelAnimationFrame(wait);
      cancelAnimationFrame(ahead.current);
      ("cancelIdleCallback" in window ? cancelIdleCallback : clearTimeout)(
        rest.current
      );
      pane.removeEventListener("scroll", scroll);
      sized.disconnect();
    };
  }, []);

  // What the pick is, said at its left: on the blocks themselves, so a pick draws nothing of the page again
  const lit = useRef<HTMLElement[]>([]);
  useLayoutEffect(() => {
    const on = new Set(card ? [pick] : [pick, ...covered]);
    for (const el of lit.current) {
      el.removeAttribute("data-on");
      el.removeAttribute("data-joins");
    }
    // A case picked is lit alone, in its algorithm, by that
    lit.current = els.current.filter((_, k) => {
      const b = blocks[from[k]!]!;
      return has(b) && on.has(b.p.o);
    });
    let before: Element | undefined;
    for (const el of lit.current) {
      el.dataset.on = card ? "card" : "node";
      // Its line goes on from the one over it: said here, as a rule by the block before (+) has all that's drawn styled at each block
      el.toggleAttribute("data-joins", el.previousElementSibling === before);
      before = el;
    }
  });

  /** What's held over the pane's top: a phone's way back to the tree. */
  const heldAt = (el: Element) =>
    el.querySelector<HTMLElement>(":scope > .totree")?.offsetHeight ?? 0;
  useLayoutEffect(() => {
    /** Brings a block's top, `off` px under it, to the pane's. */
    const go = (id: string, off: number, cut: boolean) => {
      const pane = paneOf();
      const el = els.current[from.indexOf(at.get(id) ?? -1)];
      if (!pane || !el || !has(blocks[at.get(id)!]!)) {
        return false;
      }
      line.current = undefined;
      const under = heldAt(pane.el);
      glide(
        pane.el,
        () =>
          el.isConnected
            ? { y: (topOf(el) - topOf(pane.el)) / zoomOf() - under + off }
            : undefined,
        cut
      );
      fill();
      return true;
    };
    api.current = {
      land: (o, cut) => {
        const k = at.get(o.key);
        const b = k === undefined ? undefined : blocks[k];
        const its = k === undefined ? undefined : els.current[from.indexOf(k)];
        const pane = paneOf();
        if (
          pane &&
          its &&
          b &&
          b.p.o !== o &&
          b.p.cases.some((c) => c.o === o)
        ) {
          const way = () => {
            const under = heldAt(pane.el);
            return wayTo(
              its,
              o,
              { top: pane.top + under, high: pane.high - under },
              TITLE * zoomOf()
            );
          };
          line.current = undefined;
          if (way() !== undefined) {
            glide(
              pane.el,
              () =>
                its.isConnected ? { y: (way() ?? 0) / zoomOf() } : undefined,
              cut
            );
            fill();
          }
          return true;
        }
        const i = firstOf(o);
        const el = i === undefined ? undefined : els.current[from.indexOf(i)];
        // The room a flow has over it stays out of view, so any title comes to the same height
        const room = el?.firstElementChild
          ? (topOf(el.firstElementChild) - topOf(el)) / zoomOf() - TITLE
          : 0;
        return i !== undefined && go(blocks[i]!.id, room, cut);
      },
      back: (to) => go(to.id, to.off, true),
      end: () => {
        const pane = paneOf();
        const end = root.current!.lastElementChild!.getBoundingClientRect();
        if (!pane || end.bottom <= pane.top + pane.high + 1) {
          return false;
        }
        line.current = undefined;
        const { el } = pane;
        glide(el, () => ({
          y: el.scrollHeight - el.clientHeight - el.scrollTop,
        }));
        return true;
      },
      look: () => read(true),
      spot: () => {
        const pane = blocks.length ? paneOf() : undefined;
        const i = pane && blockAt(pane.top + 1);
        return pane && i !== undefined
          ? { id: blocks[i]!.id, off: (pane.top - topAt(i)) / zoomOf() }
          : undefined;
      },
      sight: () => {
        const pane = blocks.length ? paneOf() : undefined;
        if (!pane) {
          return [];
        }
        const a = blockAt(pane.top + 1);
        const b = blockAt(pane.top + pane.high - 1);
        const mid = (card && at.get(card.id)) ?? own ?? a;
        const far = (i: number) =>
          (blocks[i]!.p.o === pick ? 0 : blocks.length) + Math.abs(i - mid);
        return Array.from({ length: b - a + 1 }, (_, k) => a + k)
          .sort((x, y) => far(x) - far(y))
          .flatMap((i) => {
            const { id, p, its } = blocks[i]!;
            const off = (pane.top - topAt(i)) / zoomOf();
            // A card by any of its changes, as its first may be gone
            return its
              ? its.map((x) => ({ id: `${p.o.key}\n${x.key}`, off }))
              : [{ id, off }];
          });
      },
      keep: (spots) => {
        const spot = spots.find((x) => at.has(x.id));
        const i = spot && at.get(spot.id)!;
        if (!spot || i === undefined) {
          return false;
        }
        const el = els.current[from.indexOf(i)];
        // A card may be far shorter now than where it was read to
        const high = (el?.getBoundingClientRect().height ?? 0) / zoomOf();
        return go(
          blocks[i]!.id,
          Math.min(spot.off, Math.max(0, high - 160)),
          true
        );
      },
      near: () => {
        const pane = blocks.length ? paneOf() : undefined;
        if (!pane) {
          return [];
        }
        let a = blockAt(pane.top - pane.high);
        let b = blockAt(pane.top + pane.high * 2);
        const cards = ({ its, p }: Block) =>
          its
            ? [its]
            : p.cases.length
              ? cardsOf(p.items).map((c) => c.its)
              : [];
        do {
          a -= 1;
        } while (a >= 0 && !cards(blocks[a]!).length);
        do {
          b += 1;
        } while (b < blocks.length && !cards(blocks[b]!).length);
        return blocks.slice(Math.max(0, a), b + 1).flatMap((x, k) => {
          const top = topAt(Math.max(0, a) + k);
          return cards(x).map((its) => ({ its, top }));
        });
      },
    };
  });

  return (
    <article class="oneread" ref={root}>
      {out}
      <footer class="oneend">{children}</footer>
    </article>
  );
}

/** A node on the page: its title, with what the row beside it has at its end, and its words. */
function Node({
  p,
  asked,
  acts,
}: {
  p: Piece;
  asked: boolean;
  acts: RefObject<PageActs>;
}) {
  const { o, level, over, bare, code, off, under, away } = p;
  const Title = level === "flow" ? "h2" : "h3";
  const [part] = partsOf(o);
  return (
    <div
      class="onepart"
      data-at={
        part &&
        JSON.stringify({
          doc: part.v.doc.path,
          node: part.v.m.names.get(part.id) ?? part.id,
        })
      }
      // A press on its words picks it where it is, as one on a card does
      onClick={(e) =>
        !(e.target as Element).closest("button, a, summary, [role=button]") &&
        getSelection()?.isCollapsed !== false &&
        acts.current!.pick(o)
      }
    >
      {over.length > 0 && (
        <p class="onepath">
          {over.map((x) => (
            <button
              key={x.key}
              type="button"
              class="hereref"
              onClick={() => acts.current!.goTo(x)}
            >
              <Words text={x.name} />
            </button>
          ))}
        </p>
      )}
      <div class="onetitle">
        <Title>
          <Called o={o} />
        </Title>
        {!bare && (
          <Side o={o} all={away > 0} onCheck={() => acts.current!.check(o)} />
        )}
      </div>
      {(!bare || asked) &&
        (o.group ? (
          <GroupWords group={o.group} goTo={(x) => acts.current!.goTo(x)} />
        ) : (
          <NodeWords says={o} has={code.length + off + under.length > 0} />
        ))}
      <ReadUnder at={under} goTo={(x) => acts.current!.goTo(x)} />
      {off > 0 && (
        <p class="onehint">
          {plural(off, "change")} hidden by the filter.{" "}
          <button
            type="button"
            class="linkish"
            onClick={() => (hidden.value = [])}
          >
            Show
          </button>
        </p>
      )}
      {away > 0 && (
        <p class="onehint">
          {plural(away, "node")} folded away under it.{" "}
          <button
            type="button"
            class="linkish"
            onClick={() => acts.current!.unfold(o)}
          >
            Unfold
          </button>
        </p>
      )}
    </div>
  );
}

/** Why a group of Everything else is one, and its files' own reasons, or, unfolded, the nodes it's of. */
const GroupWords = ({
  group,
  goTo,
}: {
  group: NonNullable<One["group"]>;
  goTo: (x: Part) => void;
}) => (
  <div class="says prose">
    {group.title !== MISSING && <p>{group.why}</p>}
    {group.files.some((x) => x.why) && (
      <ul>
        {group.files.map((x) => (
          <li key={x.path}>
            {x.path.split("/").pop()}: {x.why}
          </li>
        ))}
      </ul>
    )}
    {group.nodes && (
      <details>
        <summary>{plural(group.nodes.length, "node")}</summary>
        <NodeList nodes={group.nodes} goTo={goTo} />
      </details>
    )}
  </div>
);
