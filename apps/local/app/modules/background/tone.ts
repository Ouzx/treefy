// A picture's light held to the band a theme's words are read on (ADR-161), whatever the picture: its hues stay, its light doesn't

export type Rgb = readonly [r: number, g: number, b: number];
/** The least and the most light a pixel may have, 0 to 1, as WCAG counts it. */
export type Band = readonly [low: number, high: number];

/** A channel's light, by its byte. */
const LIGHT = Float64Array.from({ length: 256 }, (_, i) => {
  const x = i / 255;
  return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
});
/** And back, by the light in 4,096ths: between two bytes, as the rest of it is dithered. */
const BYTE = Float32Array.from({ length: 4097 }, (_, i) => {
  const x = i / 4096;
  return 255 * (x <= 0.0031308 ? x * 12.92 : 1.055 * x ** (1 / 2.4) - 0.055);
});
const [R, G, B] = [0.2126, 0.7152, 0.0722];

/** How light a color is, 0 to 1. */
export const lightOf = ([r, g, b]: Rgb) =>
  R * LIGHT[r]! + G * LIGHT[g]! + B * LIGHT[b]!;

/**
 * The band of a theme, by a ground its words are measured on (shared/palettes.test.ts), the farthest from the page's own: on a dark
 * theme nothing under words is lighter, on a light one nothing darker.
 */
export const bandOf = (ground: Rgb, words: Rgb): Band =>
  lightOf(words) > lightOf(ground)
    ? [0, lightOf(ground)]
    : [lightOf(ground), 1];

/** How much of its color a pixel keeps, of the most its new light has room for. */
const RICH = 0.95;

/**
 * Holds pixels to a band, in place, a run of rows at a time, each as much seen through as it was: each keeps its order of light, dark to light, and its hue, as rich among
 * the colors of its new light as it was among those of its own. A part of a level is spread as noise, as so few levels of dark would
 * show as steps.
 */
export function tone(px: Uint8ClampedArray, [low, high]: Band, start = 0) {
  let seed = Math.imul(start + 1, 0x9e_37_79_b1) | 1;
  for (let i = 0; i < px.length; i += 4) {
    const r = LIGHT[px[i]!]!;
    const g = LIGHT[px[i + 1]!]!;
    const b = LIGHT[px[i + 2]!]!;
    const was = R * r + G * g + B * b;
    // The root is near the eye's own scale: a picture's middle stays its middle
    const now = low + (high - low) * Math.sqrt(was);
    const top = Math.max(r, g, b);
    const least = Math.min(r, g, b);
    let k = 0;
    if (top > least) {
      // How far each channel may stand from the light, so that all stay in 0 to 1
      const room = Math.min((1 - now) / (top - was), now / (was - least));
      // By its bytes, nearer the eye, and less for a dark one: what's nearly black has no color to speak of
      const most = Math.max(px[i]!, px[i + 1]!, px[i + 2]!);
      const few = Math.min(px[i]!, px[i + 1]!, px[i + 2]!);
      k = room * ((most - few) / (most + 70)) * RICH;
    }
    // xorshift: a plain one's rows would show as stripes
    seed ^= seed << 13;
    seed ^= seed >>> 17;
    seed ^= seed << 5;
    const noise = (seed >>> 0) / 4_294_967_296 - 0.5;
    px[i] = level(now + k * (r - was), noise);
    px[i + 1] = level(now + k * (g - was), noise);
    px[i + 2] = level(now + k * (b - was), noise);
  }
}
const level = (light: number, noise: number) =>
  BYTE[Math.round(Math.min(1, Math.max(0, light)) * 4096)]! + noise;
