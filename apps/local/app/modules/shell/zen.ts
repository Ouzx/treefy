import { signal } from "@preact/signals";

import { KEYS, matches, takesText } from "../../shared/keys";
import { sliding } from "../../shared/scroll";
import { zoomOf } from "../../shared/util";

/** How far a run down a page's main area goes before the bars fold away, and a run up before they're back, in pixels. */
export const DOWN = 48;
export const UP = 12;

/** Where a main area last stood, how far it moved since the way last turned, down positive, up negative, and how tall its page was. */
export interface Run {
  top: number;
  run: number;
  height?: number;
}

/**
 * Auto zen's rule (ADR-120, ADR-156): a page's main area scrolled to `top`, from where it last stood (`last`), gives whether the bars
 * are folded away. A run of DOWN down that an input made (`user`) folds them; a run of UP up, or the top, brings them back, by a scroll
 * of your own alone (`hand`): a step or a node that opens at its top, or a key that walks back a change, leaves the frame as it is.
 * Never while a field takes what you type. A pane moved by as much as its page's `height` changed is the browser holding your place as
 * cards above it are measured: no scroll of yours.
 */
export function zenStep(
  zen: boolean,
  last: Run,
  top: number,
  {
    user,
    hand,
    typing,
    height,
  }: { user: boolean; hand: boolean; typing: boolean; height?: number }
): { zen: boolean; at: Run } {
  const dy = top - last.top;
  const grew = (height ?? 0) - (last.height ?? height ?? 0);
  const held = grew !== 0 && Math.abs(dy - grew) <= 2;
  const run =
    dy === 0 || held
      ? last.run
      : Math.sign(dy) === Math.sign(last.run)
        ? last.run + dy
        : dy;
  const at: Run = { top, run, ...(height !== undefined && { height }) };
  if (typing || held) {
    return { zen, at };
  }
  if (top <= 0 || run <= -UP) {
    return { zen: zen && !hand, at };
  }
  return { zen: zen || (user && run >= DOWN), at };
}

/** The top bar and the tabs folded away: by its key, the box, or auto zen; never kept past a reload. */
export const zen = signal(false);

/** A CSS time, as a motion token writes it, in milliseconds: read by hand, as Firefox has no CSS Typed OM for a snapshot page. */
export const msOf = (v: string) =>
  Number(v.trim().replace(/m?s$/, "")) * (v.trim().endsWith("ms") ? 1 : 1000);

/**
 * The motion tokens the bars slide by. A slide holds its first place too (fill): it starts at the time of the frame it's made in, which
 * the frame that first draws it may be a hair before, and with nothing held there that one frame showed the page where the slide ends.
 */
const motionOf = () => {
  const css = getComputedStyle(document.documentElement);
  return {
    duration: msOf(css.getPropertyValue("--duration-fast")),
    easing: css.getPropertyValue("--ease-smooth-out"),
    fill: "both" as const,
  };
};
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * A view's header once you've scrolled (ADR-135, ADR-156), the root's data-zen, which modules/review/zen-head.css reads: `slim`, its
 * one line, in zen or out of it; `peek`, the whole header laid over what you read, under the pointer or the keys; `back`, the same as it
 * comes back in its own room, at the top.
 */
type Head = "slim" | "peek" | "back";
/** The bars held over what a pane shows, which a head moves: each card's. */
const HELD = ".chg > .ch";

/**
 * How tall the header is while it lies over what you read, set on its view as --zh for the bars held under it (zen-head.css): only then,
 * as setting it styles every row of the page again, and an open page needs none.
 */
export function sizeHead() {
  const full = document.querySelector<HTMLElement>(".zfull");
  if (full && document.documentElement.dataset.zen === "peek") {
    full
      .closest<HTMLElement>(".review")!
      .style.setProperty("--zh", `${full.offsetHeight}px`);
  }
}

/**
 * Puts the header in a state, or whole for good. What you read never moves: the held bars go to their new places at once and
 * slide there from their old ones by a transform, as the bars do.
 */
