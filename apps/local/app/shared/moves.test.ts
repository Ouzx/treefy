import { describe, expect, test } from "vitest";

import { respaced, spaceOnly } from "./moves";

describe("whitespace: changes that only move spaces", () => {
  test("a hunk whose removed and added lines are the same but for whitespace", () => {
    expect(spaceOnly(["-  a = 1", "-b", "+    a = 1", "+  b", " c"])).toBe(
      true
    );
    expect(spaceOnly(["-a = 1", "+a = 2"])).toBe(false);
    expect(spaceOnly([" a"])).toBe(false);
  });

  test("respaced: in a run of removed lines and the added ones after it, each pair the same but for whitespace, the added line by its removed one", () => {
    expect([...respaced(["-  a", "-x = 1", "+    a", "+x = 2", " c"])]).toEqual(
      [[2, 0]]
    );
  });
});
