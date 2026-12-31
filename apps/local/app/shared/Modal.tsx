import type { ComponentChildren, RefObject } from "preact";
import { useId, useLayoutEffect, useRef } from "preact/hooks";

import { stepTo, takesText, which } from "./keys";
import { layers } from "./layers";
import type { Layer } from "./layers";
import { Keys } from "./Tip";

/** The app's layers, what floats over the page in the order it opened: Esc and a click outside act on the top one alone (shared/layers.ts). */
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

/**
 * Puts what floats on the layers while `open`: Esc closes it when it's on top, and so does a press outside `ref`'s element (or
 * elements: a menu and its trigger), when given. Whatever opened later sits above it. Closed, the keys go back where they were before
 * it opened, unless something took them or it led to another page.
 */
export function useLayer(
  open: boolean,
  close: Layer["close"],
  ref?: RefObject<Element | null> | RefObject<Element | null>[]
) {
  const c = useRef(close);
  c.current = close;
  // What has the focus as it opens, read as it renders: before anything in it takes it
  const had = useRef<{ el?: Element | null; page?: string }>(undefined);
  if (!open) {
    had.current = undefined;
  } else if (!had.current) {
    had.current = {
      el: globalThis.document?.activeElement,
      page: globalThis.location?.hash,
    };
  }
  // On the layers as it renders, and off as it goes, before anything else can press Esc: never one a frame late
  useLayoutEffect(() => {
    const refs = ref && (Array.isArray(ref) ? ref : [ref]);
    if (!open) {
      return;
    }
    const { el, page } = had.current!;
    const off = LAYERS.open({
      close: (outside) => c.current(outside),
      holds:
        refs && ((t) => refs.some((r) => !!r.current?.contains(t as Node))),
    });
    return () => {
      off();
      requestAnimationFrame(() => {
        if (
          document.activeElement === document.body &&
          location.hash === page &&
          el instanceof HTMLElement &&
          el.isConnected
        ) {
          el.focus({ preventScroll: true });
        }
      });
    };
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
  onClose: Layer["close"];
  children: ComponentChildren;
}) {
  const box = useRef<HTMLDivElement>(null);
  useLayer(true, onClose, box);
  // The top dialog moves as a page does: the number row its tabs, Q and E the tabs inside the one open (the legend's pages, the
  // tours), else its tabs; W and S down its controls, A and D along the row picked. Space and Enter press what's focused in it,
  // never what's under it. A field that takes text keeps every key; the arrows scroll the dialog (modules/shell/Shell.tsx#Shell).
  // Listened for as it's drawn, before the paint: after it, a key pressed as the dialog shows (F1, then 2) was lost
  useLayoutEffect(() => {
    const keys = (e: KeyboardEvent) => {
      const m = box.current;
      // Tab goes round in it: past its last control to its first, and back, never to the page under it
      if (e.key === "Tab" && m && onTop(m)) {
        const all = [
          ...m.querySelectorAll<HTMLElement>(
            "button, a[href], input, select, textarea, summary, [tabindex]"
          ),
        ].filter(
          (x) =>
            !(x as HTMLButtonElement).disabled &&
            x.tabIndex >= 0 &&
            x.getClientRects().length > 0
        );
        const at = document.activeElement;
        if (!m.contains(at) || at === all.at(e.shiftKey ? 0 : -1)) {
          e.preventDefault();
          all.at(e.shiftKey ? -1 : 0)?.focus();
        }
        return;
      }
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
          <button
            type="button"
            class="mhclose"
            aria-label="Close"
            onClick={() => onClose(false)}
          >
            <Keys k="close" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/**
 * Whether something is open over the page that has its keys: a dialog, a menu (the right-click one and the session's too), a sheet,
 * a popover pressed open or the legend's; not your agent's words shown by a hover, which the pointer resting on a line opens.
 */
export const covered = () =>
  !!document.querySelector(
    ".scrim:not(.leaving), :popover-open:not(.cpeek), .menu, .mmenu, .dockmenu, .sheet"
  );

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
