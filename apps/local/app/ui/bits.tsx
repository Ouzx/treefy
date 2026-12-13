import type { Span } from "@treefy/core";
import { Fragment } from "preact";
import type { ComponentChildren, JSX, RefObject } from "preact";
import {
  useEffect,
  useId,
  useLayoutEffect,
  useRef,
  useState,
} from "preact/hooks";

import {
  caps,
  inField,
  isMac,
  keyed,
  KEYS,
  stepTo,
  takesText,
  which,
} from "../lib/keys";
import type { Action } from "../lib/keys";
import { layers } from "../lib/layers";
import type { Layer } from "../lib/layers";
import { aim, hue, inView, zoomOf } from "../lib/util";
import type { Call, Entry } from "../types";
import { Ask, Branch, Check, Commit, Tilde, Worktree, X } from "./icons";

export const Badge = ({
  tone,
  children,
  title,
}: {
  tone?: string;
  children: ComponentChildren;
  title?: string;
}) => (
  <span class={`badge ${tone ?? ""}`} title={title}>
    {children}
  </span>
);

/** Your agent's doubt, where it was unsure as it worked: its mark's glyph, beside the calls' ✓ ? ✗. */
export const DOUBT = "~";

/** What your agent's mark says, in words, and its shade's class: a pre-review's call, or a doubt. */
export const CALL_WORDS: Record<
  Call | typeof DOUBT,
  [words: string, cls: string]
> = {
  "✗": ["wrong", "x"],
  "?": ["worth a look", "q"],
  "✓": ["fine to skim", "ok"],
  [DOUBT]: ["unsure here", "dq"],
};

const GLYPHS = { "✗": X, "?": Ask, "✓": Check, [DOUBT]: Tilde };
/** What a mark says, drawn: ✓ ? ✗ or a doubt's ~, in strokes the mark's CSS makes bold, so they read at its small size. */
export function CallGlyph({ call }: { call: Call | typeof DOUBT }) {
  const G = GLYPHS[call];
  return <G size={12} />;
}

/**
 * Your agent's mark: a pre-review's call, ✗, ? or ✓, or a doubt, ~; a dashed square with the agent's spark on it, all of it in your
 * agent's color, the call told by its glyph (CallGlyph) and a shade, never your round check, and its tooltip says whose it is. A mark
 * that opens what it says is a CallPop (ui/AgentCall.tsx).
 */
export function CallMark({
  call,
  title,
}: {
  call: Call | typeof DOUBT;
  title?: string;
}) {
  const say =
    title ??
    (call === DOUBT
      ? "Your agent's doubt"
      : `Your agent's call: ${CALL_WORDS[call][0]}`);
  return (
    <span
      class={`call ${CALL_WORDS[call][1]}`}
      role="img"
      title={say}
      aria-label={say}
    >
      <CallGlyph call={call} />
    </span>
  );
}

const MAC = isMac();

/**
 * Keys, drawn one way everywhere, as this OS labels them: an action's (or a row of actions') keys as caps, a chord's caps joined
 * (Ctrl K), its other keys after a quiet "or" (W S or ↑ ↓); or a chord given as written ("Tab", "Mod+K").
 */
export function Keys({ k, chord }: { k?: Action | Action[]; chord?: string }) {
  const acts = k === undefined ? [] : Array.isArray(k) ? k : [k];
  const alts: string[][] = chord
    ? [[chord]]
    : Array.from(
        { length: Math.max(...acts.map((a) => KEYS[a].length)) },
        (_, i) => acts.flatMap((a) => KEYS[a][i] ?? [])
      ).filter((x) => x.length);
  return (
    <span class="kbds">
      {alts.map((chords, i) => (
        <Fragment key={i}>
          {i > 0 && <span class="kor">or</span>}
          {chords.map((c) => (
            <span class="kchord" key={c}>
              {caps(c, MAC).map((cap) => (
                <kbd key={cap}>{cap}</kbd>
              ))}
            </span>
          ))}
        </Fragment>
      ))}
    </span>
  );
}

/** A sentence with keys in it, written [[action]]: its words, each key drawn as caps. */
export const Keyed = ({ text }: { text: string }) => (
  <>
    {keyed(text).map((p, i) =>
      typeof p === "string" ? p : <Keys key={i} k={p.key} />
    )}
  </>
);

