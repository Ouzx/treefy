import type { Doubted, TourStep } from "@treefy/core";
import { useEffect, useId, useRef, useState } from "preact/hooks";

import { CALL_WORDS, CallGlyph, CallMark, DOUBT } from "./calls";
import { callPlace, worst } from "./first";
import { render as md } from "./md";
import { inView, plural, popRoom, splitPath, zoomOf } from "./util";

/** Where lines are: "line 4" or "lines 4–9". */
const onLines = ([a, b]: readonly [number, number]) =>
  a === b ? `line ${a}` : `lines ${a}–${b}`;

/** Where a call is, in a few words: its lines, its symbol, its whole file, or its node; `away` from its file, the file's name first. */
const whereOf = (at: TourStep["at"], away: boolean) => {
  const name = splitPath(at.file ?? at.doc ?? "").name;
  const place = at.lines ? onLines(at.lines) : at.symbol;
  return at.file
    ? away
      ? [name, place].filter(Boolean).join(", ")
      : place || "the whole file"
    : at.node
      ? `the node ${at.node}`
      : name;
};

/**
 * What a mark opens (`el`, right after its mark), kept inside the window: on the side with room for it (shared/util.ts#popRoom), no
 * taller than that room, the rest a scroll inside it, and moved sideways off the window's edge. Measured on screen, which the app's
 * size zooms, and set in the page's own pixels; its height by its content, as it may be cut already. The browser's own fallbacks can
 * wait for a scroll to apply, and none of them cuts to the room there is.
 */
function keepIn(el: HTMLElement) {
  const z = zoomOf();
  el.classList.remove("cp-over", "cp-under");
  el.style.marginLeft = "";
  const r = el.getBoundingClientRect();
  const { at, room } = popRoom(
    el.previousElementSibling!.getBoundingClientRect(),
    r.top - 6 * z,
    (el.scrollHeight + el.offsetHeight - el.clientHeight) * z,
    innerHeight,
    6 * z,
    8
  );
  if (at !== "end") {
    el.classList.add(`cp-${at}`);
  }
  el.style.maxHeight = `${Math.floor(room / z)}px`;
  el.style.marginLeft = `${inView(r.left, el.offsetWidth * z, innerWidth, 8) / z}px`;
}

/** Each mark's way to show what it opens as a hover does, or to let it go, by its element: a hover on its lines' numbers asks. */
const peeks = new WeakMap<Element, (on: boolean) => void>();

/**
 * Your agent's word on a place, where it's one to weigh: a ✗, a ? or a doubt. A place it calls fine to skim shows nothing.
 */
export function CallPop({
  calls = [],
  doubts = [],
  ...more
}: Partial<Parameters<typeof Pop>[0]>) {
  const weighed = calls.filter((c) => c.call !== "✓");
  return weighed.length || doubts.length ? (
    <Pop calls={weighed} doubts={doubts} {...more} />
  ) : null;
}

/**
 * Your agent's calls and doubts on a place behind one mark, its own (shared/calls.tsx#CallMark): the one that weighs most's. Hovering it
 * shows them, pressing it opens them until a press outside or Esc closes them, as the browser closes a popover; it is a button, so the
 * keys reach it too. They open from the mark, down and to the right, on a plain surface edged in your agent's color, never tinted by
 * the line under it: each one's mark, whose it is ("Your agent's call: …", "Your agent's doubt") in that color, where it is, its title
 * and its words; each a place a right-click mentions in the review session. `onHover` tells when the pointer or the keys are on it.
 */
