import { describe, expect, test } from "vitest";

import { autoSize, CODE_SIZES, codeSize, flowDrag, sizeOf } from "./util";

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
