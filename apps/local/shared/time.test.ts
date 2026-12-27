import {
  existsSync,
  readFileSync,
  statSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";

import { scratch } from "@treefy/core/test/fixture";
import { beforeEach, describe, expect, test } from "vitest";

import { addTime, dayOf, sheet, timeOf } from "./time";

const MIN = 60_000;
/** A moment of a day here, whatever the computer's time zone. */
const at = (day: number, hour: number, minute = 0) =>
  new Date(2026, 11, day, hour, minute).getTime();
const lid = {
  project: "kettle",
  top: "/work/kettle",
  entry: "branch:wt/lid",
  name: "wt/lid",
  prs: [{ number: 12, title: "A lid that whistles" }],
};
const spout = { ...lid, entry: "branch:wt/spout", name: "wt/spout", prs: [] };
/** Past every moment here. */
const NOW = at(28, 0);

beforeEach(() => {
  process.env.XDG_DATA_HOME = scratch();
});

describe("the time spent on each change, a file a day", () => {
  test("a change's stretches add up over its days, each day its own; another change's are its own", () => {
    addTime(lid, [[at(21, 9), at(21, 9, 25)]], NOW);
    addTime(lid, [[at(21, 14), at(21, 14, 5)]], NOW);
    addTime(spout, [[at(21, 15), at(21, 15, 40)]], NOW);
    addTime(lid, [[at(22, 9), at(22, 9, 1)]], NOW);
    expect(timeOf(lid.top, lid.entry)).toBe(31 * MIN);
    // The most read first
    expect(sheet("2026-12-21", "2026-12-27")).toEqual([
      {
        day: "2026-12-21",
        ms: 70 * MIN,
        changes: [
          { ...spout, ms: 40 * MIN },
          { ...lid, ms: 30 * MIN },
        ],
      },
      { day: "2026-12-22", ms: MIN, changes: [{ ...lid, ms: MIN }] },
    ]);
    expect(sheet("2026-12-22", "2026-12-22")).toHaveLength(1);
  });

  test("two windows never count one minute twice, on one change or two: the first to tell it has it", () => {
    addTime(lid, [[at(21, 9), at(21, 9, 10)]], NOW);
    addTime(lid, [[at(21, 9, 5), at(21, 9, 15)]], NOW);
    expect(timeOf(lid.top, lid.entry)).toBe(15 * MIN);
    // Round the other's on both sides, and wholly inside it
    addTime(spout, [[at(21, 8, 55), at(21, 9, 20)]], NOW);
    addTime(spout, [[at(21, 9, 2), at(21, 9, 3)]], NOW);
    expect(timeOf(lid.top, lid.entry)).toBe(15 * MIN);
    expect(timeOf(spout.top, spout.entry)).toBe(10 * MIN);
  });

  test("a stretch over midnight is each day's own part", () => {
    addTime(lid, [[at(21, 23, 50), at(22, 0, 20)]], NOW);
    expect(sheet("2026-12-21", "2026-12-22").map((d) => [d.day, d.ms])).toEqual(
      [
        ["2026-12-21", 10 * MIN],
        ["2026-12-22", 20 * MIN],
      ]
    );
    expect(dayOf(at(22, 0))).toBe("2026-12-22");
  });

  test("a change goes by its newest name and PRs; nothing else keeps it, so a branch deleted since keeps its time", () => {
    addTime({ ...lid, prs: [] }, [[at(21, 9), at(21, 9, 5)]], NOW);
    addTime(lid, [[at(21, 10), at(21, 10, 5)]], NOW);
    const [day] = sheet("2026-12-21", "2026-12-21");
    expect(day!.changes).toEqual([{ ...lid, ms: 10 * MIN }]);
  });

  test("a stretch that ends before it begins, is to come, or is longer than a day is refused whole, and nothing is written", () => {
    for (const span of [
      [at(21, 10), at(21, 9)],
      [at(21, 10), at(21, 10)],
      [NOW, NOW + 10 * MIN],
      [at(20, 1), at(22, 1)],
      [Number.NaN, at(21, 9)],
    ] as [number, number][]) {
      expect(() =>
        addTime(lid, [[at(21, 9), at(21, 9, 5)], span], NOW)
      ).toThrow(/stretch/);
    }
    expect(sheet("2026-12-01", "2026-12-31")).toEqual([]);
  });

  test("a day's file that can't be read costs no other day, and is put aside, not written over", () => {
    addTime(lid, [[at(21, 9), at(21, 9, 25)]], NOW);
    addTime(lid, [[at(22, 9), at(22, 9, 5)]], NOW);
    const file = join(
      process.env.XDG_DATA_HOME!,
      "treefy/time/2026-12-21.json"
    );
    const cut = readFileSync(file, "utf-8").slice(0, 40);
    writeFileSync(file, cut);
    expect(sheet("2026-12-21", "2026-12-27").map((d) => d.day)).toEqual([
      "2026-12-22",
    ]);
    addTime(lid, [[at(21, 14), at(21, 14, 5)]], NOW);
    expect(timeOf(lid.top, lid.entry)).toBe(10 * MIN);
    expect(readFileSync(`${file}.broken`, "utf-8")).toBe(cut);
  });

  test("it waits for another treefy that writes the day", () => {
    addTime(lid, [[at(21, 9), at(21, 9, 5)]], NOW);
    const file = join(
      process.env.XDG_DATA_HOME!,
      "treefy/time/2026-12-21.json"
    );
    const lock = new Date();
    writeFileSync(`${file}.lock`, "");
    // Its writer died a while ago
    utimesSync(`${file}.lock`, lock, new Date(lock.getTime() - 4500));
    addTime(lid, [[at(21, 10), at(21, 10, 5)]], NOW);
    // Till the lock was five seconds old
    expect(Date.now() - lock.getTime()).toBeGreaterThanOrEqual(500);
    expect(existsSync(`${file}.lock`)).toBe(false);
    expect(timeOf(lid.top, lid.entry)).toBe(10 * MIN);
  });

  test("it's yours alone to read: in treefy's data folder, by no other account", () => {
    addTime(lid, [[at(21, 9), at(21, 9, 5)]], NOW);
    const file = join(
      process.env.XDG_DATA_HOME!,
      "treefy/time/2026-12-21.json"
    );
    expect(existsSync(file)).toBe(true);
    expect(statSync(file).mode & 0o777).toBe(0o600);
  });
});
