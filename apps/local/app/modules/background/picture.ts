import { computed, effect, signal } from "@preact/signals";

import { settings, src } from "../../store";
import { bandOf, tone } from "./tone";
import type { Band, Rgb } from "./tone";
import { wood } from "./wood";

/** The most pixels a picture is made in, across: more would show on no screen through its blur, and cost each redraw. */
const MOST = 2560;
/** The least work at a go, in ms, before the page has its turn. */
const TURN = 6;

/** Yours, as a file; `undefined` till it's read, `null` where there is none. */
const own = signal<Blob | null | undefined>(undefined);
/** Whether you have a picture here, once that's known. */
export const hasOwn = computed(() => !!own.value);
/** Reads yours, unless it's known. */
export async function readOwn(from = src.peek()) {
  if (own.peek() === undefined) {
    const read = await from.picture?.().catch(() => undefined);
    own.value ??= read ?? null;
  }
}

/** The page's turn, before the work goes on. */
const turn = () => new Promise<void>((done) => setTimeout(done, 0));

const canvas = (w: number, h: number) => {
  const el = document.createElement("canvas");
  [el.width, el.height] = [w, h];
  // Read back to hold its light, so it's kept where it's read from
  return [el, el.getContext("2d", { willReadFrequently: true })!] as const;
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
  return { band, colors };
}

/** A picture ready to draw: yours decoded, or ours on its own canvas. */
type Drawn = ImageBitmap | HTMLCanvasElement;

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
 * The picture as it stands behind the app: drawn, blurred and held to the theme's light, once, in as few pixels as its blur leaves
 * room for. A blur of 0 keeps every pixel of the screen. `on` says whether it's still wanted, as another may be asked for meanwhile.
 */
async function made(
  yours: Blob | undefined,
  blur: number,
  on: () => boolean
): Promise<HTMLCanvasElement | undefined> {
  const ratio = screen.height / screen.width;
  const full = Math.min(MOST, screen.width * devicePixelRatio);
  const w = Math.round(full / Math.max(1, blur / 4));
  const h = Math.round(w * ratio);
  const soft = (blur * w) / screen.width;
  const more = Math.ceil(soft * 2);
  const { band, colors } = wearing();
  const [el, c] = canvas(w, h);
  let pic: Drawn;
  if (yours) {
    pic = await createImageBitmap(yours);
  } else {
    const [paper, p] = canvas(w, h);
    wood(
      p,
      w,
      h,
      (token, light, rich = 1, seen = 1) =>
        `oklch(from ${colors[token]} ${light} ${0.15 * rich} h / ${seen})`
    );
    pic = paper;
    await turn();
  }
  if (!on()) {
    return undefined;
  }
  if (soft) {
    c.filter = `blur(${soft}px)`;
  }
  fit(c, pic, w, h, more);
  if (pic instanceof ImageBitmap) {
    pic.close();
  }
  return (await held(c, w, h, band, on)) ? el : undefined;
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
/** Puts a picture behind the app, over the one there till it's in. */
async function show(yours: Blob | undefined, blur: number) {
  const mine = ++asked;
  const el = await made(yours, blur, () => mine === asked).catch(
    () => undefined
  );
  if (!el || mine !== asked) {
    return;
  }
  const before = document.querySelectorAll(".backdrop");
  el.className = "backdrop";
  el.setAttribute("aria-hidden", "true");
  document.body.prepend(el);
  // Under the one before, which goes as soon as this one has come up over it
  for (const old of before) {
    document.body.prepend(old);
  }
  await Promise.allSettled(el.getAnimations().map((a) => a.finished));
  for (const old of before) {
    old.remove();
  }
}

/**
 * The picture behind the app (ADR-161), ours or yours, as the settings say: made once for a picture, a blur and a theme, then a still
 * layer of its own that no scroll, no resize and no page draws again. None where the system asks for less transparency or for its own
 * colors, nor till the page has shown its rows.
 */
export function watchPicture() {
  const root = document.documentElement;
  const at = src.peek();
  const plain = matchMedia(
    "(prefers-reduced-transparency: reduce), (forced-colors: active)"
  );
  const dark = matchMedia("(prefers-color-scheme: dark)");
  const system = signal(`${plain.matches} ${dark.matches}`);
  const changed = () => (system.value = `${plain.matches} ${dark.matches}`);
  plain.addEventListener("change", changed);
  dark.addEventListener("change", changed);
  // What it's made from: a change of any other setting makes nothing again
  const look = computed(() => {
    const { picture, blur, theme, colors } = settings.value;
    return picture === "none" || system.value.startsWith("true")
      ? ""
      : [picture, blur, theme, colors, system.value].join(" ");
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
    const draw = () => void show(mine ?? undefined, settings.peek().blur);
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
  own.value = kept;
}
