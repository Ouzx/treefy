import { describe, expect, test } from "vitest";

import {
  apart,
  blocksOf,
  colorsOf,
  hue,
  lightBlock,
  names,
  over,
  PALETTES,
  pairsOf,
  ratio,
  seen,
  treefy,
} from "./palettes.fixture";
import type { Rgba } from "./palettes.fixture";

/**
 * The color themes measured, not guessed: treefy's own (packages/look/tokens.css, its code colors in palettes.css) and each palette
 * palettes.css sets, light and dark, against the contrast the tokens promise (docs/web.md, The look) and the meanings they carry.
 */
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

  for (const [name, modes] of PALETTES) {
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
        // An HTTP method's sign: its color on 8% of itself (packages/look/marks.css), on each ground its row or its words lie on
        for (const c of ["fg-2", "accent", "teal", "purple"]) {
          for (const g of ["bg", "bg-2", "surface"]) {
            const sign = over([...t[c]!.slice(0, 3), 0.08] as Rgba, t[g]!);
            expect(
              ratio(t[c]!, sign),
              `${c}'s sign on ${g}`
            ).toBeGreaterThanOrEqual(4.5);
          }
        }
        expect(ratio(t.bg!, t["fg-2"]!)).toBeGreaterThanOrEqual(4.5);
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
  for (const [name, modes] of PALETTES) {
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
