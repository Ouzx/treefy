import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, test } from "vitest";

import { over, PALETTES, ratio } from "../../shared/palettes.fixture";
import type { Rgba } from "../../shared/palettes.fixture";
import { bandOf, tone } from "./tone";
import type { Rgb } from "./tone";

/** How much of its own color a surface keeps over the picture, as shared/base.css sets it. */
const sheet = readFileSync(
  join(import.meta.dirname, "../../shared/base.css"),
  "utf-8"
);
const veil = (name: string) =>
  Number(
    new RegExp(`--${name}: color-mix\\(in srgb, var\\([\\w-]+\\) (\\d+)%`).exec(
      sheet.slice(sheet.indexOf("[data-picture]"))
    )![1]
  ) / 100;

/** Pictures as hard as one gets: white, black, loud stripes of pure colors, and every color a photo may have. */
const PICTURES: Record<string, Rgb[]> = {
  white: [[255, 255, 255]],
  black: [[0, 0, 0]],
  loud: [
    [255, 0, 0],
    [0, 255, 0],
    [0, 0, 255],
    [255, 255, 0],
    [0, 255, 255],
    [255, 0, 255],
  ],
  photo: Array.from({ length: 4096 }, (_, i) => [
    (i & 15) * 17,
    ((i >> 4) & 15) * 17,
    ((i >> 8) & 15) * 17,
  ]),
};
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
const rgb = (c: Rgba): Rgb => [c[0], c[1], c[2]];

/** A picture as the app shows it in a theme. */
function shown(picture: Rgb[], t: Record<string, Rgba>) {
  const px = new Uint8ClampedArray(picture.flatMap((c) => [...c, 255]));
  tone(px, bandOf(rgb(t.hover!), rgb(t.fg!)));
  return picture.map((_, i): Rgba => [
    px[i * 4]!,
    px[i * 4 + 1]!,
    px[i * 4 + 2]!,
    1,
  ]);
}

describe("words over a picture, whatever the picture, in every palette", () => {
  for (const [name, modes] of PALETTES) {
    for (const [mode, t] of Object.entries(modes)) {
      for (const [what, picture] of Object.entries(PICTURES)) {
        const all = shown(picture, t);

        test(`${name}, ${mode}, a ${what} one: 4.5:1 on the bare picture, and on a picked row over it`, () => {
          for (const c of TEXT) {
            const least = Math.min(
              ...all.flatMap((p) => [
                ratio(t[c]!, p),
                ratio(
                  t[c]!,
                  over(t["accent-soft"]!, veiled(t["bg-2"]!, p, veil("side")))
                ),
              ])
            );
            // The noise that hides the steps is half a level: a hair of it
            expect(least, c).toBeGreaterThanOrEqual(4.45);
          }
        });

        test(`${name}, ${mode}, a ${what} one: what's read has no less than it has on a card, a side or the page today`, () => {
          for (const c of ["fg", "fg-2", "fg-3"]) {
            const today = Math.min(
              ...["bg", "bg-2", "surface"].map((g) => ratio(t[c]!, t[g]!))
            );
            const least = Math.min(
              ...all.map((p) => ratio(t[c]!, veiled(t.bg!, p, veil("page"))))
            );
            expect(least, c).toBeGreaterThanOrEqual(today - 0.1);
          }
        });
      }
    }
  }
});
/** An SVG's colors are held one by one, then lie on one another, part seen through (sheets.ts): what's between two is held too. */
describe("words over one color of a picture laid on another, in every palette", () => {
  for (const [name, modes] of PALETTES) {
    for (const [mode, t] of Object.entries(modes)) {
      test(`${name}, ${mode}: 4.5:1`, () => {
        const all = shown([...PICTURES.loud!, [0, 0, 0], [255, 255, 255]], t);
        const mixed = all.flatMap((a) =>
          all.flatMap((b) =>
            [0.25, 0.5, 0.75].map((part) => veiled(a, b, part))
          )
        );
        for (const c of TEXT) {
          expect(
            Math.min(...mixed.map((p) => ratio(t[c]!, p))),
            c
          ).toBeGreaterThanOrEqual(4.45);
        }
      });
    }
  }
});
const veiled = (veil: Rgba, picture: Rgba, part: number) =>
  over([veil[0], veil[1], veil[2], part], picture);

test("a picture keeps its order of light and its hues, and a gray stays gray", () => {
  const px = new Uint8ClampedArray([
    20, 20, 20, 255, 120, 120, 120, 255, 230, 230, 230, 255, 40, 60, 200, 255,
  ]);
  tone(px, [0, 0.02]);
  expect(px[0]!).toBeLessThan(px[4]!);
  expect(px[4]!).toBeLessThan(px[8]!);
  expect(
    Math.max(px[4]!, px[5]!, px[6]!) - Math.min(px[4]!, px[5]!, px[6]!)
  ).toBeLessThanOrEqual(1);
  expect(px[14]!).toBeGreaterThan(px[13]!);
  expect(px[13]!).toBeGreaterThanOrEqual(px[12]!);
});
