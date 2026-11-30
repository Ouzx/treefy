import { describe, expect, test } from "vitest";

import { autoSize, CODE_SIZES, codeSize, sizeOf } from "./util";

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
