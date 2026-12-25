import { expect, test } from "vitest";

import { dateOf, dayAt, long, weekOf } from "./words";

test("how long, in hours and minutes, a part of a minute left out", () => {
  expect(
    [0, 59_999, 60_000, 24.9 * 60_000, 65 * 60_000, 754 * 60_000].map(long)
  ).toEqual(["0m", "0m", "1m", "24m", "1h 05m", "12h 34m"]);
});

test("a week from its Monday, over a month's and a year's end, and the ones before", () => {
  // A Friday, and the Sunday that ends its week
  for (const day of ["2027-01-01", "2027-01-03"]) {
    expect(weekOf(dateOf(day))).toEqual([
      "2026-12-28",
      "2026-12-29",
      "2026-12-30",
      "2026-12-31",
      "2027-01-01",
      "2027-01-02",
      "2027-01-03",
    ]);
  }
  expect(weekOf(dateOf("2027-01-04"), 1)[0]).toBe("2026-12-28");
  expect(dayAt(dateOf("2026-03-29"))).toBe("2026-03-29");
});
