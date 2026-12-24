import { signal } from "@preact/signals";

import { takesText } from "../../shared/keys";
import { sliding } from "../../shared/scroll";
import { zoomOf } from "../../shared/util";

/** How far a run down a page's main area goes before auto zen folds the bars away, and a run up before it brings them back, in pixels. */
export const DOWN = 48;
export const UP = 12;

/** Where a main area last stood, how far it moved since the way last turned, down positive, up negative, and how tall its page was. */
export interface Run {
  top: number;
  run: number;
  height?: number;
}

/**
 * Auto zen's rule (ADR-120): a page's main area scrolled to `top`, from where it last stood (`last`), gives whether the bars are
 * folded away. At the top they show, however it got there. Otherwise only a scroll an input made (`user`) turns them, and never
 * while a field takes what you type: a run of DOWN down folds them, a run of UP up brings them back. A pane moved by as much as its
 * page's `height` changed is the browser holding your place as cards above it are measured: no scroll of yours.
 */
export function zenStep(
  zen: boolean,
  last: Run,
  top: number,
  { user, typing, height }: { user: boolean; typing: boolean; height?: number }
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
  if (top <= 0) {
    return { zen: false, at };
  }
  if (!user || typing || held) {
    return { zen, at };
  }
  return { zen: run >= DOWN ? true : run <= -UP ? false : zen, at };
}

/** The top bar and the tabs folded away: by its key, the box, or auto zen; never kept past a reload. */
export const zen = signal(false);

/** A CSS time, as a motion token writes it, in milliseconds: read by hand, as Firefox has no CSS Typed OM for a snapshot page. */
export const msOf = (v: string) =>
  Number(v.trim().replace(/m?s$/, "")) * (v.trim().endsWith("ms") ? 1 : 1000);

/** The motion tokens the bars slide by. */
const motionOf = () => {
  const css = getComputedStyle(document.documentElement);
  return {
    duration: msOf(css.getPropertyValue("--duration-fast")),
    easing: css.getPropertyValue("--ease-smooth-out"),
  };
};
const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * A view's header when slim, in zen (ADR-135) or with Squeeze more (ADR-141), the root's data-zen, which modules/review/zen-head.css
 * reads: `slim`, its one line; `peek`, the whole header laid over what you read, under the pointer or the keys; `back`, the same as
 * the bars come back.
 */
type Head = "slim" | "peek" | "back";
/** The bars held over what a pane shows, which a head moves: a pane's own, and each card's. */
const HELD = ".phead, .chg > .ch";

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
  const z = zoomOf();
  const moved = bars
    .map(({ el, top, was }) => ({ el, by: (was - top()) / z }))
    .filter(({ by }) => Math.abs(by) > 0.5);
  const motion = motionOf();
  for (const { el, by } of moved) {
    el.animate([{ transform: `translateY(${by}px)` }, {}], motion);
  }
}

/**
 * With Squeeze more, whether you scrolled back up and the view's header is whole for it, till you scroll down again (ADR-149): what
 * was `risen`, turned as auto zen turns the bars, by a run of yours of UP up or DOWN down.
 */
export const riseStep = (
  risen: boolean,
  { top, run }: Run,
  { user, typing }: { user: boolean; typing: boolean }
) =>
  !user || typing
    ? risen
    : run <= -UP || (run < 0 && top <= 0)
      ? true
      : run >= DOWN
        ? false
        : risen;
let risen = false;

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
 * would scroll back at once, is held where it stood and scrolls back with the slide. With less motion asked for, at once. The view's
 * header is cut to its line meanwhile (headTo), what's under it sliding that much further; with `squeeze`, it's a line already.
 */
