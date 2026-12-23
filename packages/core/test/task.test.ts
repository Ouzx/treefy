import { describe, expect, test } from "vitest";

import { leftLines, mergeOrder, SAYS, saysOf } from "../src";

const work = (
  id: string,
  size: number,
  after: string[] = [],
  draft = false
) => ({
  id,
  size,
  after,
  ...(draft && { draft }),
});
const ids = (all: { id: string }[]) => all.map((x) => x.id).join(" ");

describe("the merge order", () => {
  test("the smallest first, a draft last, and none before what it waits for", () => {
    expect(ids(mergeOrder([work("b", 9), work("a", 9), work("c", 2)]))).toBe(
      "c a b"
    );
    expect(
      ids(mergeOrder([work("draft", 1, [], true), work("big", 900)]))
    ).toBe("big draft");
    expect(
      ids(
        mergeOrder([
          work("top", 1, ["mid"]),
          work("mid", 2, ["low"]),
          work("low", 99),
        ])
      )
    ).toBe("low mid top");
  });

  test("one that waits for a draft comes after it, though it is ready itself", () => {
    expect(
      ids(mergeOrder([work("top", 1, ["low"]), work("low", 5, [], true)]))
    ).toBe("low top");
  });

  test("what isn't in the list holds nothing, and two that wait for each other still come out", () => {
    expect(ids(mergeOrder([work("a", 1, ["merged long ago"])]))).toBe("a");
    expect(ids(mergeOrder([work("b", 2, ["a"]), work("a", 1, ["b"])]))).toBe(
      "a b"
    );
  });
});

test("a line's sentence is one, in the room the list has", () => {
  expect(saysOf("  An empty batch is no longer sent. ")).toBe(
    "An empty batch is no longer sent."
  );
  expect(() => saysOf(" ")).toThrow("--says is empty");
  expect(() => saysOf("One.\nTwo.")).toThrow("over several lines");
  expect(() => saysOf("x".repeat(SAYS + 1))).toThrow(`${SAYS + 1} characters`);
});

test("what's left reads a line a thing, how to settle it after it, and what it's about under it", () => {
  expect(
    leftLines([
      { text: "No tour", how: "write one" },
      { text: "2 open flags", items: ["a", "b"] },
    ])
  ).toEqual(["- No tour: write one", "- 2 open flags", "  - a", "  - b"]);
});
