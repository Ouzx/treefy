import { signal } from "@preact/signals";

import { takesText } from "../../shared/keys";
import { sliding } from "../../shared/scroll";

/** How far a run down a page's main area goes before auto zen folds the bars away, and a run up before it brings them back, in pixels. */
export const DOWN = 48;
export const UP = 12;

/** Where a main area last stood, and how far it moved since the way last turned: down positive, up negative. */
export interface Run {
  top: number;
  run: number;
}

/**
 * Auto zen's rule (ADR-120): a page's main area scrolled to `top`, from where it last stood (`last`), gives whether the bars are
 * folded away. At the top they show, however it got there. Otherwise only a scroll an input made (`user`) turns them, and never
 * while a field takes what you type: a run of DOWN down folds them, a run of UP up brings them back.
 */
export function zenStep(
  zen: boolean,
  last: Run,
  top: number,
  { user, typing }: { user: boolean; typing: boolean }
): { zen: boolean; at: Run } {
  const dy = top - last.top;
  const run =
    dy === 0
      ? last.run
      : Math.sign(dy) === Math.sign(last.run)
        ? last.run + dy
        : dy;
  const at = { top, run };
  if (top <= 0) {
    return { zen: false, at };
  }
  if (!user || typing) {
    return { zen, at };
  }
  return { zen: run >= DOWN ? true : run <= -UP ? false : zen, at };
}

/** The top bar and the tabs folded away: by its key, the box, or auto zen; never kept past a reload. */
export const zen = signal(false);

/** A CSS time, as a motion token writes it, in milliseconds: read by hand, as Firefox has no CSS Typed OM for a snapshot page. */
export const msOf = (v: string) =>
  Number(v.trim().replace(/m?s$/, "")) * (v.trim().endsWith("ms") ? 1 : 1000);

/** The bars' height, --top's own (topbar.css): how far they and the page slide. */
const BARS = 101;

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
 * would scroll back at once, is held where it stood and scrolls back with the slide. With less motion asked for, at once.
 */
export function slide(on: boolean) {
  const root = document.documentElement;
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
  if (
    !main ||
    at === to ||
    matchMedia("(prefers-reduced-motion: reduce)").matches
  ) {
    root.classList.toggle("zen", on);
    letGo();
    sliding.value = undefined;
    return;
  }
  // Folding from shown: where each scrolled box stood before the layout changed, so one the taller page scrolled back is held there
  const fresh: typeof held = [];
  if (!was) {
    const tops = [document.scrollingElement!, ...main.querySelectorAll("*")]
      .filter((box) => box.scrollTop > 0)
      .map((box) => [box, box.scrollTop] as const);
    root.classList.add("zen");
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
  // The motion tokens', a slide cut short taking its share of the time
  const css = getComputedStyle(root);
  const time = msOf(css.getPropertyValue("--duration-fast"));
  const motion = {
    duration: (time * Math.abs(to - at)) / BARS,
    easing: css.getPropertyValue("--ease-smooth-out"),
  };
  const mine = moved.map((el) =>
    el.animate(
      [
        { transform: `translateY(${at}px)` },
        { transform: `translateY(${to}px)` },
      ],
      { ...motion, fill: "forwards" }
    )
  );
  moves = mine;
  // Said in the same task, so what moves with it starts with it
  sliding.value = {
    page: main,
    from: at,
    to,
    ms: motion.duration,
    easing: motion.easing,
  };
  // A held pane scrolls back as the page slides up, so what it shows stays put; what you scroll meanwhile is yours. Cut short, it
  // stays where it got to, its room kept till the next slide ends
  let done = 0;
  const hold = () => {
    if (moves !== mine) {
      return;
    }
    const p = mine[0]!.effect?.getComputedTiming().progress ?? 1;
    for (const { box, back } of fresh) {
      box.scrollTop -= back * (p - done);
    }
    done = p;
    requestAnimationFrame(hold);
  };
  if (fresh.length) {
    requestAnimationFrame(hold);
  }
  mine[0]!.onfinish = () => {
    root.classList.toggle("zen", on);
    for (const m of mine) {
      m.cancel();
    }
    moves = [];
    letGo();
    sliding.value = undefined;
  };
}

/** A page's main scrolling area, what you read: Review's and Diff's cards, the Wizard's, a file in Files, a doc in Docs. */
const MAIN = ".chgpane, .vbody, .wmain, .docpanel";

/** How long after a wheel, a key, a touch or a drag a scroll still counts as yours, a smooth scroll's length. */
const LATE = 800;

/** How long the bars take to slide, with a margin: the token's 250 ms. */
const SLIDE = 400;

/**
 * Auto zen on the page, while `on()` (its setting): each scroll of a main area through zenStep. Either way, the pointer at the
 * window's top edge, or the focus moving into the bars, brings them back. Gives the way to stop it.
 */
export function watchZen(on: () => boolean) {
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
    const r = zenStep(
      zen.value,
      runs.get(el) ?? { top: 0, run: 0 },
      el.scrollTop,
      {
        user: performance.now() - input < LATE && performance.now() >= still,
        typing: takesText(document.activeElement),
      }
    );
    runs.set(el, r.at);
    if (on()) {
      zen.value = r.zen;
    }
  };
  const move = (e: PointerEvent) => {
    if (e.buttons) {
      user();
    }
    if (zen.value && e.clientY <= 4) {
      zen.value = false;
    }
  };
  const stop = new AbortController();
  const opts = { capture: true, passive: true, signal: stop.signal };
  document.addEventListener("scroll", scroll, opts);
  for (const t of ["wheel", "touchmove", "keydown", "pointerdown"]) {
    document.addEventListener(t, user, opts);
  }
  document.addEventListener("pointermove", move, opts);
  // Tab into the bars brings them back, so a focused control is never out of sight
  document.addEventListener(
    "focusin",
    (e) => {
      if (zen.value && (e.target as Element).closest?.(".topbar")) {
        zen.value = false;
      }
    },
    opts
  );
  return () => (stop.abort(), unsee());
}