/** A control's tooltip, with its key: the words, and the actions whose keys it draws (ui/bits.tsx#Tip). */
export const tip = (words: string, ...keys: Action[]) => ({
  "data-tip": words,
  ...(keys.length && {
    "data-keys": keys.join(","),
    "aria-keyshortcuts": keys
      .flatMap((a) =>
        KEYS[a].map((c) => c.replace("Mod", MAC ? "Meta" : "Control"))
      )
      .join(" "),
  }),
});

/** A key's control pressed, as a click would: the first one shown under `root` whose tip names the action; whether there was one. */
export function pressKey(a: Action, root?: ParentNode | null) {
  const el = [
    ...(root?.querySelectorAll<HTMLElement>("[data-keys]") ?? []),
  ].find(
    (x) =>
      x.dataset.keys!.split(",").includes(a) &&
      !(x as HTMLButtonElement).disabled &&
      x.getClientRects().length > 0
  );
  el?.click();
  return !!el;
}

/** The tooltip of whatever the pointer rests on, or the keyboard focuses, that has one: its words and its key, on glass. */
export function Tip() {
  const [at, setAt] = useState<{ el: HTMLElement; r: DOMRect }>();
  const [size, setSize] = useState({ w: 0, h: 0 });
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    let t = 0;
    let warm = 0;
    const show = (el: HTMLElement | null | undefined) => {
      clearTimeout(t);
      if (!el) {
        return setAt(undefined);
      }
      // Shown at once while one showed a moment ago, else once the pointer rests
      t = window.setTimeout(
        () => (
          (warm = Date.now()),
          setAt({ el, r: el.getBoundingClientRect() })
        ),
        Date.now() - warm < 600 ? 0 : 450
      );
    };
    const over = (e: Event) =>
      show((e.target as Element | null)?.closest?.<HTMLElement>("[data-tip]"));
    const focus = (e: FocusEvent) =>
      (e.target as Element).matches?.(":focus-visible") && over(e);
    const hide = () => (clearTimeout(t), setAt(undefined));
    addEventListener("pointerover", over, true);
    addEventListener("focusin", focus, true);
    addEventListener("focusout", hide, true);
    for (const ev of ["pointerdown", "keydown", "scroll", "blur"]) {
      addEventListener(ev, hide, true);
    }
    return () => {
      clearTimeout(t);
      removeEventListener("pointerover", over, true);
      removeEventListener("focusin", focus, true);
      removeEventListener("focusout", hide, true);
      for (const ev of ["pointerdown", "keydown", "scroll", "blur"]) {
        removeEventListener(ev, hide, true);
      }
    };
  }, []);
  useLayoutEffect(() => {
    const b = box.current;
    if (b && (b.offsetWidth !== size.w || b.offsetHeight !== size.h)) {
      setSize({ w: b.offsetWidth, h: b.offsetHeight });
    }
  });
  if (!at?.el.isConnected) {
    return null;
  }
  // In the page's own pixels, as the app's size zooms it: under the control, else over it, kept in the window
  const z = zoomOf();
  const r = {
    x: at.r.x / z,
    y: at.r.y / z,
    w: at.r.width / z,
    h: at.r.height / z,
  };
  const [vw, vh] = [innerWidth / z, innerHeight / z];
  const below = r.y + r.h + 8 + size.h <= vh - 8;
  const keys = at.el.dataset.keys?.split(",") as Action[] | undefined;
  return (
    <div
      ref={box}
      class="keytip"
      aria-hidden="true"
      style={{
        left: `${Math.max(8, Math.min(r.x + r.w / 2 - size.w / 2, vw - size.w - 8))}px`,
        top: `${below ? r.y + r.h + 8 : r.y - 8 - size.h}px`,
      }}
    >
      <span>{at.el.dataset.tip}</span>
      {keys && <Keys k={keys} />}
    </div>
  );
}

