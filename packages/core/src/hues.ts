import type { Span } from "./spans";

// The colors of a tree's steps and options, one palette for the plugin's drawing (mod/view.tsx) and the app's (apps/local/app)

/** An option's hue, by its letter, A to H: none of the diff's green, red or amber, nor Claude's clay. */
export const OPTION_HUES = [
  "#4f86e0",
  "#9b6bd6",
  "#22998c",
  "#d0608f",
  "#2b9fc9",
  "#b55fc0",
  "#6b7bd6",
  "#7b8798",
];
/**
 * A step's hue, by its number: its badge and the dots of the lines under it. The option palette in another order, so no step
 * shares the hue of the marker with its number.
 */
export const STEP_HUES = [
  "#2b9fc9",
  "#b55fc0",
  "#6b7bd6",
  "#22998c",
  "#d0608f",
  "#4f86e0",
  "#9b6bd6",
  "#7b8798",
];
/** A badge's hue: a step's by its number, an option's by its letter; none for any other words. */
export const hueOf = (s?: Span): string | undefined =>
  s?.kind === "step"
    ? STEP_HUES[(Number(s.text.replace(".", "")) + 7) % STEP_HUES.length]
    : s?.kind === "option"
      ? OPTION_HUES[s.text.charCodeAt(0) - 65]
      : undefined;
