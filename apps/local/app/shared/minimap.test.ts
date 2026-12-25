import { describe, expect, test } from "vitest";

import {
  lanes,
  lift,
  longEnough,
  mapMarks,
  matchMarks,
  reach,
  seek,
  viewBox,
} from "./minimap";
import { MINIMAP_WIDE } from "./util";

describe("a long card's minimap", () => {
  // A card 1000 px high: a hunk at 400 (two lines kept, two removed, three added), a strip 100 px high
  const part = {
    top: 400,
    height: 280,
    start: 50,
    lines: [" a", "-b", "-c", "+d", "+e", "+f", " g"],
    calls: [{ lines: [52, 53] as [number, number], call: "?" as const }],
    doubts: [{ lines: [51, 51] as [number, number] }],
  };

  test("its changes as runs, removed red and added green, where they sit in the card, scaled to the strip", () => {
    const marks = mapMarks([part], 1000, 100);
    expect(marks.filter((m) => m.kind === "del")).toEqual([
      { kind: "del", y: 44, h: 8 },
    ]);
    expect(marks.filter((m) => m.kind === "add")).toEqual([
      { kind: "add", y: 52, h: 12 },
    ]);
  });

  test("your agent's marks by call, at the lines they're on, after the change: ? amber, a doubt the agent's", () => {
    const marks = mapMarks([part], 1000, 100);
    expect(marks.filter((m) => m.kind === "q")).toEqual([
      { kind: "q", y: 56, h: 8 },
    ]);
    expect(marks.filter((m) => m.kind === "dq")).toEqual([
      { kind: "dq", y: 52, h: 4 },
    ]);
  });

  test("a selection's other matches, in any case, at the lines that hold them, the lines opened around the changes too (round 11)", () => {
    // The change's lines, then a gap of 4 unchanged lines under it, 160 px high
    const runs = [
      { top: 400, height: 280, lines: part.lines.map((l) => l.slice(1)) },
      { top: 680, height: 160, lines: ["x", "the D", "y", "d d"] },
    ];
    expect(matchMarks(runs, /d/gi, 1000, 100)).toEqual([
      { kind: "sel", y: 52, h: 4 },
      { kind: "sel", y: 72, h: 4 },
      { kind: "sel", y: 80, h: 4 },
    ]);
    expect(matchMarks(runs, /zz/gi, 1000, 100)).toEqual([]);
  });

  test("at every size, the changes at its left, a selection's matches beside them, your agent's marks at its right: none narrower than 2 px, none over another (round 19)", () => {
    expect(lanes(14)).toEqual({ edit: [0, 5], sel: [6, 3], agent: [10, 4] });
    for (const wide of Object.values(MINIMAP_WIDE)) {
      const { edit, sel, agent } = lanes(wide);
      expect(edit[0]).toBe(0);
      expect(sel[0]).toBeGreaterThanOrEqual(edit[1]);
      expect(agent[0]).toBeGreaterThanOrEqual(sel[0] + sel[1]);
      expect(agent[0] + agent[1]).toBe(wide);
      expect(Math.min(edit[1], sel[1], agent[1])).toBeGreaterThanOrEqual(2);
    }
  });

  test("shown only for a card longer than about two screens", () => {
    expect(longEnough(1801, 900)).toBe(true);
    expect(longEnough(1800, 900)).toBe(false);
  });

  test("the view's place: the card's part in the pane, in the strip's scale; a press there brings that part to the view's middle", () => {
    // The card starts 500 px above the pane's top; the pane shows 900 px of it
    expect(viewBox(-500, 4000, 0, 900, 400)).toEqual({ y: 50, h: 90 });
    expect(seek(200, 400, 4000)).toBe(2000);
    expect(seek(-5, 400, 4000)).toBe(0);
    expect(seek(999, 400, 4000)).toBe(4000);
  });

  test("held under the header, it goes up with the card's end as that comes into view, so the marks at its foot stay in sight (round 12)", () => {
    // A strip 500 px high held at 100: the card ends at 900, at 450, or below the window
    expect(lift(100, 500, 900)).toBe(0);
    expect(lift(100, 500, 450)).toBe(150);
    expect(lift(100, 500, 5000)).toBe(0);
  });

  test("a one-line change in a long file still a mark you see: 3 px at least (round 12)", () => {
    // A 7,000-line card 140,000 px high, one line changed near its end, a strip 500 px high
    const one = {
      top: 139_000,
      height: 60,
      start: 6950,
      lines: [" a", "+b", " c"],
      calls: [],
      doubts: [],
    };
    expect(mapMarks([one], 140_000, 500)).toEqual([
      { kind: "add", y: 497, h: 3 },
    ]);
  });

  test("its foot at the pane's foot, 4 px off it, wherever its top sits, under the header or lower, at the card's top (round 15, ADR-154)", () => {
    // A pane 678 px high, the 196,000-px card's strip held 107 px down, or lower as the card's top is in sight, or in zen's slide
    expect(reach(107, 678, 196_000)).toBe(567);
    for (const top of [107, 150, 389.6, 500]) {
      expect(top + reach(top, 678, 196_000)).toBeCloseTo(678 - 4, 0);
    }
    // With little room, 80 px still
    expect(reach(660, 678, 196_000)).toBe(80);
    // A pane on a half pixel, its part in sight 677.5 px: the foot where it should be, not half a pixel past it
    expect(reach(107, 677.5, 196_000)).toBe(566.5);
  });

  test("never longer than its card: a short card's strip as long as its body, less 4 px (round 15)", () => {
    expect(reach(0, 678, 300)).toBe(296);
    expect(reach(0, 678, 40)).toBe(36);
  });
});
