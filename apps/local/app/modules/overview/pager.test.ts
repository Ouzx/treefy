import { describe, expect, test } from "vitest";

import { pageOf } from "./pager";

describe("pageOf: every list in the app, 5 at first, then 10 a page (round 13)", () => {
  const n = (count: number) => Array.from({ length: count }, (_, i) => i + 1);

  test("22 rows are 1–5, 6–15 and 16–22", () => {
    expect(pageOf(n(22), 0)).toEqual({
      rows: n(5),
      page: 0,
      pages: 3,
      from: 0,
    });
    expect(pageOf(n(22), 1)).toEqual({
      rows: n(15).slice(5),
      page: 1,
      pages: 3,
      from: 5,
    });
    expect(pageOf(n(22), 2)).toEqual({
      rows: n(22).slice(15),
      page: 2,
      pages: 3,
      from: 15,
    });
  });

  test("one page while the rows fit the first; a page past the end shows the last, as a list that shrank does", () => {
    expect(pageOf(n(5), 0).pages).toBe(1);
    expect(pageOf(n(6), 0).pages).toBe(2);
    expect(pageOf([], 0)).toEqual({
      rows: [],
      page: 0,
      pages: 1,
      from: 0,
    });
    expect(pageOf(n(8), 4)).toEqual({
      rows: [6, 7, 8],
      page: 1,
      pages: 2,
      from: 5,
    });
  });

  test("an inbox section of ten shows five, then the other five", () => {
    expect(pageOf(n(10), 0).rows).toEqual(n(5));
    expect(pageOf(n(10), 1).rows).toEqual([6, 7, 8, 9, 10]);
  });
});