function headTo(to: Head | undefined) {
  const root = document.documentElement;
  const bars = still()
    ? []
    : [...document.querySelectorAll<HTMLElement>(HELD)].flatMap((el) => {
        const pane = el.closest(".pane, .wmain");
        const top = () =>
          el.getBoundingClientRect().top - pane!.getBoundingClientRect().top;
        return pane ? [{ el, top, was: top() }] : [];
      });
  if (to) {
    root.dataset.zen = to;
  } else {
    delete root.dataset.zen;
  }
  sizeHead();
  const z = zoomOf();
  const moved = bars
    .map(({ el, top, was }) => ({ el, by: (was - top()) / z }))
    .filter(({ by }) => Math.abs(by) > 0.5);
  const motion = motionOf();
  for (const { el, by } of moved) {
    el.animate([{ transform: `translateY(${by}px)` }, {}], {
      ...motion,
      fill: "backwards",
    });
  }
}

/** What of a header is read, not pressed: with the focus in it, however it came there, the header stays whole. */
const TEXT = ".rmsg";
/** A page's main scrolling area, what you read: Review's and Diff's cards, the Wizard's, a file in Files, a doc in Docs. */
const MAIN = ".chgpane, .vbody, .wmain, .docpanel";
const atTop = () =>
  [...document.querySelectorAll(MAIN)].every((pane) => pane.scrollTop <= 0);
/** How much a view's header gives what's under it as it slims, in the page's pixels; none where it's a line already. */
const cutOf = (head: Element | null | undefined) =>
  head
    ? (head.querySelector(".zfull")!.getBoundingClientRect().height -
        head.getBoundingClientRect().height) /
      zoomOf()
    : 0;

/** The slide under way: its animations, the bars', the page's and the find bar's. */
let moves: Animation[] = [];

/** Each pane a fold holds at its foot, and the room it was given there, its own or the page's: let go as a slide ends. */
const held: { box: Element; back: number; room: HTMLElement; pad: string }[] =
  [];
const letGo = () => {
  for (const { room, pad } of held.splice(0)) {
    room.style.paddingBottom = pad;
  }
};

/**
 * Folds the bars away (`on`) or brings them back (ADR-120), on the compositor: the bars, the page and the find bar move by a
 * transform, and the page is laid out once, at one end, never each frame. Folding, the layout is set at once and they slide up from
 * where they stood; coming back, they slide down over the folded layout, then it is set. A pane near its foot, which the taller page
 * would scroll back at once (folded by its key: a scroll never folds them there), is held where it stood and scrolls back with the
 * slide. With less motion asked for, at once. The view's header is cut to its line meanwhile (headTo), what's under it sliding that much
 * further, and is whole again only as they come back at the pane's top.
 */
