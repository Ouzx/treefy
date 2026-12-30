import type { Color } from "./paint";

// The pictures that are SVGs (ADR-171): abstract, each of a few sheets one over another, drawn once by the browser, which then moves
// each whole. Its edges are the screen's own, so a sheet has a blur of its own drawn into it, or none

/** What an SVG picture is drawn with. */
export interface Ink {
  /** One of the theme's tokens, as a place's is (paint.ts), its light already held to what words need; how much of it is seen is the shape's own to say. */
  color: (...of: Parameters<Color>) => string;
  /** On a light theme. */
  day: boolean;
  /** Drawn as a thumbnail in Settings: fewer lines, and thicker, as they'd be too thin to see. */
  small: boolean;
}

/** One sheet, over those before it. */
export interface Sheet {
  /** Its shapes, as SVG, on a ground of `WIDE` by `TALL`. */
  draw: string;
  /** How much of the blur it has, 0 to 1: as through a lens, what's far has most. */
  soft?: number;
  /** How it goes where Moving is on (background.css): round a small ring, turned about `HUB`, or along by a wave, `by` % of its width or by degrees, in so many seconds. */
  move?: { way: "lean" | "turn" | "slide"; by: number; seconds: number };
}

/** A picture that is an SVG. */
export interface Drawing {
  sheets(ink: Ink): readonly Sheet[];
  /** Made of thin lines: it has no blur. */
  sharp?: true;
}

export const WIDE = 1600;
export const TALL = 900;
/** What a sheet turns about, in parts of its width and height, as background.css has it. */
export const HUB = [0.72, 0.36] as const;

/** A number as short as a path needs it. */
export const n = (x: number) => String(Math.round(x * 10) / 10);

const inside = ({ draw, soft }: Sheet, blur: number) =>
  soft && blur ? `<g filter="blur(${n(soft * blur)}px)">${draw}</g>` : draw;
const NS = "http://www.w3.org/2000/svg";

/** Each sheet as an element of its own. `blur` is in the picture's pixels, as the setting is in the screen's. */
export const elements = (all: readonly Sheet[], blur: number, moves: boolean) =>
  all.map((sheet) => {
    const el = document.createElementNS(NS, "svg");
    el.setAttribute("viewBox", `0 0 ${WIDE} ${TALL}`);
    el.innerHTML = inside(sheet, blur);
    if (moves && sheet.move) {
      const { way, by, seconds } = sheet.move;
      el.classList.add("moves", way);
      el.style.setProperty("--by", String(by));
      el.style.setProperty("--s", String(seconds));
    }
    return el;
  });

/** All of it as one image, as it stands: its middle, near enough that its shapes are seen in a thumbnail. */
export function image(all: readonly Sheet[], w: number, h: number) {
  const wide = WIDE * 0.72;
  const tall = (wide * h) / w;
  const el = new Image(w, h);
  el.src = `data:image/svg+xml,${encodeURIComponent(
    `<svg xmlns="${NS}" width="${w}" height="${h}" viewBox="${n((WIDE - wide) * 0.75)} ${n((TALL - tall) / 2)} ${n(wide)} ${n(tall)}">${all.map((s) => s.draw).join("")}</svg>`
  )}`;
  return el.decode().then(() => el);
}
