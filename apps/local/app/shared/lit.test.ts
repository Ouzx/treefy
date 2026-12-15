import { describe, expect, test } from "vitest";

import { literal, selected } from "./lit";

describe("a selection's other matches, lit as VS Code does", () => {
  test("two characters or more, on one line; whitespace alone never", () => {
    expect(selected("retry")).toBe("retry");
    expect(selected("a")).toBeUndefined();
    expect(selected("   ")).toBeUndefined();
    expect(selected(" \t ")).toBeUndefined();
    expect(selected("send(\nbatch")).toBeUndefined();
    expect(selected("")).toBeUndefined();
    expect(selected(" ab ")).toBe(" ab ");
  });

  test("matched as written, a dot or a bracket itself, in any case (round 11)", () => {
    const re = literal("a.b[0]");
    expect("x a.b[0] y A.B[0]".match(re)).toHaveLength(2);
    expect("aXb[0]".match(re)).toBeNull();
    expect("Retry retry RETRY".match(literal("retry"))).toHaveLength(3);
  });
});
