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

import { caps, isMac, keyed, KEYS } from "../lib/keys";
import type { Action } from "../lib/keys";
import { layers } from "../lib/layers";
import type { Layer } from "../lib/layers";
import { hue, inView, zoomOf } from "../lib/util";
import type { Call, Entry } from "../types";
import { Branch, Commit, Worktree } from "./icons";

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

/** What a pre-review's call says, in words, and its color's class. */
export const CALL_WORDS: Record<Call, [words: string, cls: string]> = {
  "✗": ["wrong", "x"],
  "?": ["worth a look", "q"],
  "✓": ["fine to skim", "ok"],
};

/**
 * A pre-review's call on a place, as your agent's small mark: ✗ red, ? amber, ✓ green, a dashed square beside your round check;
 * pressed, what it opens.
 */
export function CallMark({
  call,
  onClick,
  title,
}: {
  call: Call;
  onClick?: () => void;
  title?: string;
}) {
  const say = title ?? `Your agent's pre-review: ${CALL_WORDS[call][0]}`;
  return onClick ? (
    <button
      type="button"
      class={`call ${CALL_WORDS[call][1]}`}
      title={say}
      aria-label={say}
      onClick={(e) => (e.stopPropagation(), onClick())}
    >
      {call}
    </button>
  ) : (
    <span class={`call ${CALL_WORDS[call][1]}`} title={say} aria-label={say}>
      {call}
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
  addEventListener("pointerdown", (e) => LAYERS.outside(e.target), true);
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

/**
 * Its children once it comes within a screen of its scrolling pane's view, and from then on; until then an empty box `height` tall,
 * so the pane scrolls as if they were there. A long list builds only what's near the eye.
 */
export function Near({
  height,
  children,
}: {
  height: string;
  children: () => ComponentChildren;
}) {
  const box = useRef<HTMLDivElement>(null);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = box.current;
    if (near || !el) {
      return;
    }
    const io = new IntersectionObserver(
      (seen) => seen.some((s) => s.isIntersecting) && setNear(true),
      { root: el.closest(".pane, .wmain, .scroll"), rootMargin: "100% 0px" }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [near]);
  return near ? <>{children()}</> : <div ref={box} style={{ height }} />;
}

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
export function scrollerOf(el: Element | null | undefined) {
  let box = el?.parentElement;
  while (box && !/auto|scroll/.test(getComputedStyle(box).overflowY)) {
    box = box.parentElement;
  }
  return box ?? undefined;
}

const still = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * Brings what the keys picked into view, under its pane's held header with room above it: `top` always puts it there (a card,
 * read from its top); else only when it's out of view (a tree's row, a quarter of the pane down, its parents still in sight).
 */
export function reveal(el: Element | null | undefined, top: boolean) {
  const box = scrollerOf(el);
  if (!el || !box) {
    return false;
  }
  const b = box.getBoundingClientRect();
  // The pane's own header, held at its top, hides what scrolls under it
  const held = Math.max(
    b.top,
    ...[...box.children].flatMap((c) =>
      getComputedStyle(c).position === "sticky"
        ? [c.getBoundingClientRect().bottom]
        : []
    )
  );
  const r = el.getBoundingClientRect();
  // In view whole, or its top with a screen of it below, as a long card's: where it is
  const seen =
    r.top >= held &&
    (r.bottom <= b.bottom || r.top <= b.bottom - (b.bottom - held) / 2);
  if (!top && seen) {
    return false;
  }
  const room = top ? 12 : Math.min(96, (b.bottom - held) / 4);
  box.scrollBy({
    top: r.top - held - room,
    behavior: still() ? "auto" : "smooth",
  });
  return !seen;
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

/** Lights an element up a moment, as what the keys or undo just changed: its `.flash`, started again. */
export function flash(el: Element | null | undefined) {
  if (el) {
    el.classList.remove("flash");
    void (el as HTMLElement).offsetWidth;
    el.classList.add("flash");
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

/** Keeps a node in view inside its scrolling box when `on` turns true. */
export function useReveal<T extends HTMLElement>(on: boolean) {
  const ref = useRef<T>(null);
  useLayoutEffect(() => {
    if (on) {
      ref.current?.scrollIntoView({ block: "nearest" });
    }
  }, [on]);
  return ref;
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
