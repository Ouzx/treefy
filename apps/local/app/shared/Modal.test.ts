import { expect, test } from "vitest";

import { covered } from "./Modal";

test("covered: a right-click menu or the session's menu over the page has its keys, as a dialog or a menu does (ADR-086)", () => {
  // A stand-in page holding one thing open, matched by its class alone
  const over = (cls: string) =>
    ((globalThis as { document?: unknown }).document = {
      querySelector: (s: string) =>
        // A dialog on its way out is left out by its own class
        s
          .split(",")
          .some((one) => one.trim().replace(":not(.leaving)", "") === cls)
          ? {}
          : null,
    });
  for (const cls of [".scrim", ".menu", ".sheet", ".mmenu", ".dockmenu"]) {
    over(cls);
    expect([cls, covered()]).toEqual([cls, true]);
  }
  over(".cpeek");
  expect(covered()).toBe(false);
});