export function slide(on: boolean) {
  const root = document.documentElement;
  // Whole on one end of the slide: as it folds, unless it was slim already; as it comes back, at the pane's top
  const whole = on
    ? root.dataset.zen === undefined || root.dataset.zen === "back"
    : atTop();
  // How far the bars and the page slide: the bars' height (topbar.css)
  const BARS =
    document.querySelector<HTMLElement>(".topbar")?.offsetHeight ?? 0;
  const rest = whole && !on ? undefined : "slim";
  const was = root.classList.contains("zen");
  const moved = [
    ...document.querySelectorAll<HTMLElement>(".topbar, .topbar + main, .fd"),
  ];
  const main = moved.find((el) => el.localName === "main");
  // Where they stand over the folded layout: 0 away, BARS shown, or where a slide cut short left them
  const at =
    was && main ? new DOMMatrix(getComputedStyle(main).transform).m42 : BARS;
  for (const m of moves) {
    m.cancel();
  }
  const to = on ? 0 : BARS;
  if (!main || at === to || still()) {
    root.classList.toggle("zen", on);
    headTo(rest);
    letGo();
    sliding.value = undefined;
    return;
  }
  // Folding from shown: where each scrolled box stood before the layout changed, so one the taller page scrolled back is held there
  const fresh: typeof held = [];
  if (was) {
    headTo(rest ?? "back");
  } else {
    const tops = [document.scrollingElement!, ...main.querySelectorAll("*")]
      .filter((box) => box.scrollTop > 0)
      .map((box) => [box, box.scrollTop] as const);
    root.classList.add("zen");
    headTo("slim");
    for (const [box, top] of tops) {
      const now = box.scrollTop;
      if (top - now > 0.5) {
        const room =
          box === document.scrollingElement
            ? main.parentElement!
            : (box as HTMLElement);
        const pad = room.style.paddingBottom;
        room.style.paddingBottom = `calc(${getComputedStyle(room).paddingBottom} + ${top - now}px)`;
        box.scrollTop = top;
        fresh.push({ box, back: box.scrollTop - now, room, pad });
      }
    }
    held.push(...fresh);
  }
  // What's under a slim header goes as much further as the header was cut by
  const head = main.querySelector(".zhead");
  const under = head?.nextElementSibling as HTMLElement | null | undefined;
  const cut = whole && under ? cutOf(head) : 0;
  // The motion tokens', a slide cut short taking its share of the time
  const motion = motionOf();
  motion.duration *= Math.abs(to - at) / BARS;
  const go = (el: HTMLElement, by: number) =>
    el.animate(
      [
        { transform: `translateY(${(at / BARS) * by}px)` },
        { transform: `translateY(${(to / BARS) * by}px)` },
      ],
      motion
    );
  const mine = moved.map((el) => go(el, BARS));
  if (cut) {
    mine.push(go(under!, cut));
  }
  moves = mine;
  // Said in the same task, so what moves with it starts with it
  sliding.value = {
    page: cut ? [main, under!] : [main],
    from: (at / BARS) * (BARS + cut),
    to: (to / BARS) * (BARS + cut),
    ms: motion.duration,
    easing: motion.easing,
  };
  // A held pane scrolls back as the page slides up, so what it shows stays put; what you scroll meanwhile is yours. Cut short, it
  // stays where it got to, its room kept till the next slide ends
  let done = 0;
  // What the browser rounded off a scroll so far, taken with the next one
  const owed = fresh.map(() => 0);
  const hold = () => {
    if (moves !== mine) {
      return;
    }
    const p = mine[0]!.effect?.getComputedTiming().progress ?? 1;
    for (const [i, { box, back }] of fresh.entries()) {
      const by = back * (p - done) + owed[i]!;
      const from = box.scrollTop;
      box.scrollTop -= by;
      owed[i] = by - (from - box.scrollTop);
    }
    done = p;
    requestAnimationFrame(hold);
  };
  if (fresh.length) {
    requestAnimationFrame(hold);
  }
  mine[0]!.onfinish = () => {
    root.classList.toggle("zen", on);
    if (!on) {
      headTo(rest);
    }
    for (const m of mine) {
      m.cancel();
    }
    moves = [];
    letGo();
    sliding.value = undefined;
    // Scrolled on to the top while they came back
    if (!on && rest && atTop()) {
      headBack();
    }
  };
}

/** The view's header alone, whole again at its pane's top: what's under it slides down as far as it needs, as with the bars (slide). */
function headBack() {
  const head = document.querySelector(".zhead");
  const under = head?.nextElementSibling as HTMLElement | null | undefined;
  for (const m of moves) {
    m.cancel();
  }
  headTo("back");
  const cut = under ? cutOf(head) : 0;
  if (still() || cut <= 0) {
    return headTo(undefined);
  }
  const motion = motionOf();
  const move = under!.animate(
    [{ transform: "none" }, { transform: `translateY(${cut}px)` }],
    motion
  );
  moves = [move];
  sliding.value = {
    page: [under!],
    from: 0,
    to: cut,
    ms: motion.duration,
    easing: motion.easing,
  };
  move.onfinish = () => {
    headTo(undefined);
    move.cancel();
    moves = [];
    sliding.value = undefined;
  };
}

