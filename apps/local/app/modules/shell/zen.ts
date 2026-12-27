import { signal } from "@preact/signals";

import { placed } from "../../shared/camera";
import { PANES } from "../../shared/nav";
import { sliding } from "../../shared/scroll";
import { still } from "../../shared/still";
import { settings } from "../../store";

/**
 * Zen: the top bar and the tabs folded away. A switch, turned by its key, the box or its own tab, and nothing else turns it: no scroll,
 * no pointer, no other page. It's off as the app opens, or on, as the settings say (Start in zen); never on a phone, which has no key to leave it by.
 */
export const zen = signal(
  typeof matchMedia === "function" &&
    settings.value.zen &&
    matchMedia("(any-pointer: fine)").matches
);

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
  const bars = document.querySelector<HTMLElement>(".topbar");
  // How far the bars and the page slide: the bars' height but for what zen leaves of them (topbar.css)
  const BARS =
    (bars?.offsetHeight ?? 0) -
    Number(getComputedStyle(root).getPropertyValue("--slim").replace("px", ""));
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
  // Away, the keys' focus never goes into them
  for (const row of bars?.querySelectorAll(":scope > :is(.bar, .tabs)") ?? []) {
    row.toggleAttribute("inert", on);
  }
  if (!main || at === to || still()) {
    root.classList.toggle("zen", on);
    letGo();
    sliding.value = undefined;
    return;
  }
  // Folding from shown: where each scrolled box stood before the layout changed, so one the taller page scrolled back is held there
  const fresh: typeof held = [];
  if (!was) {
    const tops = [...document.querySelectorAll(`.pane, ${PANES.join(",")}`)]
      .map((box) => [box, box.scrollTop] as const)
      .filter(([, top]) => top > 0);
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
        placed(box);
        fresh.push({ box, back: box.scrollTop - now, room, pad });
      }
    }
    held.push(...fresh);
  }
  // The motion tokens', a slide cut short taking its share of the time
  const motion = motionOf();
  motion.duration *= Math.abs(to - at) / BARS;
  const mine = moved.map((el) =>
    el.animate(
      [
        { transform: `translateY(${at}px)` },
        { transform: `translateY(${to}px)` },
      ],
      motion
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
      placed(box);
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
