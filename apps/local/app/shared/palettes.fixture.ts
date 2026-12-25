import { readFileSync } from "node:fs";
import { join } from "node:path";

/** The color themes as their sheets set them, for the tests that measure them: each palette, light and dark, by its tokens. */
const tokens = readFileSync(
  join(import.meta.dirname, "../../../../packages/look/tokens.css"),
  "utf-8"
);
const sheet = readFileSync(join(import.meta.dirname, "palettes.css"), "utf-8");

export type Rgba = [number, number, number, number];
export type Mode = Record<string, Rgba>;

const color = (v: string): Rgba | undefined => {
  const hex = /^#([0-9a-f]{6})$/i.exec(v.trim());
  if (hex) {
    const h = hex[1]!;
    const [r, g, b] = [0, 2, 4].map((i) =>
      Number.parseInt(h.slice(i, i + 2), 16)
    );
    return [r!, g!, b!, 1];
  }
  const rgb = /^rgba?\(([^)]+)\)$/.exec(v.trim());
  if (rgb) {
    const [r, g, b, a = 1] = rgb[1]!.split(",").map(Number);
    return [r!, g!, b!, a];
  }
  return undefined;
};
/** A color over its ground, as the page draws a translucent one. */
export const over = (c: Rgba, ground: Rgba): Rgba => {
  const [r, g, b, a] = c;
  const mix = (x: number, y: number) => x * a + y * (1 - a);
  return [mix(r, ground[0]), mix(g, ground[1]), mix(b, ground[2]), 1];
};
const lum = (c: Rgba) => {
  const [r, g, b] = c.slice(0, 3).map((v) => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
export const ratio = (a: Rgba, b: Rgba) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};
export const hue = (c: Rgba) => {
  const [r, g, b] = c.slice(0, 3).map((v) => v / 255) as [
    number,
    number,
    number,
  ];
  const max = Math.max(r, g, b);
  const d = max - Math.min(r, g, b);
  const h =
    max === r
      ? ((g - b) / d) % 6
      : max === g
        ? (b - r) / d + 2
        : (r - g) / d + 4;
  return (h * 60 + 360) % 360;
};
/** How far apart two hues are around the wheel. */
export const apart = (a: number, b: number) =>
  Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
/** How far apart two colors look: their distance in OKLab, where 0.02 is about the least an eye tells apart. */
export const seen = (a: Rgba, b: Rgba) => {
  const lab = (c: Rgba) => {
    const [r, g, bl] = c.slice(0, 3).map((v) => {
      const x = v / 255;
      return x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4;
    }) as [number, number, number];
    const l = Math.cbrt(0.4122215 * r + 0.5363325 * g + 0.051446 * bl);
    const m = Math.cbrt(0.2119035 * r + 0.6806995 * g + 0.107397 * bl);
    const s = Math.cbrt(0.0883025 * r + 0.2817188 * g + 0.6299787 * bl);
    return [
      0.2104543 * l + 0.7936178 * m - 0.0040721 * s,
      1.9779985 * l - 2.4285922 * m + 0.4505937 * s,
      0.025904 * l + 0.7827718 * m - 0.8086758 * s,
    ];
  };
  const [x, y] = [lab(a), lab(b)];
  return Math.hypot(x[0]! - y[0]!, x[1]! - y[1]!, x[2]! - y[2]!);
};

/** A block's colors: `--name: <color>`, each a token. */
export const colorsOf = (block: string) =>
  Object.fromEntries(
    [...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].flatMap(([, n, v]) => {
      const c = color(v!);
      return c ? [[n!, c]] : [];
    })
  ) as Mode;
/** A block's `--name: light-dark(<light>, <dark>)` tokens, as the two modes. */
export const pairsOf = (block: string) => {
  const light: Mode = {};
  const dark: Mode = {};
  for (const [, n, a, b] of block.matchAll(
    /--([\w-]+):\s*light-dark\(\s*(#[0-9a-f]{6}|rgba?\([^)]*\)),\s*(#[0-9a-f]{6}|rgba?\([^)]*\))\s*\);/gi
  )) {
    light[n!] = color(a!)!;
    dark[n!] = color(b!)!;
  }
  return { light, dark };
};
/** The rules of the sheet whose selector names a palette, by its name. */
export const blocksOf = (name: string) =>
  [...sheet.matchAll(/([^{}]+)\{([^}]*)\}/g)]
    .filter(([, sel]) => sel!.includes(`[data-colors="${name}"]`))
    .map((m) => m[2]!)
    .join("\n");

// treefy's own: the tokens' light, its dark over it (a token the dark leaves, as --teal-fill, keeps its light), and its code colors,
// set on :root here
export const [lightBlock, darkBlock] = tokens.split(
  /@media \(prefers-color-scheme: dark\)/
);
const code = pairsOf(/^:root\s*\{([^}]*)\}/m.exec(sheet)?.[1] ?? "");
export const treefy = {
  light: { ...colorsOf(lightBlock!), ...code.light },
  dark: {
    ...colorsOf(lightBlock!),
    ...colorsOf(darkBlock!.split(/:root\[data-theme="dark"\]/)[0]!),
    ...code.dark,
  },
};
export const names = [
  ...new Set(
    [...sheet.matchAll(/\[data-colors="([a-z]+)"\]/g)].map((m) => m[1]!)
  ),
].filter((n) => n !== "treefy");
export const PALETTES: [string, { light: Mode; dark: Mode }][] = [
  ["treefy", treefy],
  ...names.map((n): [string, { light: Mode; dark: Mode }] => {
    const own = pairsOf(blocksOf(n));
    return [
      n,
      {
        light: { ...treefy.light, ...own.light },
        dark: { ...treefy.dark, ...own.dark },
      },
    ];
  }),
];
