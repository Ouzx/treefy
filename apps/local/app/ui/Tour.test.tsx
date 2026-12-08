import { expect, test } from "vitest";

// The store, which Tour reads its settings from, sets the page's theme on the document: a stand-in for the browser's
(globalThis as { document?: unknown }).document = {
  documentElement: {
    setAttribute() {},
    removeAttribute() {},
    style: { setProperty() {} },
    classList: { toggle() {} },
  },
};
(globalThis as { screen?: unknown }).screen = { width: 1440 };
const { doneWith, toursDone } = await import("./Tour");

test("a finished tour is remembered once, the others untouched", () => {
  expect(toursDone.value).toEqual([]);
  expect(doneWith([], "The app")).toEqual(["The app"]);
  expect(doneWith(["The app"], "The app")).toEqual(["The app"]);
  expect(doneWith(["The app"], "Keys")).toEqual(["The app", "Keys"]);
});
