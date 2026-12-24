import { describe, expect, test } from "vitest";

import {
  aim,
  autoSize,
  CODE_SIZES,
  codeSize,
  flowDrag,
  inView,
  popRoom,
  runs,
  rowOf,
  sideWidth,
  sizeOf,
  toggle,
} from "./util";

test("toggle turns one item of a set, the set given as it was", () => {
  const set = new Set(["a", "b"]);
  expect([...toggle(set, "b")]).toEqual(["a"]);
  expect([...toggle(set, "c")]).toEqual(["a", "b", "c"]);
  expect([...set]).toEqual(["a", "b"]);
});

describe("runs: a list in runs of items next to each other that belong together", () => {
  test("each run the items in a row it joins, in order; an item apart from its kind starts a run of its own", () => {
    const same = (a: string, b: string) => a[0] === b[0];
    expect(runs(["a1", "a2", "b1", "a3"], same)).toEqual([
      ["a1", "a2"],
      ["b1"],
      ["a3"],
    ]);
    expect(runs([], same)).toEqual([]);
    expect(runs(["a1", "a2"], () => false)).toEqual([["a1"], ["a2"]]);
  });
});

describe("codeSize: the code size a kept setting reads as, on the type scale", () => {
  test("the sizes the settings offer are whole pixels, and each stays as it is", () => {
    expect(CODE_SIZES).toEqual([12, 13, 14, 15]);
    for (const px of CODE_SIZES) {
      expect(codeSize(px)).toBe(px);
    }
  });

  test("a half-pixel size kept from before reads as the whole one above it, so the picker shows it pressed", () => {
    expect(codeSize(12.5)).toBe(13);
    expect(codeSize(13.5)).toBe(14);
    expect(codeSize(14.5)).toBe(15);
  });

  test("one outside the range offered reads as its nearer end", () => {
    expect(codeSize(10)).toBe(12);
    expect(codeSize(18)).toBe(15);
  });
});

describe("autoSize: the app's size by the screen's width, unless one is picked", () => {
  test("a laptop's screen reads at 100%; a 27-inch 2560-wide one at 120%, as the owner found it reads best", () => {
    expect(autoSize(1280)).toBe(1);
    expect(autoSize(1440)).toBe(1);
    expect(autoSize(1920)).toBe(1.1);
    expect(autoSize(2560)).toBe(1.2);
    expect(autoSize(3840)).toBe(1.4);
  });

  test("a size picked is the size; auto follows the screen", () => {
    expect(sizeOf(1.3, 2560)).toBe(1.3);
    expect(sizeOf("auto", 2560)).toBe(1.2);
    expect(sizeOf("auto", 1280)).toBe(1);
  });
});

describe("flowDrag: where Review's line between the flow's tree and the code goes as it's dragged", () => {
  test("between the two panes' least widths, the tree takes its share of the width, as a fraction of the code's", () => {
    expect(flowDrag(600, 600)).toEqual({ fr: 1 });
    expect(flowDrag(300, 900)).toEqual({ fr: 1 / 3 });
  });

  test("from its strip, the edge dragged back out opens it at that width, as any drag past the tree's least width does", () => {
    expect(flowDrag(44 + 300, 1000)).toEqual({ fr: 344 / 1000 });
  });

  test("dragged all the way narrow, it snaps to the folded strip", () => {
    expect(flowDrag(120, 1100)).toEqual({ fold: true });
    expect(flowDrag(0, 1200)).toEqual({ fold: true });
  });

  test("between the snap and the tree's least width, and past the code's least width, it stays where it was", () => {
    expect(flowDrag(180, 1000)).toEqual({});
    expect(flowDrag(1000, 200)).toEqual({});
  });
});

describe("sideWidth: a side panel's width as its inner edge is dragged or moved by the keys (round 11)", () => {
  test("a whole pixel, between the panel's least and most", () => {
    expect(sideWidth(340.4, 180, 640)).toBe(340);
    expect(sideWidth(120, 180, 640)).toBe(180);
    expect(sideWidth(900, 180, 640)).toBe(640);
  });
});