/** The app's layers, what floats over the page in the order it opened: Esc and a click outside act on the top one alone (lib/layers.ts). */
const LAYERS = layers();
if (typeof window !== "undefined") {
  addEventListener(
    "keydown",
    (e) => {
      if (e.key !== "Escape" || e.isComposing) {
        return;
      }
      // A native popover is on top of all, as it closes on any other press: the browser closes it, and nothing else does
      if (document.querySelector(":popover-open")) {
        return e.stopImmediatePropagation();
      }
      if (LAYERS.esc()) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    true
  );
  // A press outside what floats on top only closes it: its click never reaches what's under it. A popover a hover showed (.cpeek)
  // isn't one, and a press on a popover's own opener toggles it as before
  let shut = false;
  addEventListener(
    "pointerdown",
    (e) => {
      const t = e.target as Element;
      const pop = document.querySelector(":popover-open:not(.cpeek)");
      const off =
        !!pop &&
        !pop.contains(t) &&
        !t.closest?.(
          `[popovertarget="${pop.id}"], [aria-controls="${pop.id}"]`
        );
      shut = (LAYERS.outside(t) || off) && e.button === 0;
      if (shut) {
        e.preventDefault();
      }
    },
    true
  );
  addEventListener(
    "click",
    (e) => {
      if (shut) {
        shut = false;
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    },
    true
  );
}

/** Puts a layer on top, for what opens outside a component's life (a peek); the function returned takes it off. */
export const pushLayer = (l: Layer) => LAYERS.open(l);

/**
 * Puts what floats on the layers while `open`: Esc closes it when it's on top, and so does a press outside `ref`'s element (or
 * elements: a menu and its trigger), when given. Whatever opened later sits above it.
 */
export function useLayer(
  open: boolean,
  close: () => void,
  ref?: RefObject<Element | null> | RefObject<Element | null>[]
) {
  const c = useRef(close);
  c.current = close;
  // On the layers as it renders, and off as it goes, before anything else can press Esc: never one a frame late
  useLayoutEffect(() => {
    const refs = ref && (Array.isArray(ref) ? ref : [ref]);
    return open
      ? LAYERS.open({
          close: () => c.current(),
          holds:
            refs && ((t) => refs.some((r) => !!r.current?.contains(t as Node))),
        })
      : undefined;
  }, [open]);
}

/**
 * A dialog over the page, as every one in the app is: a scrim, its box, a header (an icon, its title, its tools, Esc), then its body;
 * a layer, so Esc and a press outside close it (useLayer), `onClose` saying how.
 */
export function Modal({
  title,
  icon,
  tools,
  cls = "",
  scrim = "",
  alert,
  onClose,
  children,
}: {
  title: ComponentChildren;
  icon?: ComponentChildren;
  /** What sits in its header before Esc: a version, a button. */
  tools?: ComponentChildren;
  cls?: string;
  scrim?: string;
  /** It asks before an action, as an alert dialog does. */
  alert?: boolean;
  onClose: () => void;
  children: ComponentChildren;
}) {
  const box = useRef<HTMLDivElement>(null);
  useLayer(true, onClose, box);
  // The top dialog moves as a page does: the number row its tabs, Q and E the tabs inside the one open (the legend's pages, the
  // tours), else its tabs; W and S down its controls, A and D along the row picked. Space and Enter press what's focused in it,
  // never what's under it. A field that takes text keeps every key; the arrows scroll the dialog (ui/Shell.tsx#Shell)
  useEffect(() => {
    const keys = (e: KeyboardEvent) => {
      const m = box.current;
      // The number row picks its tabs, as it picks the app's views under it: 1 the first
      const digit = /^Digit([1-9])$/.exec(e.code);
      if (
        digit &&
        !(e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) &&
        m &&
        !takesText(e.target) &&
        onTop(m)
      ) {
        const tab =
          m.querySelectorAll<HTMLElement>(".dtabs [role=tab]")[
            Number(digit[1]) - 1
          ];
        if (tab) {
          e.preventDefault();
          tab.click();
        }
        return;
      }
      const k = which(e, [
        "prevTab",
        "nextTab",
        "up",
        "down",
        "out",
        "in",
        "act",
        "open",
      ]);
      if (!k || !m || e.defaultPrevented || takesText(e.target) || !onTop(m)) {
        return;
      }
      const at = document.activeElement as HTMLElement | null;
      if (k === "act" || k === "open") {
        if (!at || !m.contains(at)) {
          e.preventDefault();
        }
        return;
      }
      const mine = at && m.contains(at) && !at.closest(".mh, .dtabs");
      e.preventDefault();
      // Q and E the tabs inside the tab open (the legend's pages, the tours); where it has none, the dialog's own
      const inner = m.querySelector<HTMLElement>(
        ".tours-pick [aria-pressed=true]"
      );
      if ((k === "prevTab" || k === "nextTab") && inner) {
        nudge(inner, k === "nextTab");
      } else if (k === "prevTab" || k === "nextTab") {
        const tabs = [...m.querySelectorAll<HTMLElement>(".dtabs [role=tab]")];
        const i = tabs.findIndex(
          (t) => t.getAttribute("aria-selected") === "true"
        );
        tabs[
          (i + (k === "nextTab" ? 1 : tabs.length - 1)) % tabs.length
        ]?.click();
      } else if (k === "up" || k === "down") {
        walk(stopsOf(m), k === "down");
      } else if (mine) {
        // A and D along the row picked alone: its options, a switch, a slider
        nudge(at, k === "in");
      }
    };
    document.addEventListener("keydown", keys);
    return () => document.removeEventListener("keydown", keys);
  }, []);
  const id = useId();
  return (
    <div class={`scrim ${scrim}`}>
      <div
        ref={box}
        class={`modal ${cls}`}
        role={alert ? "alertdialog" : "dialog"}
        aria-modal="true"
        aria-labelledby={id}
      >
        <div class="mh">
          {icon}
          <h2 id={id}>{title}</h2>
          <span class="spacer" />
          {tools}
          <Keys k="close" />
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * Whether something is open over the page that has its keys: a dialog, a menu, a sheet, a popover pressed open or the legend's;
 * not your agent's words shown by a hover, which the pointer resting on a line opens.
 */
export const covered = () =>
  !!document.querySelector(".scrim, :popover-open:not(.cpeek), .menu, .sheet");

/** Whether an element is in the dialog on top, the last one opened. */
export const onTop = (el: Element | null | undefined) =>
  !!el &&
  !![...document.querySelectorAll(".scrim .modal")].at(-1)?.contains(el);

/**
 * The controls W and S stop at in a dialog: each shown and enabled, but its header's and its tabs', and a field that takes text,
 * whose keys are its own; a row of options once, at the one picked.
 */
export const stopsOf = (root: ParentNode) =>
  [
    ...root.querySelectorAll<HTMLElement>(
      "button, a[href], input, select, textarea"
    ),
  ].filter(
    (x) =>
      !(x as HTMLButtonElement).disabled &&
      x.getClientRects().length > 0 &&
      !takesText(x) &&
      !x.closest(".mh, .dtabs") &&
      (!x.closest(".seg") || x.getAttribute("aria-pressed") === "true")
  );

/**
 * W or S down `stops`: the focus to the next from the one holding it, a row of options by any of its options, brought into view
 * past a held header (its scroll-margin); none past an end, and from none the first going down, the last going up. Whether it moved.
 */
export function walk(
  stops: HTMLElement[],
  down: boolean,
  at: Element | null = document.activeElement
) {
  const i = stops.findIndex((s) => (s.closest(".seg") ?? s).contains(at));
  const to = stops[stepTo(stops.length, i, down) ?? -1];
  to?.focus({ preventScroll: true });
  to?.scrollIntoView({ block: "nearest" });
  return !!to;
}

/**
 * A or D on what's picked in a dialog: a row of options one along, the option taking the focus; a switch off or on; a slider a step
 * down or up. Whether it's a row the keys move along.
 */
export function nudge(el: HTMLElement | null | undefined, on: boolean) {
  const row = el?.closest(".seg");
  if (row) {
    const os = [...row.querySelectorAll<HTMLElement>("button")];
    const i = os.findIndex((o) => o.getAttribute("aria-pressed") === "true");
    const to = os[stepTo(os.length, i, on) ?? -1];
    to?.click();
    to?.focus();
  } else if (el?.getAttribute("role") === "switch") {
    if ((el.getAttribute("aria-checked") === "true") !== on) {
      el.click();
    }
  } else if (
    el?.tagName === "INPUT" &&
    (el as HTMLInputElement).type === "range"
  ) {
    const r = el as HTMLInputElement;
    if (on) {
      r.stepUp();
    } else {
      r.stepDown();
    }
    r.dispatchEvent(new Event("input", { bubbles: true }));
  } else {
    return false;
  }
  return true;
}

export const Avatar = ({ name }: { name: string }) => (
  <span class="avatar" style={{ background: hue(name) }} aria-hidden="true">
    {name.slice(0, 1).toUpperCase()}
  </span>
);

export const EntryIcon = ({
  entry,
  size = 14,
}: {
  entry?: Entry;
  size?: number;
}) =>
  entry?.target.kind === "branch" ? (
    <Branch size={size} />
  ) : entry?.target.kind === "worktree" ? (
    <Worktree size={size} />
  ) : (
    <Commit size={size} />
  );

export function Empty({
  icon,
  title,
  children,
}: {
  icon: ComponentChildren;
  title: string;
  children?: ComponentChildren;
}) {
  return (
    <div class="empty-state">
      <div class="ei">{icon}</div>
      <h3>{title}</h3>
      {children && (
        <div class="muted" style={{ maxWidth: "46ch" }}>
          {children}
        </div>
      )}
    </div>
  );
}

export const Loading = ({ text }: { text: string }) => (
  <div class="loading">
    <div class="spinner" />
    <div>{text}</div>
  </div>
);

/**
 * A pill that slides to the picked one of a row's or a list's items, as segmented controls, the tabs and the Wizard's steps draw it:
 * the place and size of the item `selector` finds, set on the box as --x, --y, --w and --h, again as the items resize.
 * The box eases them from the frame after its first place on (data-slid), so a page never opens with a slide.
 */
export function useSlide<T extends HTMLElement>(
  picked: unknown,
  selector: string
) {
  const box = useRef<T>(null);
  useLayoutEffect(() => {
    const b = box.current;
    if (!b) {
      return;
    }
    const place = () => {
      const on = b.querySelector<HTMLElement>(selector);
      b.style.setProperty("--x", `${on?.offsetLeft ?? 0}px`);
      b.style.setProperty("--y", `${on?.offsetTop ?? 0}px`);
      b.style.setProperty("--w", `${on?.offsetWidth ?? 0}px`);
      b.style.setProperty("--h", `${on?.offsetHeight ?? 0}px`);
    };
    place();
    const seen = new ResizeObserver(place);
    for (const item of b.children) {
      seen.observe(item);
    }
    const f = requestAnimationFrame(() => b.setAttribute("data-slid", ""));
    return () => (seen.disconnect(), cancelAnimationFrame(f));
  }, [picked]);
  return box;
}

/**
 * A fold's body, eased shut and open: drawn while `open`, and for the time it takes to fold away after;
 * `folding` while it does, `unfolding` once it opens again, and neither until it first moves, so a long list opens still.
 * With `ms` 0 it goes at once, in the same render: restyling a body of thousands of lines on its way out costs more than the ease.
 */
export function useFold(open: boolean, ms = 350) {
  const [shown, setShown] = useState(open);
  const was = useRef(open);
  const moved = useRef(false);
  if (was.current !== open) {
    was.current = open;
    moved.current = true;
  }
  useEffect(() => {
    if (open) {
      return void setShown(true);
    }
    const t = setTimeout(() => setShown(false), ms);
    return () => clearTimeout(t);
  }, [open]);
  return {
    shown: open || (ms > 0 && shown),
    state: moved.current ? (open ? "unfolding" : "folding") : "",
  };
}

/**
 * Holds what's under a card in place on screen while the card folds, for `ms` and a little more, when the card's top is above the
 * view: you read to its end and checked it, and the card after it stays before you instead of the fold pulling it up out of view.
 */
export function keepBelow(el: HTMLElement | null, ms: number) {
  const next = el?.nextElementSibling;
  const box = scrollerOf(el);
  if (
    !el ||
    !next ||
    !box ||
    el.getBoundingClientRect().top >= box.getBoundingClientRect().top
  ) {
    return;
  }
  const y = next.getBoundingClientRect().top;
  const end = performance.now() + ms + 100;
  const hold = () => {
    box.scrollTop += next.getBoundingClientRect().top - y;
    if (performance.now() < end) {
      requestAnimationFrame(hold);
    }
  };
  requestAnimationFrame(hold);
}

/** The pane an element scrolls in: its nearest ancestor that scrolls up and down. */
/** A pane, when it has more than it shows, to scroll; else none. */
export const roomy = (el: Element | null | false | undefined) =>
  el && el.scrollHeight > el.clientHeight ? el : undefined;

export function scrollerOf(el: Element | null | undefined) {
  let box = el?.parentElement;
  while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) {
    box = box.parentElement;
  }
  return box ?? undefined;
}

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/** Each pane's reveal under way: a newer one there, or your own scrolling, ends its corrections. */
const revealing = new WeakMap<Element, object>();
/** Ends a pane's reveal under way: a move of the pane's own, as the arrows' or back to its top, takes over. */
export const unreveal = (box: Element) => void revealing.delete(box);

/**
 * Brings what the keys picked into view, under its pane's held header with room above it (lib/util.ts#aim): `top` always puts it
 * there (a card, read from its top); else only when it's out of view (a tree's row, its parents still in sight). A short move eases,
 * a far one jumps, as does any with `jump`. Cards out of sight are laid out at an estimated height (content-visibility) until they
 * come near, so the place measured before the move can be off once they're drawn: it's measured again each frame after (an eased
 * move once it ends), and set right at once, until it holds a few frames; the pane scrolled by you or another hand meanwhile is
 * left to it. Whether it was out of view.
 */
export function reveal(
  el: Element | null | undefined,
  top: boolean,
  jump = false
) {
  const box = scrollerOf(el);
  if (!el || !box) {
    return false;
  }
  const measure = () => {
    const b = box.getBoundingClientRect();
    // The pane's own header, held at its top, and its foot, held at its bottom (the Wizard's buttons), hide what scrolls under them
    const held = [...box.children].flatMap((c) => {
      const s = getComputedStyle(c);
      return s.position === "sticky"
        ? [{ s, r: c.getBoundingClientRect() }]
        : [];
    });
    return aim(
      el.getBoundingClientRect(),
      {
        top: Math.max(
          b.top,
          ...held.filter((h) => h.s.top !== "auto").map((h) => h.r.bottom)
        ),
        bottom: Math.min(
          b.bottom,
          ...held
            .filter((h) => h.s.top === "auto" && h.s.bottom !== "auto")
            .map((h) => h.r.top)
        ),
      },
      top
    );
  };
  // Measured on screen, scrolled in the page's own pixels: the app's size zooms the one and not the other
  const go = (by: number, ease: boolean) =>
    box.scrollBy({
      top: by / zoomOf(),
      behavior: ease && !jump && !still() ? "smooth" : "auto",
    });
  const first = measure();
  const eased = !!first.by && first.ease && !jump && !still();
  if (first.by) {
    go(first.by, first.ease);
  }
  const run = {};
  revealing.set(box, run);
  const off = () => revealing.get(box) === run && revealing.delete(box);
  const yours = ["wheel", "pointerdown", "touchstart"] as const;
  for (const t of yours) {
    box.addEventListener(t, off, { once: true, passive: true });
  }
  let end = 0;
  let was = 0;
  let calm = 0;
  const done = () => {
    off();
    for (const t of yours) {
      box.removeEventListener(t, off);
    }
  };
  const settle = () => {
    if (revealing.get(box) !== run || !el.isConnected || calm >= 3) {
      return done();
    }
    const at = box.scrollTop;
    const now = measure();
    const by = top || !now.seen ? now.by : 0;
    const most = box.scrollHeight - box.clientHeight;
    // The pane moved by another hand (back and forward putting it where you left it) leaves it theirs; the browser holding what's on
    // screen as what's above it is drawn keeps it where it should be
    if ((at !== was && by) || performance.now() > end) {
      return done();
    }
    if (by && !(by < 0 ? at <= 0 : at >= most - 1)) {
      calm = 0;
      go(by, false);
    } else {
      calm += 1;
    }
    was = box.scrollTop;
    requestAnimationFrame(settle);
  };
  // An eased move is left to finish first
  let started = false;
  const start = () => {
    if (!started) {
      started = true;
      was = box.scrollTop;
      end = performance.now() + 1000;
      requestAnimationFrame(settle);
    }
  };
  if (eased) {
    box.addEventListener("scrollend", start, { once: true });
    setTimeout(start, 800);
  } else {
    start();
  }
  return !first.seen;
}

const pressedAt = new WeakMap<EventTarget, number>();
/**
 * A resize line's drag, as every one in the app goes: a press holds the pointer, each move goes to `move` and letting go to `end`,
 * the page selecting no text meanwhile (.resizing); a second press soon after the first, a double click, calls `reset` instead.
 */
export function resizeDrag(
  e: PointerEvent,
  on: {
    move: (e: PointerEvent) => void;
    end: () => void;
    reset: () => void;
  }
) {
  const bar = e.currentTarget as HTMLElement;
  const was = pressedAt.get(bar) ?? Number.NEGATIVE_INFINITY;
  pressedAt.set(bar, e.timeStamp);
  if (e.timeStamp - was < 400) {
    pressedAt.delete(bar);
    return on.reset();
  }
  e.preventDefault();
  bar.setPointerCapture(e.pointerId);
  document.documentElement.classList.add("resizing");
  const up = () => {
    bar.removeEventListener("pointermove", on.move);
    bar.removeEventListener("lostpointercapture", up);
    document.documentElement.classList.remove("resizing");
    on.end();
  };
  bar.addEventListener("pointermove", on.move);
  bar.addEventListener("lostpointercapture", up);
}

/**
 * Lights an element up a moment, as what the keys or undo just changed: its `.flash`, started again; or another class's moment, as
 * `.edge`, the blink of what's picked at an end the keys can't pass.
 */
export function flash(el: Element | null | undefined, cls = "flash") {
  if (el) {
    el.classList.remove(cls);
    void (el as HTMLElement).offsetWidth;
    el.classList.add(cls);
  }
}

/** Scrolls a pane as the arrows do: a few lines, or a page less a little, so where you were stays in sight; sideways by a few characters. */
export function scrollPane(
  box: Element,
  dir: "up" | "down" | "left" | "right",
  page: boolean,
  quick = false
) {
  const y = page ? Math.max(64, box.clientHeight - 64) : 64;
  unreveal(box);
  box.scrollBy({
    top: dir === "up" ? -y : dir === "down" ? y : 0,
    left: dir === "left" ? -96 : dir === "right" ? 96 : 0,
    behavior: quick || still() ? "auto" : "smooth",
  });
}

/** A segmented control, its pill sliding to the option picked. */
export function Seg<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: ComponentChildren }[];
  onChange: (v: T) => void;
}) {
  const box = useSlide<HTMLDivElement>(value, '[aria-pressed="true"]');
  return (
    <div class="seg" role="group" ref={box}>
      {options.map((o) => (
        <button
          type="button"
          key={o.value}
          aria-pressed={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A dialog's tabs, each a group of what it holds: the one open underlined, as the top bar's views are; its panel is the caller's. */
export function Tabs<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string;
  value: T;
  options: { value: T; label: ComponentChildren }[];
  onChange: (v: T) => void;
}) {
  const box = useSlide<HTMLDivElement>(value, '[aria-selected="true"]');
  return (
    <div class="tabs dtabs" role="tablist" aria-label={label} ref={box}>
      {options.map((o) => (
        <button
          type="button"
          role="tab"
          key={o.value}
          class="tab"
          aria-selected={o.value === value}
          onClick={() => onChange(o.value)}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A progress ring for `done` of `total`. */
export function Ring({ done, total }: { done: number; total: number }) {
  const r = 10;
  const c = 2 * Math.PI * r;
  const f = total ? done / total : 0;
  return (
    <svg class="ring" viewBox="0 0 26 26" aria-hidden="true">
      <circle class="bg" cx="13" cy="13" r={r} />
      <circle
        class="fg"
        cx="13"
        cy="13"
        r={r}
        stroke-dasharray={c}
        stroke-dashoffset={c * (1 - f)}
      />
    </svg>
  );
}

/** A popover menu under its trigger: closes on a click outside or Escape, when it's the top layer. */
export function Menu({
  trigger,
  children,
  align = "left",
  label,
}: {
  trigger: (open: boolean) => ComponentChildren;
  children: (close: () => void) => ComponentChildren;
  align?: "left" | "right";
  label: string;
}) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const box = useRef<HTMLDivElement>(null);
  useLayer(open, () => setOpen(false), ref);
  // W and S walk its items, before the page's own keys; Enter and Space press the one focused
  useEffect(() => {
    if (!open) {
      return;
    }
    const keys = (e: KeyboardEvent) => {
      const k = which(e, ["up", "down"]);
      const m = box.current;
      if (!k || !m || inField(e) || document.querySelector(".scrim")) {
        return;
      }
      e.preventDefault();
      e.stopImmediatePropagation();
      walk(
        [...m.querySelectorAll<HTMLElement>(".mi:not(:disabled), .mmore")],
        k === "down"
      );
    };
    document.addEventListener("keydown", keys, true);
    return () => document.removeEventListener("keydown", keys, true);
  }, [open]);
  // A trigger far along the bar (a phone's second switcher) leaves the menu running past the screen: slide it back in, a gutter from the edge
  useLayoutEffect(() => {
    const at = ref.current?.getBoundingClientRect();
    const m = box.current;
    if (open && at && m) {
      m.style.translate = "";
      const [w, z] = [m.offsetWidth, zoomOf()];
      const x = inView(
        (align === "right" ? at.right : at.left) / z -
          (align === "right" ? w : 0),
        w,
        innerWidth / z,
        16
      );
      m.style.translate = x ? `${x}px` : "";
    }
  }, [open, align]);
  return (
    <div
      ref={ref}
      style={{ position: "relative", display: "inline-flex", minWidth: 0 }}
    >
      <span
        role="button"
        aria-label={label}
        aria-expanded={open}
        style={{ display: "contents" }}
        onClick={() => setOpen(!open)}
      >
        {trigger(open)}
      </span>
      {open && (
        <div
          ref={box}
          class="menu"
          data-align={align}
          style={
            align === "right"
              ? { right: 0, top: "calc(100% + 6px)" }
              : { left: 0, top: "calc(100% + 6px)" }
          }
        >
          {children(() => setOpen(false))}
        </div>
      )}
    </div>
  );
}

/** Spans in their looks: code references and wikilinks are buttons that go where they point. */
/**
 * A marker as the Claude plugin draws it: a pill tinted and ringed in its hue, one of six by its number, a dot and the number in
 * the text's ink; solid when its filter is picked. Its legend name, when there is one, is its tooltip.
 */
export const Pill = ({
  mark,
  name,
  on = false,
}: {
  mark: string;
  name?: string;
  on?: boolean;
}) => {
  const n = mark.codePointAt(0)! - 0x24_5f;
  return (
    <span
      class={`s-marker${on ? " on" : ""}`}
      data-h={((n - 1) % 6) + 1}
      title={name}
      aria-label={`marker ${n}${name ? `: ${name}` : ""}`}
    >
      {n}
    </span>
  );
};

export function Spans({
  spans,
  onRef,
  onWiki,
}: {
  spans: Span[];
  onRef?: (p: { path: string; line?: number; symbol?: string }) => void;
  onWiki?: (l: { doc: string; node?: string }) => void;
}): JSX.Element {
  return (
    <>
      {spans.map((s, i) => {
        if ("spans" in s) {
          return (
            <span key={i} class={`s-${s.kind}`}>
              <Spans spans={s.spans} onRef={onRef} onWiki={onWiki} />
            </span>
          );
        }
        if (s.kind === "marker") {
          return <Pill key={i} mark={s.text} />;
        }
        if (s.kind === "coderef" || (s.kind === "code" && s.path)) {
          const place = { path: s.path!, line: s.line, symbol: s.symbol };
          const text =
            s.kind === "code" ? <span class="s-code">{s.text}</span> : s.text;
          return onRef ? (
            <button
              key={i}
              type="button"
              class="s-coderef"
              title={`Open ${s.path}${s.symbol ? `#${s.symbol}` : s.line ? `:${s.line}` : ""}`}
              onClick={(e) => {
                e.stopPropagation();
                onRef(place);
              }}
            >
              {text}
            </button>
          ) : (
            <span key={i} class="s-coderef">
              {text}
            </span>
          );
        }
        if (s.kind === "wikilink") {
          const words = s.display ?? (s.node ? `${s.doc} › ${s.node}` : s.doc);
          return (
            <button
              key={i}
              type="button"
              class="s-wiki"
              title={`Open ${s.doc}`}
              // Its doc, as the prose's links carry theirs: one into a linked repo opens there (Linked.tsx)
              data-doc={s.doc}
              onClick={(e) => {
                e.stopPropagation();
                onWiki?.({ doc: s.doc, node: s.node });
              }}
            >
              {words}
            </button>
          );
        }
        if (s.kind === "code") {
          return (
            <span key={i} class="s-code">
              {s.text}
            </span>
          );
        }
        // An option's letter names its hue (styles.css, .s-option)
        return (
          <span
            key={i}
            class={`s-${s.kind}`}
            data-o={s.kind === "option" ? s.text[0] : undefined}
          >
            {s.text}
          </span>
        );
      })}
    </>
  );
}
