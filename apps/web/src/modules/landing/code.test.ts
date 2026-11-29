import { describe, expect, it } from "vitest";

import { highlight } from "./code.ts";

describe(highlight, () => {
  it("colors keywords, calls, strings, numbers and comments as GitHub's theme does", () => {
    expect(
      highlight('export function send(batch) { return retry("x", 5); } // go')
    ).toStrictEqual([
      { cls: "tk-k", text: "export" },
      { text: " " },
      { cls: "tk-k", text: "function" },
      { text: " " },
      { cls: "tk-f", text: "send" },
      { text: "(batch) { " },
      { cls: "tk-k", text: "return" },
      { text: " " },
      { cls: "tk-f", text: "retry" },
      { text: "(" },
      { cls: "tk-s", text: '"x"' },
      { text: ", " },
      { cls: "tk-n", text: "5" },
      { text: "); } " },
      { cls: "tk-c", text: "// go" },
    ]);
  });

  it("colors a type where one stands", () => {
    expect(highlight("run: () => Promise<boolean>")).toContainEqual({
      cls: "tk-t",
      text: "Promise",
    });
  });
});