function Pop({
  calls,
  doubts,
  cls = "",
  away = false,
  onHover,
}: {
  calls: readonly TourStep[];
  doubts: readonly Doubted[];
  cls?: string;
  /** Not on the file's card, so a call on code names its file: in a tree. */
  away?: boolean;
  onHover?: (on: boolean, el: Element) => void;
}) {
  const id = useId().replaceAll(":", "");
  const box = useRef<HTMLSpanElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // Opened by a hover, it goes when the pointer does; pressed, it stays
  const held = useRef(false);
  const timer = useRef(0);
  // The one that weighs most: ✗, ?, a doubt
  const mark = worst(calls.map((c) => c.call)) ?? DOUBT;
  const show = (pin: boolean) => {
    clearTimeout(timer.current);
    held.current ||= pin;
    // Shown by a hover, it leaves the page its keys (shared/Modal.tsx#covered)
    pop.current?.classList.toggle("cpeek", !held.current);
    if (pop.current && !pop.current.matches(":popover-open")) {
      pop.current.showPopover();
      // Before its first frame: never seen where it doesn't fit
      keepIn(pop.current);
    }
  };
  const leave = () => {
    clearTimeout(timer.current);
    if (!held.current) {
      timer.current = window.setTimeout(() => pop.current?.hidePopover(), 160);
    }
  };
  // Hovered, it shows them a moment later; let go, a moment later they go, unless pressed open
  const peek = (on: boolean) => {
    if (!on) {
      return leave();
    }
    clearTimeout(timer.current);
    if (!pop.current?.matches(":popover-open")) {
      timer.current = window.setTimeout(() => show(false), 250);
    }
  };
  useEffect(() => {
    if (box.current) {
      peeks.set(box.current, peek);
    }
    const el = pop.current;
    const toggled = (e: Event) => {
      const on = (e as ToggleEvent).newState === "open";
      setOpen(on);
      if (!on) {
        held.current = false;
      }
    };
    el?.addEventListener("toggle", toggled);
    return () => (
      clearTimeout(timer.current),
      el?.removeEventListener("toggle", toggled)
    );
  }, []);
  // Open, it goes with its mark as the page under it scrolls or the window's size changes, and fits where it comes to
  useEffect(() => {
    const el = pop.current;
    if (!open || !el) {
      return;
    }
    const again = (e: Event) => e.target !== el && keepIn(el);
    addEventListener("scroll", again, { capture: true, passive: true });
    addEventListener("resize", again);
    return () => {
      removeEventListener("scroll", again, { capture: true });
      removeEventListener("resize", again);
    };
  }, [open]);
  const say =
    calls.length + doubts.length > 1
      ? `Your agent's marks here: ${[calls.length && plural(calls.length, "call"), doubts.length && plural(doubts.length, "doubt")].filter(Boolean).join(", ")}`
      : calls[0]
        ? `Your agent's call: ${CALL_WORDS[calls[0].call!][0]}, ${calls[0].title}`
        : `Your agent's doubt: ${doubts[0]?.doubt.why}`;
  return (
    // The mark and what it opens, as one place for the pointer: from the mark onto its words keeps them open; a press in either is
    // theirs, not the card's around them
    <span
      ref={box}
      class={`cpw ${cls}`}
      onPointerEnter={(e) => (onHover?.(true, e.currentTarget), peek(true))}
      onPointerLeave={(e) => (onHover?.(false, e.currentTarget), peek(false))}
      onClick={(e) => e.stopPropagation()}
      // The mention menu opens under the popover's top layer: the popover steps aside for it
      onContextMenu={() => pop.current?.hidePopover()}
    >
      <button
        type="button"
        class={`call ${CALL_WORDS[mark][1]}`}
        style={{ "anchor-name": `--cp${id}` }}
        aria-label={say}
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-controls={`cp${id}`}
        onFocus={(e) => onHover?.(true, e.currentTarget)}
        onBlur={(e) => onHover?.(false, e.currentTarget)}
        onClick={() =>
          open && held.current ? pop.current?.hidePopover() : show(true)
        }
      >
        <CallGlyph call={mark} />
      </button>
      <div
        ref={pop}
        id={`cp${id}`}
        popover="auto"
        role="dialog"
        aria-label="Your agent's calls and doubts"
        class="cpop"
        // Under its mark; a line mark's, under the last line of its block, once lit, so the lines it speaks of stay in sight
        style={{
          "position-anchor": `--cp${id}`,
          top: `anchor(--cp${id}e bottom, anchor(bottom))`,
        }}
      >
        {calls.map((c) => (
          // A mention here is of the call itself: its place, its words quoted
          <div
            key={c.title}
            class="cpop-c"
            data-at={JSON.stringify(callPlace(c))}
          >
            <CallMark call={c.call!} />
            <div>
              <div class="cpop-at">
                Your agent's call: {CALL_WORDS[c.call!][0]}
                {whereOf(c.at, away) ? ` · ${whereOf(c.at, away)}` : ""}
              </div>
              <b>{c.title}</b>
              {c.text && (
                <div
                  class="prose small"
                  dangerouslySetInnerHTML={{ __html: md(c.text) }}
                />
              )}
            </div>
          </div>
        ))}
        {doubts.map((d) => (
          <div
            key={d.doubt.id}
            class="cpop-c"
            data-at={JSON.stringify({
              file: d.file,
              lines: d.lines,
              quote: `Your agent's doubt: ${d.doubt.why}`,
            })}
          >
            <CallMark call={DOUBT} />
            <div>
              <div class="cpop-at">Your agent's doubt · {onLines(d.lines)}</div>
              <div>{d.doubt.why}</div>
            </div>
          </div>
        ))}
      </div>
    </span>
  );
}

