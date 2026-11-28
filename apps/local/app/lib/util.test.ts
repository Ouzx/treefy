import { describe, expect, test } from "vitest";

import { CODE_SIZES, codeSize } from "./util";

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
