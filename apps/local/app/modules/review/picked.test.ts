import { describe, expect, test } from "vitest";

import type { Commit } from "../../types";
import { pickOf, picked } from "./picked";

const c = (rev: string): Commit => ({
  rev,
  short: rev.slice(0, 7),
  subject: rev,
  author: "a",
  date: "2026-11-28T10:00:00Z",
});
const list = [c("c1"), c("c2"), c("c3")];

describe("picking a branch's commits", () => {
  test("pickOf: one commit by itself; a range from the one before its first, or the base, to its last, whichever way it was picked", () => {
    expect([
      pickOf(1, 1, "b", list),
      pickOf(0, 2, "b", list),
      pickOf(2, 1, "b", list),
    ]).toEqual(["c2", "b..c3", "c1..c3"]);
  });

  test("picked: a pick back as the commits it holds, first to last; none for all, or for a pick of no commit here", () => {
    expect([
      picked(undefined, "b", list),
      picked("c2", "b", list),
      picked("b..c3", "b", list),
      picked("c1..c3", "b", list),
      picked("x..c3", "b", list),
      picked("zz", "b", list),
    ]).toEqual([undefined, [1, 1], [0, 2], [1, 2], undefined, undefined]);
  });
});
