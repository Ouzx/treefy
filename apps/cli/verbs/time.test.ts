import { scratch } from "@treefy/core/test/fixture";
import { addTime } from "@treefy/local/shared/time";
import { beforeEach, expect, test } from "vitest";

import { run } from "../commands";

const MIN = 60_000;
const at = (day: number, hour: number) =>
  new Date(2026, 11, day, hour).getTime();
const NOW = at(28, 0);
const lid = {
  project: "kettle",
  top: "/work/kettle",
  entry: "branch:wt/lid",
  name: "wt/lid",
  prs: [{ number: 12, title: "A lid that whistles" }],
};
const said = async (...words: string[]) =>
  run(words, { dir: scratch(), stdin: async () => "" });

beforeEach(() => {
  process.env.XDG_DATA_HOME = scratch();
  addTime(lid, [[at(21, 9), at(21, 9) + 65 * MIN]], NOW);
  addTime(
    { ...lid, entry: "branch:wt/spout", name: "wt/spout", prs: [] },
    [[at(22, 9), at(22, 9) + 5 * MIN]],
    NOW
  );
});

test("time: the days of a span, what was read on each and how long; as JSON, the app's own sheet", async () => {
  const { text, code } = await said(
    "time",
    "--from",
    "2026-12-21",
    "--to",
    "2026-12-27"
  );
  expect(code).toBe(0);
  expect(text).toBe(`1h 10m read, 2026-12-21 to 2026-12-27.
2026-12-21, 1h 05m
- 1h 05m, kettle#12 A lid that whistles (wt/lid)
2026-12-22, 5m
- 5m, kettle wt/spout
`);
  const json = JSON.parse(
    (await said("time", "--from", "2026-12-22", "--to", "2026-12-22", "--json"))
      .text
  );
  expect(json).toEqual([
    {
      day: "2026-12-22",
      ms: 5 * MIN,
      changes: [
        {
          project: "kettle",
          top: "/work/kettle",
          entry: "branch:wt/spout",
          name: "wt/spout",
          prs: [],
          ms: 5 * MIN,
        },
      ],
    },
  ]);
});

test("time: none told is the week to today, one with nothing read says so, and a day that isn't one is refused", async () => {
  expect(
    (await said("time", "--from", "2020-01-01", "--to", "2020-01-07")).text
  ).toBe("Nothing read, 2020-01-01 to 2020-01-07.\n");
  expect((await said("time")).text).toMatch(
    /\d{4}-\d\d-\d\d to \d{4}-\d\d-\d\d\.\n/
  );
  await expect(said("time", "--from", "yesterday")).rejects.toThrow(
    "yesterday is no day"
  );
});
