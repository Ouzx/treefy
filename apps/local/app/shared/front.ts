import { signal } from "@preact/signals";

/** Whether the window is the one you work in, for what counts only then (modules/time/clock.ts). */
export const front = signal(
  typeof document !== "undefined" && document.hasFocus?.()
);

/**
 * Whether the window is the one you work in, on the root as `away` while it isn't (ADR-150): in sight beside a game or a terminal, its
 * endless motions would cost some 6 to 10 % of a core for as long as it's there, and they hold still (shared/away.css). `tell` hears
 * it as the page opens, as it turns, and as the page goes, so the server takes a smaller share of the processor meanwhile.
 */
export function watchFront(tell: (front: boolean) => void) {
  let last: boolean | undefined;
  const say = (on: boolean) => {
    if (on !== last) {
      last = on;
      front.value = on;
      document.documentElement.classList.toggle("away", !on);
      tell(on);
    }
  };
  addEventListener("focus", () => say(true));
  addEventListener("blur", () => say(false));
  addEventListener("pagehide", () => say(false));
  addEventListener("pageshow", () => say(document.hasFocus()));
  say(document.hasFocus());
}
