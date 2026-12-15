import { describe, expect, test } from "vitest";

import { moveTo, nestOf, siblingsOf } from "./order";
import type { Node } from "./order";

const list = [
  { name: "tea-timer" },
  { name: "harbor-api", parent: "harbor-root" },
  { name: "harbor-root" },
  { name: "harbor-web", parent: "harbor-root" },
  { name: "vendored", parent: "harbor-web" },
  { name: "lone-sub", parent: "not-listed" },
];
/** A forest as lines, a step of two spaces a level. */
const shape = (nodes: Node[], depth = 0): string[] =>
  nodes.flatMap((n) => [
    `${"  ".repeat(depth)}${n.name}`,
    ...shape(n.kids, depth + 1),
  ]);

describe("nestOf: the projects as the switcher lists them", () => {
  test("each submodule under its superproject, one step a level; the roots, and each level's siblings, in the list's order", () => {
    expect(shape(nestOf(list))).toEqual([
      "tea-timer",
      "harbor-root",
      "  harbor-api",
      "  harbor-web",
      "    vendored",
      "lone-sub",
    ]);
  });

  test("a submodule whose superproject isn't listed stays a root; many roots, each with its own", () => {
    expect(
      shape(
        nestOf([
          { name: "b-web", parent: "b" },
          { name: "a" },
          { name: "b" },
          { name: "a-api", parent: "a" },
        ])
      )
    ).toEqual(["a", "  a-api", "b", "  b-web"]);
    expect(shape(nestOf([{ name: "x", parent: "y" }]))).toEqual(["x"]);
  });
});

describe("moveTo and siblingsOf: a project moved among its siblings, its submodules with it", () => {
  test("a root moves with its submodules, and the order kept is the list as shown", () => {
    expect(siblingsOf(list, "tea-timer")).toEqual([
      "tea-timer",
      "harbor-root",
      "lone-sub",
    ]);
    expect(moveTo(list, "tea-timer", 1)).toEqual([
      "harbor-root",
      "harbor-api",
      "harbor-web",
      "vendored",
      "tea-timer",
      "lone-sub",
    ]);
    expect(moveTo(list, "harbor-root", 2)).toEqual([
      "tea-timer",
      "lone-sub",
      "harbor-root",
      "harbor-api",
      "harbor-web",
      "vendored",
    ]);
  });

  test("a submodule moves among its siblings only; past either end, or where it is, it doesn't move", () => {
    expect(siblingsOf(list, "harbor-web")).toEqual([
      "harbor-api",
      "harbor-web",
    ]);
    expect(moveTo(list, "harbor-web", 0)).toEqual([
      "tea-timer",
      "harbor-root",
      "harbor-web",
      "vendored",
      "harbor-api",
      "lone-sub",
    ]);
    expect(moveTo(list, "harbor-web", 2)).toBeUndefined();
    expect(moveTo(list, "harbor-api", -1)).toBeUndefined();
    expect(moveTo(list, "vendored", 0)).toBeUndefined();
    expect(moveTo(list, "nowhere", 0)).toBeUndefined();
  });
});
