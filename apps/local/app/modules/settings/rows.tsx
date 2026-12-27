import { createContext } from "preact";
import type { ComponentChildren } from "preact";
import { useContext } from "preact/hooks";

import { found } from "../../shared/found";

// What every part of the settings is made of

/** The words typed in the settings' search; none while it's empty. */
export const Typed = createContext<string[]>([]);

/** A tab's groups, a title over its rows each; with words typed in the search, what they find of them (found.ts). */
export function Groups({ children }: { children: ComponentChildren }) {
  const typed = useContext(Typed);
  return <>{typed.length ? found(children, typed) : children}</>;
}

/** A switch: on or off. */
export function Toggle({
  on,
  onChange,
  label,
  disabled,
}: {
  on: boolean;
  onChange: (on: boolean) => void;
  label: string;
  /** Something else decides it. */
  disabled?: boolean;
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={on}
      aria-label={label}
      disabled={disabled}
      class={`switch2 ${on ? "on" : ""}`}
      onClick={() => onChange(!on)}
    >
      <span />
    </button>
  );
}

/** A setting: what it is, what it does, and its control at its end, or, a `wide` one, under them. */
export function Row({
  label,
  hint,
  wide,
  children,
}: {
  label: string;
  hint?: ComponentChildren;
  wide?: boolean;
  children: ComponentChildren;
}) {
  return (
    <div class={`srow ${wide ? "wide" : ""}`}>
      <div>
        <div class="sl">{label}</div>
        {hint && <div class="sh2">{hint}</div>}
      </div>
      <div class="sc">{children}</div>
    </div>
  );
}
