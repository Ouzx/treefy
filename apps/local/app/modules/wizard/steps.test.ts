import type { FileChange, Review, Tour } from "@treefy/core";
import { expect, test } from "vitest";

import { units } from "../../shared/marks";

// The store sets the page's theme and sizes on the document: a stand-in for the browser's

(globalThis as { document?: unknown }).document = {
  documentElement: {
    setAttribute() {},
    removeAttribute() {},
    style: { setProperty() {} },
    classList: { toggle() {} },
  },
};
(globalThis as { screen?: unknown }).screen = { width: 1440 };
const { fromTour } = await import("./steps");

const file = (path: string): FileChange => ({
  path,
  status: "modified",
  hunks: [
    {
      old: 1,
      oldLines: 0,
      new: 1,
      newLines: 1,
      context: "",
      lines: ["+a"],
    },
  ],
});

test("a tour's step says what in it wants a look first: the pre-review's call on its code, a doubt in it", () => {
  const review = {
    files: [file("pay.ts"), file("log.ts")],
    docs: [],
    links: [],
    flags: [],
  } as unknown as Review;
  const at = (path: string) => ({ file: path });
  const tour = {
    steps: ["pay.ts", "log.ts"].map((f) => ({ title: f, at: at(f), text: "" })),
  } as unknown as Tour;
  const pre = {
    steps: [{ title: "x", at: at("pay.ts"), text: "", call: "?" }],
  } as unknown as Tour;
  const steps = fromTour(tour, review, [], units(review, []), pre, [
    { file: "log.ts", hunk: 0 } as never,
  ]);
  expect(steps.map((s) => [s.title, s.call, s.doubt])).toEqual([
    ["pay.ts", "?", false],
    ["log.ts", undefined, true],
  ]);
});