export function slide(on: boolean, squeeze: boolean) {
  const root = document.documentElement;
  // Whole as you scrolled up, a squeezed header goes and comes as one that isn't
  const squeezed = squeeze && !risen;
  if (on) {
    risen = false;
  }
  // How far the bars and the page slide: the bars' height (topbar.css)
  const BARS =
    document.querySelector<HTMLElement>(".topbar")?.offsetHeight ?? 0;
  const rest = on || squeezed ? "slim" : undefined;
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
  const cut =
    !squeezed && head && under
      ? (head.querySelector(".zfull")!.getBoundingClientRect().height -
          head.getBoundingClientRect().height) /
        zoomOf()
      : 0;
  // The motion tokens', a slide cut short taking its share of the time
  const motion = motionOf();
  motion.duration *= Math.abs(to - at) / BARS;
  const go = (el: HTMLElement, by: number) =>
    el.animate(
      [
        { transform: `translateY(${(at / BARS) * by}px)` },
        { transform: `translateY(${(to / BARS) * by}px)` },
      ],
      { ...motion, fill: "forwards" }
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
  };
}

/**
 * The view's header alone, whole (`up`) or its slim line again, with Squeeze more: what's under it slides down as far as it needs, and
 * back, as with the bars (slide). Whether there's one.
 */
function rise(up: boolean) {
  const head = document.querySelector(".zhead");
  const under = head?.nextElementSibling as HTMLElement | null | undefined;
  if (!head || !under) {
    return false;
  }
  risen = up;
  for (const m of moves) {
    m.cancel();
  }
  headTo(up ? "back" : "slim");
  const cut =
    (head.querySelector(".zfull")!.getBoundingClientRect().height -
      head.getBoundingClientRect().height) /
    zoomOf();
  if (still() || cut <= 0) {
    headTo(up ? undefined : "slim");
    return true;
  }
  const motion = motionOf();
  const [from, to] = up ? [0, cut] : [cut, 0];
  const move = under.animate(
    [
      { transform: `translateY(${from}px)` },
      { transform: `translateY(${to}px)` },
    ],
    { ...motion, fill: "forwards" }
  );
  moves = [move];
  sliding.value = {
    page: [under],
    from,
    to,
    ms: motion.duration,
    easing: motion.easing,
  };
  move.onfinish = () => {
    if (up) {
      headTo(undefined);
    }
    move.cancel();
    moves = [];
    sliding.value = undefined;
  };
  return true;
}

/** A new page, or the setting turned: a squeezed header starts slim, whatever the page before had scrolled to. */
export function settle(squeeze: boolean) {
  if (risen) {
    risen = false;
    if (squeeze && !zen.value) {
      headTo("slim");
    }
  }
}

/** A page's main scrolling area, what you read: Review's and Diff's cards, the Wizard's, a file in Files, a doc in Docs. */
const MAIN = ".chgpane, .vbody, .wmain, .docpanel, .qu-main";

/** How long after a wheel, a key, a touch or a drag a scroll still counts as yours, a smooth scroll's length. */
const LATE = 800;

/** How long a header brought back stays once the pointer or the keys leave it, so a slip off its edge doesn't close it. */
const LINGER = 200;

/** How long the pointer rests on a slim header out of zen before it opens: one on its way to the bars over it goes past. */
const PASS = 120;

/** How near a pane's foot a header stays whole, in pixels: more than any gives back as it slims. */
const FOOT = 160;

/** How long the bars take to slide, with a margin: the token's 250 ms. */
const SLIDE = 400;

/**
 * Auto zen on the page, while `on()` (its setting): each scroll of a main area through zenStep. Either way, the pointer at the
 * window's top edge, or the focus moving into the bars, brings them back. A slim header, in zen or out, comes back whole over what you
 * read while the pointer or the keys' focus is in it, and slims again once they leave (ADR-135). With Squeeze more, a scroll up brings
 * it back whole too, room made for it, till a scroll down (ADR-149). Gives the way to stop it.
 */
