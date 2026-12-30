import { computed, effect, signal } from "@preact/signals";

import { media } from "../../shared/media";
import { still } from "../../shared/still";
import { settings, src } from "../../store";
import type { Settings } from "../../store";
import type { Color, Paint } from "./paint";
import { SCENES } from "./scenes";
import { elements, image, WIDE } from "./sheets";
import type { Drawing } from "./sheets";
import { bandOf, tone } from "./tone";
import type { Band, Rgb } from "./tone";

/** The most pixels a picture is made in, across: more would show on no screen through its blur, and cost each redraw. */
const MOST = 2560;
/** The most a layer that moves over it is: a large soft shape, which more would only make dearer to lay on each time it steps. */
const LAYER = 800;
/** The least work at a go, in ms, before the page has its turn. */
const TURN = 6;
/** A picture small, in Settings, as many pixels across as a sharp screen shows of it. */
const SMALL = { h: 176, soft: 0, w: 280 };

/** Yours, as a file; `undefined` till it's read, `null` where there is none. */
const own = signal<Blob | null | undefined>(undefined);
/** Yours, once that's known: none, or the file. */
export const ownPicture = computed(() => own.value ?? undefined);
/** Reads yours, unless it's known. */
export async function readOwn(from = src.peek()) {
  if (own.peek() === undefined) {
    const read = await from.picture?.().catch(() => undefined);
    own.value ??= read ?? null;
  }
}

/** The page's turn, before the work goes on. */
const turn = () => new Promise<void>((done) => setTimeout(done, 0));

/** A canvas, see-through where nothing is drawn with `alpha`, else black there. */
const canvas = (w: number, h: number, alpha = true) => {
  const el = document.createElement("canvas");
  [el.width, el.height] = [w, h];
  // Read back to hold its light, so it's kept where it's read from
  return [
    el,
    el.getContext("2d", { alpha, willReadFrequently: true })!,
  ] as const;
};

/** The theme's tokens as they are on screen, each read through an element that wears it. */
function wearing() {
  const probe = document.body.appendChild(document.createElement("i"));
  const [, c] = canvas(1, 1);
  const css = (token: string) => {
    probe.style.color = `var(--${token})`;
    return getComputedStyle(probe).color;
  };
  const rgb = (token: string): Rgb => {
    c.fillStyle = css(token);
    c.fillRect(0, 0, 1, 1);
    const [r, g, b] = c.getImageData(0, 0, 1, 1).data;
    return [r!, g!, b!];
  };
  const colors = Object.fromEntries(
    (["accent", "purple", "teal", "agent"] as const).map((t) => [t, css(t)])
  ) as Record<"accent" | "purple" | "teal" | "agent", string>;
  const band = bandOf(rgb("hover"), rgb("fg"));
  probe.remove();
  const color: Color = (token, light, rich = 1, seen = 1) =>
    token === "blue"
      ? `oklch(from ${colors.teal} ${light} ${0.15 * rich} calc(h + 60) / ${seen})`
      : `oklch(from ${colors[token]} ${light} ${0.15 * rich} h / ${seen})`;
  return { band, color, day: band[0] > 0 };
}

/** What an SVG is drawn with: the same colors, each held to the theme's light by itself, as no pixel of it is looked at after. */
function inkOf(
  { band, color, day }: ReturnType<typeof wearing>,
  small = false
) {
  const [, c] = canvas(1, 1);
  return {
    color: (...of: Parameters<Color>) => {
      c.fillStyle = color(...of);
      c.fillRect(0, 0, 1, 1);
      const px = c.getImageData(0, 0, 1, 1).data;
      tone(px, band);
      return `rgb(${px[0]},${px[1]},${px[2]})`;
    },
    day,
    small,
  };
}

/** A picture ready to draw: yours decoded, or ours on its own canvas. */
type Drawn = ImageBitmap | HTMLCanvasElement;
/** What a picture is made for: its size and its blur, in its own pixels. */
interface Frame {
  w: number;
  h: number;
  soft: number;
}

/** Draws a picture as it fills a frame, its middle kept, past each edge by `more`, so a blur has something to take there. */
function fit(
  c: CanvasRenderingContext2D,
  pic: Drawn,
  w: number,
  h: number,
  more: number
) {
  const k = Math.max((w + more * 2) / pic.width, (h + more * 2) / pic.height);
  c.drawImage(
    pic,
    (w - pic.width * k) / 2,
    (h - pic.height * k) / 2,
    pic.width * k,
    pic.height * k
  );
}

