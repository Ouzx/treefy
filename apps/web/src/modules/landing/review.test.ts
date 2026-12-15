import { describe, expect, it } from "vitest";

import { listed } from "./review.ts";

// orders-api's four changes by the nodes that explain them: the handler's, the store's, a test's and a debug route's
const changes = [
  new Set(["2", "3"]),
  new Set(["4", "5"]),
  new Set<string>(),
  new Set<string>(),
];
const shown = (id: string, wide = false) =>
  changes.map((nodes) => listed(nodes, id, "0", wide));

describe(listed, () => {
  it("lists only a picked node's own changes, as the app's Picked does", () => {
    expect(shown("3")).toStrictEqual([true, false, false, false]);
    expect(shown("5")).toStrictEqual([false, true, false, false]);
    expect(shown("1")).toStrictEqual([false, false, false, false]);
  });

  it("lists every change the flow explains with none picked or its root picked", () => {
    expect(shown("")).toStrictEqual([true, true, false, false]);
    expect(shown("0")).toStrictEqual([true, true, false, false]);
  });

  it("lists the code no node explains for its own row, All or not", () => {
    expect(shown("loose")).toStrictEqual([false, false, true, true]);
    expect(shown("loose", true)).toStrictEqual([false, false, true, true]);
  });

  it("lists every change with All, whatever is picked", () => {
    expect(shown("3", true)).toStrictEqual([true, true, true, true]);
    expect(shown("", true)).toStrictEqual([true, true, true, true]);
  });
});
