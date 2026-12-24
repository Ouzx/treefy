import { describe, expect, test } from "vitest";

import {
  heldAt,
  leftLines,
  lineOf,
  mergeOrder,
  SAYS,
  saysOf,
  waitsOf,
} from "../src";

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

  test("ones that wait for each other come where they'd be if they didn't, and what waits for one of them after it", () => {
    const loop = [work("a", 2, ["b"]), work("b", 3, ["a"])];
    expect(ids(mergeOrder([work("x", 1, ["a"]), ...loop]))).toBe("a x b");
    expect(ids(mergeOrder([...loop, work("last", 9)]))).toBe("a b last");
    // Three round, each through the next
    expect(
      ids(
        mergeOrder([
          work("a", 1, ["b"]),
          work("b", 2, ["c"]),
          work("c", 3, ["a"]),
          work("x", 0, ["c"]),
        ])
      )
    ).toBe("a b c x");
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

test("a branch's line is its own, else its task's, else the first by name of the others'; a task waits for what any of them says", () => {
  const line = (branch: string, after: string[] = []) => ({
    after,
    entry: `branch:${branch}`,
    repos: [],
    says: branch,
    written: "",
  });
  const links = { b: "a", c: "a", d: "a" };
  const said = {
    lines: [line("d", ["x"]), line("c", ["y"]), line("z")],
    links,
  };
  expect(lineOf(said, "d")?.says).toBe("d");
  expect(lineOf(said, "b")?.says).toBe("c");
  expect(
    lineOf({ ...said, lines: [...said.lines, line("a")] }, "b")?.says
  ).toBe("a");
  expect(waitsOf(said, "a")).toEqual(["y", "x"]);
  expect(lineOf(said, "other")).toBeUndefined();
});

test("what was said of a change holds while each of its commits is one it was said of: a repo merged and gone changes nothing", () => {
  expect(heldAt("a,b,c", "a,b,c")).toBe(true);
  expect(heldAt("a,b,c", "a,c")).toBe(true);
  expect(heldAt("a,b", "a,d")).toBe(false);
  expect(heldAt("a", "a,b")).toBe(false);
  expect(heldAt("a", "")).toBe(false);
});
