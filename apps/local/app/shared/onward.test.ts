import { describe, expect, test } from "vitest";

import { around, onward } from "./onward";

const list = ["a", "b", "c", "d", "e"];
const left =
  (...x: string[]) =>
  (y: string) =>
    x.includes(y);

describe("a check goes on the way you read, and never back", () => {
  test("down, the next one left below; up, the nearest above", () => {
    const at = around(list, 2, left("a", "b", "e"));
    expect(at).toEqual({ above: ["a", "b"], below: ["e"] });
    expect(onward(at, true)).toBe("e");
    expect(onward(at, false)).toBe("b");
  });

  test("the lowest one checked: nowhere, whatever is left above", () => {
    const at = around(list, 4, left("a", "b"));
    expect(onward(at, true)).toBeUndefined();
    expect(at.above).toHaveLength(2);
  });

  test("from a place that's not in the list, between the two beside it", () => {
    const at = around(list, 1.5, left("b", "c"));
    expect(at).toEqual({ above: ["b"], below: ["c"] });
  });
});
