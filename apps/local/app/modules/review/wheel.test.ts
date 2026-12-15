import { describe, expect, test } from "vitest";

import { jumps, REST, wheelTo } from "./wheel";

describe("Alt and the wheel: the next change or the one before, a notch a change (round 15)", () => {
  test("a notch alone jumps; a trackpad's stream of small steps, its glide too, jumps once; the next gesture jumps again", () => {
    expect(jumps(undefined, 1000)).toBe(true);
    // A mouse's notches by hand, each a gesture of its own
    expect(jumps(1000, 1000 + REST)).toBe(true);
    expect(jumps(1000, 1300)).toBe(true);
    // A stream, an event each frame: one jump, at its first
    let last: number | undefined;
    let n = 0;
    for (let at = 5000; at < 6500; at += 16) {
      n += jumps(last, at) ? 1 : 0;
      last = at;
    }
    expect(n).toBe(1);
    // Then the wheel rests, and a new gesture jumps
    expect(jumps(last, last! + REST)).toBe(true);
  });

  // A pane's stops, each its top and foot under the pane's held header, in the page's pixels: three changes, one at the top
  const stops = [
    { top: -900, bottom: -700 },
    { top: 56, bottom: 300 },
    { top: 700, bottom: 760 },
    { top: 2000, bottom: 2100 },
  ];

  test("from the change picked, in sight: the one after it or before it, across cards, none past the ends", () => {
    expect(wheelTo(stops, 1, true)).toBe(2);
    expect(wheelTo(stops, 1, false)).toBe(0);
    expect(wheelTo(stops, 3, true)).toBeUndefined();
    expect(wheelTo(stops, 0, false)).toBeUndefined();
  });

  test("with none picked in sight, from the view: the change heading it under its card's header, as a landing leaves it", () => {
    expect(wheelTo(stops, -1, true)).toBe(2);
    expect(wheelTo(stops, -1, false)).toBe(0);
  });

  test("read into the middle of a change, up goes to its start; in the lines between two changes, down to the next below", () => {
    const into = [
      { top: -400, bottom: 300 },
      { top: 900, bottom: 1000 },
    ];
    expect(wheelTo(into, -1, false)).toBe(0);
    expect(wheelTo(into, -1, true)).toBe(1);
    const between = [
      { top: -900, bottom: -700 },
      { top: 500, bottom: 600 },
    ];
    expect(wheelTo(between, -1, true)).toBe(1);
    expect(wheelTo(between, -1, false)).toBe(0);
    // Past the last: down goes nowhere, up to the last
    expect(wheelTo([{ top: -900, bottom: -700 }], -1, true)).toBeUndefined();
    expect(wheelTo([{ top: -900, bottom: -700 }], -1, false)).toBe(0);
  });
});