/** Another page, or another change on it: with its bars, its header whole, whatever the one before had scrolled to. */
export function settle() {
  if (zen.value) {
    zen.value = false;
  } else {
    headTo(undefined);
  }
}

/** How long after a wheel, a key, a touch or a drag a scroll still counts as yours, a smooth scroll's length. */
const LATE = 800;

/** The keys that scroll a pane, the app's and the browser's own; what they scroll is scrolled by hand. */
const SCROLLS = [
  ...KEYS.scrollUp,
  ...KEYS.pageUp,
  "PageUp",
  "Home",
  ...KEYS.scrollDown,
  ...KEYS.pageDown,
  "PageDown",
  "End",
];
const UPS = SCROLLS.slice(0, SCROLLS.indexOf("Home") + 1);

/** How long a header brought back stays once the pointer or the keys leave it, so a slip off its edge doesn't close it. */
const LINGER = 200;

/** How long the pointer rests on a slim header out of zen before it opens: one on its way to the bars over it goes past. */
const PASS = 120;

/** How long the bars take to slide, with a margin: the token's 250 ms. */
const SLIDE = 400;

/**
 * Auto zen on the page: each scroll of a main area through zenStep. The pointer at the window's top edge, the focus moving into the
 * bars, or a scroll up at a pane's top brings them back too. A slim header comes back whole over what you read while the pointer or the
 * keys' focus is in it, and slims again once they leave (ADR-135). Gives the way to stop it.
 */
