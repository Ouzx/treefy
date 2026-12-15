import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, test } from "vitest";

/**
 * The color themes measured, not guessed: treefy's own (packages/look/tokens.css, its code colors in palettes.css) and each palette
 * palettes.css sets, light and dark, against the contrast the tokens promise (docs/web.md, The look) and the meanings they carry.
 */
const tokens = readFileSync(
  join(import.meta.dirname, "../../../../packages/look/tokens.css"),
  "utf-8"
);
const sheet = readFileSync(join(import.meta.dirname, "palettes.css"), "utf-8");

type Rgba = [number, number, number, number];
type Mode = Record<string, Rgba>;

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
const over = (c: Rgba, ground: Rgba): Rgba => {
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
const ratio = (a: Rgba, b: Rgba) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x! + 0.05) / (y! + 0.05);
};
const hue = (c: Rgba) => {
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
const apart = (a: number, b: number) =>
  Math.min(Math.abs(a - b), 360 - Math.abs(a - b));
/** How far apart two colors look: their distance in OKLab, where 0.02 is about the least an eye tells apart. */
const seen = (a: Rgba, b: Rgba) => {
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
const colorsOf = (block: string) =>
  Object.fromEntries(
    [...block.matchAll(/--([\w-]+):\s*([^;]+);/g)].flatMap(([, n, v]) => {
      const c = color(v!);
      return c ? [[n!, c]] : [];
    })
  ) as Mode;
/** A block's `--name: light-dark(<light>, <dark>)` tokens, as the two modes. */
const pairsOf = (block: string) => {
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
const blocksOf = (name: string) =>
  [...sheet.matchAll(/([^{}]+)\{([^}]*)\}/g)]
    .filter(([, sel]) => sel!.includes(`[data-colors="${name}"]`))
    .map((m) => m[2]!)
    .join("\n");

// treefy's own: the tokens' light, its dark over it (a token the dark leaves, as --teal-fill, keeps its light), and its code colors,
// set on :root here
const [lightBlock, darkBlock] = tokens.split(
  /@media \(prefers-color-scheme: dark\)/
);
const code = pairsOf(/^:root\s*\{([^}]*)\}/m.exec(sheet)?.[1] ?? "");
const treefy = {
  light: { ...colorsOf(lightBlock!), ...code.light },
  dark: {
    ...colorsOf(lightBlock!),
    ...colorsOf(darkBlock!.split(/:root\[data-theme="dark"\]/)[0]!),
    ...code.dark,
  },
};
const names = [
  ...new Set(
    [...sheet.matchAll(/\[data-colors="([a-z]+)"\]/g)].map((m) => m[1]!)
  ),
].filter((n) => n !== "treefy");
const palettes: [string, { light: Mode; dark: Mode }][] = [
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

const TEXT = [
  "fg",
  "fg-2",
  "fg-3",
  "accent",
  "green",
  "red",
  "amber",
  "purple",
  "teal",
  "agent",
];
const GROUNDS = [
  "bg",
  "bg-2",
  "surface",
  "hover",
  "accent-soft",
  "add-bg",
  "del-bg",
];
const CODE = [
  "fg",
  "comment",
  "keyword",
  "string",
  "function",
  "constant",
  "type",
  "tag",
  "invalid",
];
const FILLS = ["accent-fill", "green-fill", "red-fill", "teal-fill"];
const WHITE: Rgba = [255, 255, 255, 1];

describe("color themes: each palette, light and dark, at the contrast the tokens promise, its colors meaning what treefy's do", () => {
  test("a handful of palettes besides treefy's, each setting every color token treefy's light and dark set, and the code's colors", () => {
    expect(names.length).toBeGreaterThanOrEqual(3);
    expect(names.length).toBeLessThanOrEqual(5);
    const wanted = [
      ...Object.keys(colorsOf(lightBlock!)),
      ...CODE.map((c) => `syn-${c}`),
    ];
    for (const n of names) {
      const own = pairsOf(blocksOf(n));
      expect(Object.keys(own.light).toSorted(), n).toEqual(
        [...new Set(wanted)].toSorted()
      );
    }
  });

  for (const [name, modes] of palettes) {
    for (const [mode, t] of Object.entries(modes)) {
      test(`${name}, ${mode}: text 4.5:1 on every ground it sits on, code 4.5:1 on its own, white 4.5:1 on a fill, edges seen`, () => {
        const grounds = Object.fromEntries(
          GROUNDS.map((g) => [g, over(t[g]!, t.surface!)])
        );
        for (const c of TEXT) {
          for (const [g, ground] of Object.entries(grounds)) {
            expect(ratio(t[c]!, ground), `${c} on ${g}`).toBeGreaterThanOrEqual(
              4.5
            );
          }
        }
        for (const c of CODE) {
          for (const g of ["bg", "surface"]) {
            expect(
              ratio(t[`syn-${c}`]!, t[g]!),
              `code ${c} on ${g}`
            ).toBeGreaterThanOrEqual(4.5);
          }
        }
        for (const f of FILLS) {
          expect(ratio(WHITE, t[f]!), `white on ${f}`).toBeGreaterThanOrEqual(
            4.5
          );
        }
        // A divider seen, at about 1.4:1 to the page; a control's edge at 2:1
        expect(ratio(t.border!, t.bg!)).toBeGreaterThanOrEqual(1.25);
        expect(ratio(t["border-2"]!, t.bg!)).toBeGreaterThanOrEqual(2);
        // Your agent's marks by call: each glyph 3:1 on its mark's ground, 12% of its color over the surface; ✗ cut out of red
        for (const c of ["agent", "amber", "red"]) {
          expect(
            ratio(
              t[c]!,
              over([...t[c]!.slice(0, 3), 0.12] as Rgba, t.surface!)
            ),
            c
          ).toBeGreaterThanOrEqual(3);
        }
        expect(ratio(t.surface!, t.red!)).toBeGreaterThanOrEqual(3);
      });

      test(`${name}, ${mode}: green adds, red deletes, amber flags, purple merges, the agent's orchid its own, the accent none of them`, () => {
        const h = (c: string) => hue(t[c]!);
        expect(h("green")).toBeGreaterThanOrEqual(90);
        expect(h("green")).toBeLessThanOrEqual(170);
        expect(apart(h("red"), 0)).toBeLessThanOrEqual(20);
        expect(h("amber")).toBeGreaterThanOrEqual(25);
        expect(h("amber")).toBeLessThanOrEqual(55);
        expect(h("purple")).toBeGreaterThanOrEqual(245);
        expect(h("purple")).toBeLessThanOrEqual(290);
        expect(h("agent")).toBeGreaterThanOrEqual(290);
        expect(h("agent")).toBeLessThanOrEqual(335);
        for (const c of ["green", "red", "amber", "agent"]) {
          expect(
            apart(h("accent"), h(c)),
            `accent and ${c}`
          ).toBeGreaterThanOrEqual(20);
        }
        const agent = t.agent!.join(",");
        for (const [n, v] of Object.entries(t)) {
          if (n !== "agent") {
            expect(v.join(","), n).not.toBe(agent);
          }
        }
      });
    }
  }

  // A palette whose strings and JSON's keys, or a keyword and a type, wore near one color would read as plain text: GitHub's
  // closest two are 0.08 apart
  for (const [name, modes] of palettes) {
    for (const [mode, t] of Object.entries(modes)) {
      test(`${name}, ${mode}: each of the code's roles reads apart from the others`, () => {
        const roles = CODE.filter((c) => c !== "invalid");
        for (const [i, a] of roles.entries()) {
          for (const b of roles.slice(i + 1)) {
            expect(
              seen(t[`syn-${a}`]!, t[`syn-${b}`]!),
              `${a} and ${b}`
            ).toBeGreaterThanOrEqual(0.065);
          }
        }
      });
    }
  }

  test("a swatch of treefy's shows treefy's own colors, the tokens' light and dark", () => {
    const own = pairsOf(blocksOf("treefy"));
    expect(Object.keys(own.light).length).toBeGreaterThan(0);
    for (const [n, v] of Object.entries(own.light)) {
      expect(v, n).toEqual(treefy.light[n]);
      expect(own.dark[n], n).toEqual(treefy.dark[n]);
    }
  });
});
