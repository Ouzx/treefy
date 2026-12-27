import { useLayoutEffect, useRef } from "preact/hooks";

import { Search } from "./icons";
import { hit, takesText } from "./keys";
import { onTop, stopsOf, walk } from "./Modal";
import { Keys } from "./Tip";

/** What a dialog scrolls, under its header, its search and its tabs. */
const bodyOf = (m: Element) => m.querySelector(".mb, .sbody2");

/**
 * An arrow along a dialog's tabs, ← and →, or ↑ and ↓ down a sidebar of them: turns to the next, round past an end, the focus with it
 * where it was on one. Whether it was one.
 */
export function turnTabs(list: Element, e: KeyboardEvent, focus = false) {
  const down = list.getAttribute("aria-orientation") === "vertical";
  const by =
    e.key === (down ? "ArrowDown" : "ArrowRight")
      ? 1
      : e.key === (down ? "ArrowUp" : "ArrowLeft")
        ? -1
        : 0;
  if (!by) {
    return false;
  }
  e.preventDefault();
  const tabs = [...list.querySelectorAll<HTMLElement>("[role=tab]")];
  const on = tabs.findIndex((t) => t.getAttribute("aria-selected") === "true");
  const to = tabs.at((on + by) % tabs.length);
  to?.click();
  if (focus) {
    to?.focus();
  }
  return true;
}

/**
 * A dialog's search, over all it holds, a line of its own under its title or atop its sidebar. It has the keys as the dialog opens, so
 * what you type is searched at once; not on a touch screen, whose keyboard would cover the dialog. While it's empty the arrows turn the
 * dialog's tabs (turnTabs), and Tab goes past them to the rows; ↓, where the tabs lie side by side, or Enter goes on to the first row,
 * where the dialog's own keys work, and with no row to go to ↑ and ↓ scroll. From the rows, the
 * box's key, as /, comes back to it, and so does any letter that is no key of the dialog's, typed at once.
 */
export function SearchField({
  label,
  value,
  onInput,
}: {
  label: string;
  value: string;
  onInput: (q: string) => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  // Before the paint, as the dialog's own keys are listened for: a key pressed as it shows is never lost
  useLayoutEffect(() => {
    if (!matchMedia("(pointer: coarse)").matches) {
      field.current?.focus({ preventScroll: true });
    }
    const mine = (e: KeyboardEvent) =>
      !takesText(e.target) && onTop(field.current);
    const box = (e: KeyboardEvent) => {
      if (mine(e) && hit(e, "box")) {
        e.preventDefault();
        e.stopImmediatePropagation();
        field.current?.focus();
      }
    };
    // After every other listener: a letter none of them took is a word begun, and lands in the field as it takes the focus
    const letter = (e: KeyboardEvent) => {
      if (
        !e.defaultPrevented &&
        !(e.ctrlKey || e.metaKey || e.altKey) &&
        /^[^\s]$/u.test(e.key) &&
        mine(e)
      ) {
        field.current?.focus();
      }
    };
    document.addEventListener("keydown", box, true);
    addEventListener("keydown", letter);
    return () => {
      document.removeEventListener("keydown", box, true);
      removeEventListener("keydown", letter);
    };
  }, []);
  const keys = (e: KeyboardEvent) => {
    // While an IME composes, its keys are its own
    if (e.isComposing) {
      return;
    }
    const m = field.current?.closest(".modal");
    if (!m || e.ctrlKey || e.metaKey || e.altKey) {
      return;
    }
    const tabs = m.querySelector(".dtabs");
    if (!value && tabs && turnTabs(tabs, e)) {
      return;
    }
    if (e.key === "Tab" && !e.shiftKey && tabs?.ariaOrientation) {
      if (walk(stopsOf(m), true)) {
        e.preventDefault();
        e.stopPropagation();
      }
    } else if (e.key === "Enter" || e.key === "ArrowDown") {
      e.preventDefault();
      if (!walk(stopsOf(m), true) && e.key === "ArrowDown") {
        bodyOf(m)?.scrollBy({ top: 80 });
      }
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      bodyOf(m)?.scrollBy({ top: -80 });
    }
  };
  return (
    <div class="ksearch">
      <Search size={16} />
      <input
        type="search"
        placeholder={label}
        aria-label={label}
        value={value}
        onInput={(e) => onInput(e.currentTarget.value)}
        onKeyDown={keys}
        ref={field}
      />
      <Keys chord="/" />
    </div>
  );
}