export function watchZen() {
  const root = document.documentElement;
  const runs = new WeakMap<Element, Run>();
  let input = Number.NEGATIVE_INFINITY;
  let hand = Number.NEGATIVE_INFINITY;
  // A press or a key of another kind: what scrolls from now on is its doing, however short after a wheel
  const user = () => (
    (input = performance.now()),
    (hand = Number.NEGATIVE_INFINITY)
  );
  const mine = () => void (input = hand = performance.now());
  // While the bars slide, a pane near its foot scrolls back with them (slide), and the page's height changes at one end: no turn then
  let still = 0;
  const unsee = zen.subscribe(() => void (still = performance.now() + SLIDE));
  // Each main area's place kept as it scrolls; one never scrolled is at its top, where every one starts
  const scroll = (e: Event) => {
    const el = e.target;
    if (!(el instanceof Element) || !el.matches(MAIN)) {
      return;
    }
    const now = performance.now();
    const r = zenStep(
      zen.value,
      runs.get(el) ?? { top: 0, run: 0 },
      el.scrollTop,
      {
        user: now - input < LATE && now >= still,
        hand: now - hand < LATE && now >= still,
        typing: takesText(document.activeElement),
        height: el.scrollHeight,
      }
    );
    runs.set(el, r.at);
    if (r.zen && !zen.value) {
      // Only where more is left to scroll than the fold gives the pane: else the taller page would scroll it back up, one that then fits
      // whole all the way to its top, and the bars would come and go under your hand
      const tall = (css: string) =>
        document.querySelector<HTMLElement>(css)?.offsetHeight ?? 0;
      const gives = tall(".topbar") + (root.dataset.zen ? 0 : tall(".zhead"));
      zen.value = el.scrollHeight - el.clientHeight - el.scrollTop > gives;
    } else if (zen.value !== r.zen) {
      zen.value = r.zen;
    } else if (el.scrollTop <= 0) {
      back(now - hand < LATE && now >= still);
    }
  };
  /** The frame whole again at the pane's top: the bars, or, with them there, the header alone. */
  const back = (by: boolean) => {
    if (!by || !atTop()) {
      return;
    }
    if (zen.value) {
      zen.value = false;
    } else if (root.dataset.zen === "slim" && !moves.length) {
      headBack();
    }
  };
  // A pane at its top scrolls no further up, and tells of no scroll: the wheel, the key or the finger that asks for more brings the
  // frame back
  const more = (at: EventTarget | null) => {
    const inner = at instanceof Element ? at : null;
    for (let x = inner; x && !x.matches(MAIN); x = x.parentElement) {
      if (x.scrollTop > 0) {
        return;
      }
    }
    back(!inner || inner === document.body || !!inner.closest(MAIN));
  };
  const wheel = (e: WheelEvent) => {
    mine();
    if (e.deltaY < 0) {
      more(e.target);
    }
  };
  const key = (e: KeyboardEvent) => {
    if (
      SCROLLS.some((c) => matches(e, c)) &&
      !takesText(e.target) &&
      !document.querySelector(".scrim")
    ) {
      mine();
      if (UPS.some((c) => matches(e, c))) {
        more(document.body);
      }
    } else {
      user();
    }
  };
  let from = 0;
  const touch = (e: TouchEvent) => {
    const y = e.touches[0]?.clientY ?? 0;
    if (e.type === "touchstart") {
      from = y;
    } else {
      mine();
      if (y - from > UP) {
        more(e.target);
      }
    }
  };
  // The pointer or the focus at `el`: in a slim header it opens, the keys' at once; out of it, it closes a moment later, unless a menu
  // it opened is up or the keys are still in it
  let leaving: ReturnType<typeof setTimeout> | undefined;
  let coming: ReturnType<typeof setTimeout> | undefined;
  const peek = (el: EventTarget | null, keys = false) => {
    const head = root.dataset.zen;
    const at = el instanceof Element && !!el.closest(".zhead");
    if (at) {
      clearTimeout(leaving);
      leaving = undefined;
      if (head === "slim") {
        coming ??= setTimeout(
          () => {
            coming = undefined;
            if (root.dataset.zen === "slim") {
              headTo("peek");
            }
          },
          keys || zen.value ? 0 : PASS
        );
      }
      return;
    }
    clearTimeout(coming);
    coming = undefined;
    if (head === "peek") {
      leaving ??= setTimeout(() => {
        leaving = undefined;
        if (
          root.dataset.zen === "peek" &&
          !document.querySelector(
            `.zhead .menu, .kb .zhead :focus, .zhead ${TEXT}:focus`
          )
        ) {
          headTo("slim");
        }
      }, LINGER);
    }
  };
  const move = (e: PointerEvent) => {
    if (e.buttons) {
      mine();
    } else {
      peek(e.target);
    }
    if (zen.value && e.clientY <= 4) {
      zen.value = false;
    }
  };
  // A menu of the header closed by a key takes the focus with it, and nothing tells of that: looked at once it's gone
  const keyed = () => {
    if (root.dataset.zen === "peek") {
      requestAnimationFrame(() => {
        const head = document.querySelector(".zhead");
        if (
          !head?.contains(document.activeElement) &&
          !head?.matches(":hover")
        ) {
          peek(null);
        }
      });
    }
  };
  const left = () => peek(null);
  root.addEventListener("pointerleave", left);
  const stop = new AbortController();
  const opts = { capture: true, passive: true, signal: stop.signal };
  document.addEventListener("scroll", scroll, opts);
  document.addEventListener("wheel", wheel, opts);
  document.addEventListener("keydown", key, opts);
  document.addEventListener("keyup", keyed, opts);
  document.addEventListener("pointerdown", user, opts);
  document.addEventListener("touchstart", touch, opts);
  document.addEventListener("touchmove", touch, opts);
  document.addEventListener("pointermove", move, opts);
  // Tab into the bars brings them back, so a focused control is never out of sight
  document.addEventListener(
    "focusin",
    (e) => {
      if (zen.value && (e.target as Element).closest?.(".topbar")) {
        zen.value = false;
      } else if (
        root.classList.contains("kb") ||
        (e.target as Element).matches?.(TEXT)
      ) {
        peek(e.target, true);
      }
    },
    opts
  );
  return () => (
    stop.abort(),
    root.removeEventListener("pointerleave", left),
    clearTimeout(leaving),
    clearTimeout(coming),
    unsee()
  );
}