export function watchZen(on: () => boolean) {
  const root = document.documentElement;
  const runs = new WeakMap<Element, Run>();
  let input = Number.NEGATIVE_INFINITY;
  const user = () => void (input = performance.now());
  // While the bars slide, a pane near its foot scrolls back with them (slide), and the page's height changes at one end: no turn then
  let still = 0;
  const unsee = zen.subscribe(() => void (still = performance.now() + SLIDE));
  // Each main area's place kept as it scrolls, the setting on or off; one never scrolled is at its top, where every one starts
  const scroll = (e: Event) => {
    const el = e.target;
    if (!(el instanceof Element) || !el.matches(MAIN)) {
      return;
    }
    const by = {
      user: performance.now() - input < LATE && performance.now() >= still,
      typing: takesText(document.activeElement),
    };
    const r = zenStep(
      zen.value,
      runs.get(el) ?? { top: 0, run: 0 },
      el.scrollTop,
      { ...by, height: el.scrollHeight }
    );
    runs.set(el, r.at);
    const up = root.classList.contains("squeeze") && riseStep(risen, r.at, by);
    if (on() && zen.value !== r.zen) {
      // Coming back, a squeezed header comes whole with the bars
      if (!r.zen) {
        risen = up;
      }
      zen.value = r.zen;
    } else if (
      up !== risen &&
      !zen.value &&
      // Near the pane's foot, the room a slim header gives back would scroll it: it stays whole there
      (up || el.scrollHeight - el.clientHeight - el.scrollTop > FOOT) &&
      rise(up)
    ) {
      still = performance.now() + SLIDE;
    }
  };
  // The pointer or the focus at `el`: in what `opens` a slim header, it opens, the keys' at once; out of it and the panes' bars, it
  // closes a moment later, unless a menu it opened is up or the keys are still in it. A pane's bar in sight at its pane's top opens it
  // for the keys alone: it would move from under the pointer
  let leaving: ReturnType<typeof setTimeout> | undefined;
  let coming: ReturnType<typeof setTimeout> | undefined;
  const peek = (el: EventTarget | null, keys = false) => {
    const { zen: head } = root.dataset;
    const at = el instanceof Element ? el.closest(".zhead, .phead") : null;
    if (at) {
      clearTimeout(leaving);
      leaving = undefined;
    }
    if (head === "slim" && at && (keys || at.matches(".zhead"))) {
      coming ??= setTimeout(
        () => {
          coming = undefined;
          if (root.dataset.zen === "slim") {
            headTo("peek");
          }
        },
        keys || zen.value ? 0 : PASS
      );
      return;
    }
    clearTimeout(coming);
    coming = undefined;
    if (!at && head === "peek") {
      leaving ??= setTimeout(() => {
        leaving = undefined;
        if (
          root.dataset.zen === "peek" &&
          !document.querySelector(
            ":is(.zhead, .phead) .menu, .kb :is(.zhead, .phead) :focus"
          )
        ) {
          headTo("slim");
        }
      }, LINGER);
    }
  };
  const move = (e: PointerEvent) => {
    if (e.buttons) {
      user();
    } else {
      peek(e.target);
    }
    if (zen.value && e.clientY <= 4) {
      zen.value = false;
    }
  };
  const left = () => peek(null);
  // Tab may land in a pane's bar out of sight over its pane, and the browser would scroll the code to show it: the header is back
  // as the focus moves, and away again before a frame is drawn if it went elsewhere
  let tabbing = false;
  const landed = () => {
    if (tabbing && root.dataset.zen === "peek") {
      root.dataset.zen = "slim";
    }
    tabbing = false;
  };
  const tab = (e: KeyboardEvent) => {
    if (e.key === "Tab" && root.dataset.zen === "slim") {
      root.dataset.zen = "peek";
      tabbing = true;
      setTimeout(landed, 0);
    }
  };
  root.addEventListener("pointerleave", left);
  const stop = new AbortController();
  const opts = { capture: true, passive: true, signal: stop.signal };
  document.addEventListener("scroll", scroll, opts);
  for (const t of ["wheel", "touchmove", "keydown", "pointerdown"]) {
    document.addEventListener(t, user, opts);
  }
  document.addEventListener("pointermove", move, opts);
  document.addEventListener("keydown", tab, opts);
  // Tab into the bars brings them back, so a focused control is never out of sight
  document.addEventListener(
    "focusin",
    (e) => {
      landed();
      if (zen.value && (e.target as Element).closest?.(".topbar")) {
        zen.value = false;
      } else if (root.classList.contains("kb")) {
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
