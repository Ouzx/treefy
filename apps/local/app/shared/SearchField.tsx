import { useLayoutEffect, useRef } from "preact/hooks";

import { Search } from "./icons";
import { hit, takesText } from "./keys";
import { onTop, stopsOf, walk } from "./Modal";
import { Keys } from "./Tip";

/** What a dialog scrolls, under its header, its search and its tabs. */
const bodyOf = (m: Element) => m.querySelector(".mb, .sbody2");

/**
 * A dialog's search, over all it holds, a line of its own under its title. It has the keys as the dialog opens, so what you type is
 * searched at once; not on a touch screen, whose keyboard would cover the dialog. While it's empty ← and → turn the dialog's tabs;
 * ↓ or Enter goes on to the first row, where the dialog's own keys work, and with no row to go to ↑ and ↓ scroll. From the rows, the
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
    const was = document.activeElement;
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
      // The dialog closed, the keys go back where they were, unless something took them
      requestAnimationFrame(() => {
        if (
          document.activeElement === document.body &&
          was instanceof HTMLElement &&
          was.isConnected
        ) {
          was.focus({ preventScroll: true });
        }
      });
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
    const side = e.key === "ArrowRight" ? 1 : e.key === "ArrowLeft" ? -1 : 0;
    if (side && !value) {
      e.preventDefault();
      const tabs = [...m.querySelectorAll<HTMLElement>(".dtabs [role=tab]")];
      const on = tabs.findIndex(
        (t) => t.getAttribute("aria-selected") === "true"
      );
      tabs.at((on + side) % tabs.length)?.click();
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