/**
 * A picture as it's shown: drawn, blurred and held to the theme's light, once. `from` is yours, or what paints one of ours or, `layer`,
 * what moves over it, see-through round its shapes. `on` says whether it's still wanted, as another may be asked for meanwhile.
 */
async function made(
  from: Blob | ((p: Paint) => void),
  { w, h, soft }: Frame,
  { band, color, day }: ReturnType<typeof wearing>,
  on: () => boolean,
  layer = false
): Promise<HTMLCanvasElement | undefined> {
  const [el, c] = canvas(w, h, layer);
  let pic: Drawn;
  if (from instanceof Blob) {
    pic = await createImageBitmap(from);
  } else {
    const [paper, p] = canvas(w, h);
    from({
      c: p,
      color,
      day,
      h,
      w,
    });
    pic = paper;
    await turn();
  }
  if (!on()) {
    return undefined;
  }
  if (soft) {
    c.filter = `blur(${soft}px)`;
  }
  fit(c, pic, w, h, Math.ceil(soft * 2));
  if (pic instanceof ImageBitmap) {
    pic.close();
  }
  return (await held(c, w, h, band, on)) ? el : undefined;
}

/** The frame of the picture behind the app: as few pixels as its blur leaves room for; a blur of 0 keeps every one of the screen's. */
function frameOf(blur: number, most = MOST): Frame {
  const full = Math.min(MOST, screen.width * devicePixelRatio);
  const w = Math.round(Math.min(most, full / Math.max(1, blur / 4)));
  return {
    h: Math.round((w * screen.height) / screen.width),
    soft: (blur * w) / screen.width,
    w,
  };
}

/** Holds a canvas to a band, some rows at a turn, so a large one never holds the page up. */
async function held(
  c: CanvasRenderingContext2D,
  w: number,
  h: number,
  band: Band,
  on: () => boolean
) {
  const some = Math.max(1, Math.round(60_000 / w));
  let from = performance.now();
  for (let y = 0; y < h; y += some) {
    const part = c.getImageData(0, y, w, Math.min(some, h - y));
    tone(part.data, band, y);
    c.putImageData(part, 0, y);
    if (performance.now() - from > TURN) {
      await turn();
      from = performance.now();
      if (!on()) {
        return false;
      }
    }
  }
  return true;
}

let asked = 0;
/**
 * Puts a picture behind the app, over the one there till it's in; then, where one of ours may move, the layers that do, each as it's
 * made. They go by a transform or their opacity alone, a few steps a second, so nothing is drawn again for it (background.css).
 */
async function show(
  picture: Settings["picture"],
  blur: number,
  moves: boolean
) {
  const mine = ++asked;
  const on = () => mine === asked;
  const scene =
    picture === "yours" || picture === "none" ? undefined : SCENES[picture];
  const look = wearing();
  const box = document.createElement("div");
  box.className = "backdrop";
  box.setAttribute("aria-hidden", "true");
  if (scene && "sheets" in scene) {
    // Its sheets go from the start: there's nothing to make before them
    box.append(
      ...elements(
        scene.sheets(inkOf(look)),
        (blur * WIDE) / screen.width,
        moves
      )
    );
  } else {
    const from = scene?.paint ?? own.peek();
    const el =
      from &&
      (await made(from, frameOf(scene?.sharp ? 0 : blur), look, on).catch(
        () => undefined
      ));
    if (!el || !on()) {
      return;
    }
    box.append(el);
  }
  const before = document.querySelectorAll(".backdrop");
  document.body.prepend(box);
  // Under the one before, which goes as soon as this one has come up over it
  for (const old of before) {
    document.body.prepend(old);
  }
  await Promise.allSettled(box.getAnimations().map((a) => a.finished));
  for (const old of before) {
    old.remove();
  }
  const layers: HTMLCanvasElement[] = [];
  for (const { way, paint } of (moves &&
    scene &&
    "moves" in scene &&
    scene.moves) ||
    []) {
    // oxlint-disable-next-line no-await-in-loop -- one at a time, so none holds the page up
    const over = await made(paint, frameOf(blur, LAYER), look, on, true);
    if (!over || !on()) {
      return;
    }
    over.className = `moves ${way}`;
    layers.push(over);
  }
  // Together, so they step together: the machine draws once for all of them
  box.append(...layers);
}

