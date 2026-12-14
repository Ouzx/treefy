import { describe, expect, test } from "vitest";

import { fitSize } from "./size";

describe("the review session's panel, resized from its top-left edges", () => {
  test("its size as dragged, never past the window less a margin, never smaller than it reads at", () => {
    const win = { w: 1440, h: 900 };
    expect(fitSize(600, 700, win)).toEqual({ w: 600, h: 700 });
    expect(fitSize(5000, 5000, win)).toEqual({ w: 1408, h: 868 });
    expect(fitSize(10, 10, win)).toEqual({ w: 300, h: 280 });
  });
});
