import { describe, expect, test } from "vitest";

// The store, which says whether the app starts in zen, sets the page's theme on the document: a stand-in for the browser's
(globalThis as { document?: unknown }).document = {
  documentElement: {
    setAttribute() {},
    removeAttribute() {},
    style: { setProperty() {} },
    classList: { toggle() {} },
  },
};
(globalThis as { screen?: unknown }).screen = { width: 1440 };
const { msOf } = await import("./zen");

describe("zen's slide: its length from the motion token, in any browser", () => {
  test("milliseconds or seconds, as the token is written", () => {
    expect(msOf("250ms")).toBe(250);
    expect(msOf(" 0.25s")).toBe(250);
  });
});
