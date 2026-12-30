import { expect, test } from "vitest";

// The store sets the page's theme on the document: a stand-in for the browser's
(globalThis as { document?: unknown }).document = {
  documentElement: {
    setAttribute() {},
    removeAttribute() {},
    style: { setProperty() {} },
    classList: { toggle() {} },
  },
};
(globalThis as { screen?: unknown }).screen = { width: 1440 };
const { clearOf, sticksTo } = await import("./side");

test("let go, it sticks to the side its middle is nearest to, at that height, never off an end", () => {
  const win = { w: 1000, h: 800 };
  expect(sticksTo({ x: 499, y: 200 }, win)).toEqual({ side: "left", y: 0.25 });
  expect(sticksTo({ x: 700, y: 400 }, win)).toEqual({ side: "right", y: 0.5 });
  expect(sticksTo({ x: 0, y: -30 }, win).y).toBe(0.06);
  expect(sticksTo({ x: 0, y: 900 }, win).y).toBe(0.94);
});

test("at the right it's against the edge or the scrollbar, and against a minimap it would lie over", () => {
  const map = { left: 946, right: 960 };
  // A tab 14 px wide fits beside the card's edge
  expect(clearOf(1000, [map], 0, 14)).toBe(0);
  expect(clearOf(1000, [map], 15, 14)).toBe(15);
  // A window wouldn't
  expect(clearOf(1000, [map], 16, 424)).toBe(54);
  // On a narrow page the card reaches under the tab too
  expect(clearOf(1000, [{ left: 978, right: 992 }], 0, 14)).toBe(22);
  // One in the other half, as old code beside new, is none of its
  expect(clearOf(1000, [{ left: 400, right: 414 }], 16, 700)).toBe(16);
});
