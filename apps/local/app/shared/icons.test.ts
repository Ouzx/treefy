import { toChildArray } from "preact";
import type { VNode } from "preact";
import { expect, test } from "vitest";

import * as icons from "./icons";

const { MOVES } = icons;
/** Each drawing by the name its motion goes by, with its parts. */
const parts = new Map(
  Object.values(icons).flatMap((x) => {
    if (typeof x !== "function" || x.length !== 1) {
      return [];
    }
    const svg = (x as (p: object) => VNode<Record<string, unknown>>)({
      path: "src/tea.ts",
      state: "open",
    });
    const inner = svg.props.children as VNode<{ children?: VNode[] }>;
    return typeof svg.props["data-i"] === "string"
      ? [
          [
            svg.props["data-i"],
            toChildArray(
              typeof inner.type === "string" ? inner : inner.props.children
            ).length,
          ] as const,
        ]
      : [];
  })
);

test("each icon's motion is of parts it has, and each has a name of its own", () => {
  expect(MOVES.size).toBeGreaterThan(45);
  expect([...parts.keys()].sort()).toEqual([...MOVES.keys()].sort());
  for (const [name, { moves }] of MOVES) {
    for (const k of moves.flatMap((m) => m.on)) {
      expect(k, name).toBeLessThan(parts.get(name)!);
    }
  }
});

test("an icon ends as it stands, within a second, and moves nothing that lays the page out", () => {
  for (const [name, { moves }] of MOVES) {
    for (const { frames, ms = 420, at = 0 } of moves) {
      const last = frames.at(-1)!;
      expect(last.transform ?? "none", name).toBe("none");
      expect(last.opacity ?? 1, name).toBe(1);
      expect(last.strokeDashoffset ?? 0, name).toBe(0);
      expect(at + ms, name).toBeLessThanOrEqual(1000);
      for (const f of frames.flatMap((x) => Object.keys(x))) {
        expect([
          "transform",
          "transformOrigin",
          "opacity",
          "strokeDasharray",
          "strokeDashoffset",
          "offset",
          "easing",
        ]).toContain(f);
      }
    }
  }
});

test("one that only tells never plays: a PR's state, a warning, a grade", () => {
  const { Alert, Info, MergeIcon } = icons;
  for (const still of [Alert({}), Info({}), MergeIcon({ still: true })]) {
    expect(
      (still as VNode<Record<string, unknown>>).props["data-i"]
    ).toBeUndefined();
  }
});
