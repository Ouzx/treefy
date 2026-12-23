import { useLayoutEffect, useRef } from "preact/hooks";

import { hit, takesText } from "./keys";
import { onTop, stopsOf, walk } from "./Modal";
import { Keys } from "./Tip";

/**
 * A dialog's search, over the rows it filters. The box's key, as /, goes into it, and so does any letter that is no key of the
 * dialog's, typed at once; Enter or ↓ goes on to the first row it left.
 */
export function SearchField({
  label,
  hint = label,
  value,
  onInput,
}: {
  label: string;
  /** What it says while empty, when more than its name. */
  hint?: string;
  value: string;
  onInput: (q: string) => void;
}) {
  const field = useRef<HTMLInputElement>(null);
  // Listened for before the paint, as the dialog's own keys are: / pressed as it shows is never lost
  useLayoutEffect(() => {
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
  return (
    <div class="ksearch">
      <input
        class="input"
        type="search"
        placeholder={hint}
        aria-label={label}
        value={value}
        onInput={(e) => onInput(e.currentTarget.value)}
        onKeyDown={(e) => {
          const m = e.currentTarget.closest(".modal");
          if (
            m &&
            !e.isComposing &&
            (e.key === "Enter" || e.key === "ArrowDown")
          ) {
            e.preventDefault();
            walk(stopsOf(m), true);
          }
        }}
        ref={field}
      />
      <Keys chord="/" />
    </div>
  );
}
