import type { Doubted, TourStep } from "@treefy/core";
import { useEffect, useId, useRef, useState } from "preact/hooks";

import { callPlace, worst } from "../lib/first";
import { render as md } from "../lib/md";
import { plural } from "../lib/util";
import { CALL_WORDS, CallMark, DOUBT } from "./bits";

/** Where lines are: "line 4" or "lines 4–9". */
const onLines = ([a, b]: readonly [number, number]) =>
  a === b ? `line ${a}` : `lines ${a}–${b}`;

/** Where a call is, in a few words: its lines, its symbol, its whole file, or its node. */
const whereOf = (at: TourStep["at"]) =>
  at.lines
    ? onLines(at.lines)
    : at.symbol ||
      (at.file ? "the whole file" : at.node ? `the node ${at.node}` : "");

/**
 * Your agent's calls and doubts on a place behind one mark, its own (bits.tsx#CallMark): the one that weighs most's. Hovering it
 * shows them, pressing it opens them until a press outside or Esc closes them, as the browser closes a popover; it is a button, so the
 * keys reach it too. They open from the mark, down and to the right, on a plain surface edged in your agent's color, never tinted by
 * the line under it: each one's mark, whose it is ("Your agent's call: …", "Your agent's doubt") in that color, where it is, its title
 * and its words; each a place a right-click mentions in the review session. `onHover` tells when the pointer or the keys are on it.
 */
export function CallPop({
  calls = [],
  doubts = [],
  cls = "",
  onHover,
}: {
  calls?: readonly TourStep[];
  doubts?: readonly Doubted[];
  cls?: string;
  onHover?: (on: boolean) => void;
}) {
  const id = useId().replaceAll(":", "");
  const pop = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);
  // Opened by a hover, it goes when the pointer does; pressed, it stays
  const held = useRef(false);
  const timer = useRef(0);
  // The one that weighs most, in Read first's order: ✗, ?, a doubt, ✓
  const most = worst(calls.map((c) => c.call));
  const mark = !most || (most === "✓" && doubts.length) ? DOUBT : most;
  const show = (pin: boolean) => {
    clearTimeout(timer.current);
    held.current ||= pin;
    if (!pop.current?.matches(":popover-open")) {
      pop.current?.showPopover();
    }
  };
  const leave = () => {
    clearTimeout(timer.current);
    if (!held.current) {
      timer.current = window.setTimeout(() => pop.current?.hidePopover(), 160);
    }
  };
  useEffect(() => {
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
      class={`cpw ${cls}`}
      onPointerEnter={() => {
        onHover?.(true);
        clearTimeout(timer.current);
        timer.current = window.setTimeout(() => show(false), 250);
      }}
      onPointerLeave={() => (onHover?.(false), leave())}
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
        onFocus={() => onHover?.(true)}
        onBlur={() => onHover?.(false)}
        onClick={() =>
          open && held.current ? pop.current?.hidePopover() : show(true)
        }
      >
        {mark}
      </button>
      <div
        ref={pop}
        id={`cp${id}`}
        popover="auto"
        role="dialog"
        aria-label="Your agent's calls and doubts"
        class="cpop"
        style={{ "position-anchor": `--cp${id}` }}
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
                {whereOf(c.at) ? ` · ${whereOf(c.at)}` : ""}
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

/**
 * The calls and doubts pinned on a line, as the agent's mark at the start of its line numbers, the dashed edge in its color down the
 * lines they are on (lib/first.ts#pinnedRows): hovering it lights those lines' numbers too (`onHover`), pressing it opens them (CallPop).
 */
export const LineCall = ({
  calls,
  doubts,
  onHover,
}: {
  calls: readonly TourStep[];
  doubts: readonly Doubted[];
  onHover: (on: boolean) => void;
}) => <CallPop calls={calls} doubts={doubts} cls="lcall" onHover={onHover} />;