const plain = media(
  "(prefers-reduced-transparency: reduce), (forced-colors: active)"
);
const dark = media("(prefers-color-scheme: dark)");
/** The theme every picture is drawn in the colors and the light of. */
export const theme = computed(() => {
  const { theme, colors } = settings.value;
  return `${theme} ${colors} ${dark.value}`;
});

/** An SVG, small. */
async function shot(of: Drawing) {
  const { w, h } = SMALL;
  const [el, c] = canvas(w, h);
  c.drawImage(await image(of.sheets(inkOf(wearing(), true)), w, h), 0, 0);
  return el;
}

/** The pictures drawn small so far, each by its name, in the theme they're drawn in. */
const small = { in: "", of: new Map<string, HTMLCanvasElement>() };
let drawing = Promise.resolve<unknown>(undefined);
/** One small as it is in this theme, if it's drawn. */
export const thumbOf = (picture: string) =>
  small.in === theme.value ? small.of.get(picture) : undefined;
/** Draws one small, as it's shown but for the blur, once a theme; one after the other, the page having its turn between them. */
export function thumb(picture: Exclude<Settings["picture"], "none">) {
  const run = async () => {
    const now = theme.peek();
    if (small.in !== now) {
      small.in = now;
      small.of.clear();
    }
    const of = picture === "yours" ? own.peek() : SCENES[picture];
    if (of && !small.of.has(picture)) {
      await turn();
      const on = () => theme.peek() === now;
      const el =
        "sheets" in of
          ? await shot(of)
          : await made("paint" in of ? of.paint : of, SMALL, wearing(), on);
      if (el) {
        small.of.set(picture, el);
      }
    }
    return thumbOf(picture);
  };
  const mine = drawing.then(run);
  drawing = mine.catch(() => {});
  return mine;
}

/**
 * The picture behind the app (ADR-161), ours or yours, as the settings say: made once for a picture, a blur and a theme, then a still
 * layer of its own that no scroll, no resize and no page draws again. None where the system asks for less transparency or for its own
 * colors, nor till the page has shown its rows.
 */
export function watchPicture() {
  const root = document.documentElement;
  const at = src.peek();
  // What it's made from: a change of any other setting makes nothing again
  const look = computed(() => {
    const { picture, pictureBlur, moving } = settings.value;
    return picture === "none" || plain.value
      ? ""
      : [picture, pictureBlur, moving && !still(), theme.value].join(" ");
  });
  let first = true;
  effect(() => {
    const is = look.value;
    const mine = is.startsWith("yours") ? own.value : null;
    root.toggleAttribute("data-picture", !!is);
    if (!is) {
      asked++;
      for (const el of document.querySelectorAll(".backdrop")) {
        el.remove();
      }
      return;
    }
    if (mine === undefined) {
      void readOwn(at);
      return;
    }
    const draw = () => {
      const { picture, pictureBlur, moving } = settings.peek();
      // Yours, with none kept any more, is the wood
      void show(
        picture === "yours" && !mine ? "ours" : picture,
        pictureBlur,
        moving && !still()
      );
    };
    if (first) {
      first = false;
      (window.requestIdleCallback ?? setTimeout)(draw, { timeout: 1500 });
    } else {
      draw();
    }
  });
}

/** Keeps a picture of yours, no larger than a screen shows and with nothing of where it was taken, and puts it behind the app. */
export async function keepPicture(file: Blob) {
  const pic = await createImageBitmap(file).catch(() => {
    throw new Error("This browser can't read that file as a picture");
  });
  const k = Math.min(1, 3840 / pic.width, 3840 / pic.height);
  const [el, c] = canvas(Math.round(pic.width * k), Math.round(pic.height * k));
  c.drawImage(pic, 0, 0, el.width, el.height);
  pic.close();
  const kept = await new Promise<Blob | null>((done) =>
    el.toBlob(done, "image/webp", 0.9)
  );
  if (!kept) {
    throw new Error("This browser can't keep that picture");
  }
  await src.value.keepPicture!(kept);
  small.of.delete("yours");
  own.value = kept;
}