/** The block of lines lit: its list, its rows "first:last" (shared/first.ts#pinnedRows); and the row its mark's words hang under. */
let lit: { list: Element; block: string } | undefined;
let end: HTMLElement | undefined;

/**
 * Lights the rows of a call's block in their list, in your agent's color (styles.css, .agtlit), or none: only classes change, on the
 * rows drawn, so nothing renders again (a row drawn while it's lit stays plain). Its last row, drawn, anchors its mark's words below
 * the block (CallPop), and keeps them there until another block is lit.
 */
function light(at?: { list: Element; block: string }) {
  if (lit?.list === at?.list && lit?.block === at?.block) {
    return;
  }
  for (const r of lit?.list.querySelectorAll(":scope > .agtlit") ?? []) {
    r.classList.remove("agtlit", "agtt", "agtb");
  }
  lit = at;
  if (!at) {
    return;
  }
  // Its rows drawn, the first and the last of them edged
  const [a, b] = at.block.split(":").map(Number) as [number, number];
  const rows = [...(at.list.children as HTMLCollectionOf<HTMLElement>)].filter(
    (r) => Number(r.dataset.vi) >= a && Number(r.dataset.vi) <= b
  );
  for (const r of rows) {
    r.classList.add("agtlit");
  }
  rows[0]?.classList.add("agtt");
  rows.at(-1)?.classList.add("agtb");
  const name = markOf(at)
    ?.querySelector<HTMLElement>(".call")
    ?.style.getPropertyValue("anchor-name");
  const last = at.list.querySelector<HTMLElement>(`:scope > [data-vi="${b}"]`);
  end?.style.removeProperty("anchor-name");
  end = name && last ? last : undefined;
  end?.style.setProperty("anchor-name", `${name}e`);
}

/** The block an element is in, by a line number of a row your agent's edge is on, or by its mark: its list and its rows. */
function blockOf(el: Element | null | undefined) {
  const row = el
    ?.closest?.(".agt .ln, .lcall")
    ?.closest<HTMLElement>("[data-pin]");
  const list = row?.parentElement;
  return row && list ? { list, block: row.dataset.pin! } : undefined;
}

/** A block's mark, at its first row, while that row is drawn. */
const markOf = (at: { list: Element; block: string }) =>
  at.list.querySelector(
    `:scope > [data-vi="${at.block.split(":")[0]}"] .lcall`
  );

/**
 * The pointer over a block's line numbers, or its mark or what it opens: the block lit, and its mark's words shown, as hovering the
 * mark shows them; off it, both go. One listener for every list, asked only as the pointer crosses into another element.
 */
function over(e: PointerEvent) {
  const at = blockOf(e.target as Element);
  const was = lit;
  if (was && (was.list !== at?.list || was.block !== at?.block)) {
    const m = markOf(was);
    if (m) {
      peeks.get(m)?.(false);
    }
  }
  light(at);
  const m = at && markOf(at);
  if (m) {
    peeks.get(m)?.(true);
  }
}
let listening = false;

/**
 * The calls and doubts pinned on a line, as the agent's mark at the start of its line numbers, the dashed edge in its color down the
 * lines they are on (shared/first.ts#pinnedRows). Hovering it, or the numbers of those lines, lights the whole block and shows what it
 * says; pressing it opens them (CallPop). The rows say their block in data-pin.
 */
export function LineCall({
  calls,
  doubts,
}: {
  calls: readonly TourStep[];
  doubts: readonly Doubted[];
}) {
  useEffect(() => {
    if (!listening) {
      listening = true;
      document.addEventListener("pointerover", over, { passive: true });
    }
  }, []);
  return (
    <CallPop
      calls={calls}
      doubts={doubts}
      cls="lcall"
      onHover={(on, el) => light(on ? blockOf(el) : undefined)}
    />
  );
}
