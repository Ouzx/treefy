import { describe, expect, test } from "vitest";

import { pageOf } from "./pager";

describe("pageOf: a list shown a page at a time, the first page its own size", () => {
  const n = (count: number) => Array.from({ length: count }, (_, i) => i + 1);

  test("5 at first, then 10 a page: 22 rows are 1–5, 6–15 and 16–22", () => {
    expect(pageOf(n(22), 0, 5, 10)).toEqual({
      rows: n(5),
      page: 0,
      pages: 3,
      from: 0,
    });
    expect(pageOf(n(22), 1, 5, 10)).toEqual({
      rows: n(15).slice(5),
      page: 1,
      pages: 3,
      from: 5,
    });
    expect(pageOf(n(22), 2, 5, 10)).toEqual({
      rows: n(22).slice(15),
      page: 2,
      pages: 3,
      from: 15,
    });
  });

  test("one page while the rows fit the first; a page past the end shows the last, as a list that shrank does", () => {
    expect(pageOf(n(5), 0, 5, 10).pages).toBe(1);
    expect(pageOf(n(6), 0, 5, 10).pages).toBe(2);
    expect(pageOf([], 0, 5, 10)).toEqual({
      rows: [],
      page: 0,
      pages: 1,
      from: 0,
    });
    expect(pageOf(n(8), 4, 5, 10)).toEqual({
      rows: [6, 7, 8],
      page: 1,
      pages: 2,
      from: 5,
    });
  });

  test("ten a page from the start, as the inbox's sections take them", () => {
    expect(pageOf(n(10), 0, 10, 10).pages).toBe(1);
    expect(pageOf(n(25), 2, 10, 10).rows).toEqual([21, 22, 23, 24, 25]);
  });
});
