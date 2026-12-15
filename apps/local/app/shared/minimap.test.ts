import { describe, expect, test } from "vitest";

import { longEnough, mapMarks, matchMarks, seek, viewBox } from "./minimap";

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
});