describe("inView: how far a menu moves sideways to sit inside the screen, a gutter from each edge", () => {
  test("a menu that fits stays where it is", () => {
    expect(inView(100, 250, 375, 16)).toBe(0);
    expect(inView(16, 343, 375, 16)).toBe(0);
  });

  test("one running past the right edge moves left by what ran past, plus the gutter", () => {
    expect(inView(165, 260, 375, 16)).toBe(-66);
    expect(inView(194, 260, 430, 16)).toBe(-40);
  });

  test("one wider than the screen allows still starts a gutter from the left", () => {
    expect(inView(137, 260, 250, 16)).toBe(-121);
  });

  test("one starting left of the gutter moves right to it", () => {
    expect(inView(4, 200, 375, 16)).toBe(12);
  });
});

describe("aim: how far a pane scrolls to bring what the keys picked into view, under its held header", () => {
  // The pane's open part: from under its header at 100 to its bottom at 900
  const pane = { top: 100, bottom: 900 };

  test("a card is read from its top: it goes a little under the header, wherever it is", () => {
    expect(aim({ top: 500, bottom: 700 }, pane, true)).toEqual({
      by: 388,
      seen: true,
      ease: true,
    });
    expect(aim({ top: 40, bottom: 300 }, pane, true).by).toBe(-72);
  });

  test("a card already there moves nothing", () => {
    expect(aim({ top: 112, bottom: 700 }, pane, true)).toEqual({
      by: 0,
      seen: true,
      ease: true,
    });
  });

  test("a row in view stays where it is; one out of view comes a quarter of the pane down, at most 96 pixels", () => {
    expect(aim({ top: 400, bottom: 430 }, pane, false)).toEqual({
      by: 0,
      seen: true,
      ease: true,
    });
    expect(aim({ top: 950, bottom: 980 }, pane, false)).toEqual({
      by: 754,
      seen: false,
      ease: true,
    });
    expect(aim({ top: 80, bottom: 110 }, pane, false).by).toBe(-116);
  });

  test("a long card whose top is in view, with half the pane of it below, counts as in view", () => {
    expect(aim({ top: 300, bottom: 3000 }, pane, false).seen).toBe(true);
    expect(aim({ top: 700, bottom: 3000 }, pane, false).seen).toBe(false);
  });

  test("a move within a pane's height eases; a farther one jumps, so cards drawn on the way can't throw it off", () => {
    expect(aim({ top: 2000, bottom: 2200 }, pane, true)).toEqual({
      by: 1888,
      seen: false,
      ease: false,
    });
    expect(aim({ top: -5000, bottom: -4800 }, pane, false).ease).toBe(false);
  });
});

test("rowOf: a code row's height in CSS pixels that is whole device pixels at the app's size and the screen's density, so rows meet with no seam", () => {
  for (const [zoom, dpr] of [
    [1, 1],
    [1.1, 1],
    [1.2, 1.5],
    [1.1, 1.25],
    [1.4, 2],
  ] as const) {
    const row = rowOf(13, 1.3, zoom, dpr);
    const device = row * zoom * dpr;
    expect(Math.abs(device - Math.round(device))).toBeLessThan(1e-9);
    // Within half a device pixel of what was asked
    expect(Math.abs(row - 13 * 1.6 * 1.3)).toBeLessThanOrEqual(
      0.5 / (zoom * dpr)
    );
  }
  expect(rowOf(13, 1, 1, 1)).toBe(21);
});

describe("popRoom: what a mark opens stays inside the window, on the side with room, as tall as that room at most (round 19)", () => {
  // A window 900 high, a mark 20 high; 6 px between, 8 from the window's edge
  const at = (top: number, end: number, need: number, view = 900) =>
    popRoom({ top, bottom: top + 20 }, end, need, view, 6, 8);

  test("under the lines it speaks of while it fits there", () => {
    expect(at(100, 160, 300)).toEqual({ at: "end", room: 726 });
  });

  test("near the window's foot, over its mark", () => {
    expect(at(800, 860, 300)).toEqual({ at: "over", room: 786 });
  });

  test("near the top, its lines running past the foot: right under its mark", () => {
    expect(at(40, 1200, 300)).toEqual({ at: "under", room: 826 });
  });

  test("a short window with room for all of it nowhere: the side with more, cut to it", () => {
    expect(at(100, 120, 600, 400)).toEqual({ at: "end", room: 266 });
    expect(at(300, 320, 600, 400)).toEqual({ at: "over", room: 286 });
  });
});
