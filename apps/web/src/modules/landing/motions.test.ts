import { describe, expect, it } from "vitest";

import { KEYS, motionOf, stepTo, subtree, twice } from "./motions.ts";

/** A key as the demo hears it, with no modifier unless given. */
const press = (key: string, mods: Partial<KeyboardEvent> = {}) =>
  motionOf({
    altKey: false,
    ctrlKey: false,
    key,
    metaKey: false,
    shiftKey: false,
    ...mods,
  });

describe("the tree motions the review demo takes", () => {
  it("names the app's keys: W and S move, Space marks, Enter and Backspace go by twos", () => {
    expect(KEYS).toStrictEqual({
      down: "s",
      mark: " ",
      markNode: "Enter",
      unmarkNode: "Backspace",
      up: "w",
    });
  });

  it("reads a key as its motion, in either case", () => {
    expect(press("w")).toBe("up");
    expect(press("S")).toBe("down");
    expect(press(" ")).toBe("mark");
    expect(press("Enter")).toBe("markNode");
    expect(press("Backspace")).toBe("unmarkNode");
  });

  it("leaves a chord with Ctrl, Alt, ⌘ or Shift, and any other key, to the browser", () => {
    expect(press("s", { ctrlKey: true })).toBeUndefined();
    expect(press("Enter", { metaKey: true })).toBeUndefined();
    expect(press("Backspace", { altKey: true })).toBeUndefined();
    expect(press("Enter", { shiftKey: true })).toBeUndefined();
    expect([press("a"), press("ArrowDown")]).toStrictEqual([
      undefined,
      undefined,
    ]);
  });

  it("counts a press as the second of two only on the same thing, within 400 ms", () => {
    expect(twice(undefined, "Enter 2", 100)).toBeFalsy();
    expect(twice({ at: 100, what: "Enter 2" }, "Enter 2", 500)).toBeTruthy();
    expect(twice({ at: 100, what: "Enter 2" }, "Enter 2", 501)).toBeFalsy();
    expect(twice({ at: 100, what: "Enter 2" }, "Enter 3", 200)).toBeFalsy();
    expect(twice({ at: 100, what: "Enter 2" }, "Backspace 2", 200)).toBeFalsy();
  });

  it("steps W and S along the rows and stops at the ends; from none picked, the first going down, the last going up", () => {
    expect([stepTo(4, -1, true), stepTo(4, -1, false)]).toStrictEqual([0, 3]);
    expect(stepTo(4, 1, true)).toBe(2);
    expect(stepTo(4, 1, false)).toBe(0);
    expect(stepTo(4, 3, true)).toBeUndefined();
    expect(stepTo(4, 0, false)).toBeUndefined();
  });

  it("takes a whole node as the node and every row under it", () => {
    // Retries; 1. (removed); 1.; 2.; └ offline; 3.
    const depths = [0, 1, 1, 1, 2, 1];
    expect(subtree(depths, 0)).toStrictEqual([0, 1, 2, 3, 4, 5]);
    expect(subtree(depths, 3)).toStrictEqual([3, 4]);
    expect(subtree(depths, 4)).toStrictEqual([4]);
    expect(subtree(depths, 5)).toStrictEqual([5]);
  });
});
