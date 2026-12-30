import { MOVES } from "./icons";
import { still } from "./still";

/** What can be pressed: an icon plays as its own control is come onto, and one on nothing to press never does. */
const CONTROL = [
  "button",
  "a[href]",
  "summary",
  '[role="button"]',
  '[role="tab"]',
  '[role="option"]',
  '[role="menuitem"]',
  '[role="treeitem"]',
].join(",");

/** Plays a control's icons, each once and to its end; one still at it, or turning while its work runs, goes on with that. */
export function play(control: Element) {
  if (still() || control.matches(":disabled, [aria-disabled='true']")) {
    return;
  }
  for (const svg of control.querySelectorAll<SVGSVGElement>("svg[data-i]")) {
    const { moves, only } = MOVES.get(svg.dataset.i!)!;
    if (
      svg.closest(CONTROL) !== control ||
      (only && !control.matches(only)) ||
      svg
        .getAnimations({ subtree: true })
        .some((a) => !(a instanceof CSSTransition))
    ) {
      continue;
    }
    const look = getComputedStyle(document.documentElement);
    for (const { on, frames, ms = 420, at = 0, ease = "smooth-out" } of moves) {
      for (const k of [on].flat()) {
        svg.children[k]!.animate(
          frames.map(({ easing = ease, ...x }) => ({
            ...x,
            easing: look.getPropertyValue(`--ease-${easing}`),
          })),
          { delay: at, duration: ms, fill: "backwards" }
        );
      }
    }
  }
}

/**
 * Plays every icon of the app as the pointer comes onto its control, or Tab does (ADR-171): one listener for all, so an icon in a list
 * of thousands costs nothing till then, and nothing wires one up. A tree walked by the keys stands: its rows go by too fast.
 */
export function watchIcons(doc: Document) {
  const control = (at: EventTarget | null) =>
    at instanceof Element ? at.closest(CONTROL) : null;
  doc.addEventListener("pointerover", (e) => {
    const on = control(e.target);
    if (
      on &&
      !(e.relatedTarget instanceof Node && on.contains(e.relatedTarget))
    ) {
      play(on);
    }
  });
  doc.addEventListener("focusin", (e) => {
    const on = control(e.target);
    if (
      on &&
      doc.documentElement.classList.contains("kb") &&
      on.getAttribute("role") !== "treeitem"
    ) {
      play(on);
    }
  });
}
