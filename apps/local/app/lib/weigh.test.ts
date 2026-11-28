import { describe, expect, test } from "vitest";

import { byWeight, weigh } from "./weigh";

const c = (path: string, ...lines: string[]) => ({ path, lines });

describe("weigh: a step of a walk by the code it changed, so the core comes first", () => {
  test("core: the lines it adds and removes, imports and blank lines aside", () => {
    expect(
      weigh(
        [
          c(
            "src/pay.ts",
            "+import { a } from './a'",
            "+",
            "+  if (busy) retry()",
            "-  send()",
            " keep"
          ),
        ],
        false
      )
    ).toEqual({ kind: "core", weight: 2, why: "Core: +1 −1 in 1 change." });
  });

  test("wiring: only imports, exports from elsewhere, or config files; tests: only test files; a node changed in its doc alone", () => {
    expect(
      weigh(
        [
          c(
            "src/index.ts",
            "+export { pay } from './pay'",
            "-import x from 'y'"
          ),
        ],
        false
      ).kind
    ).toBe("wiring");
    expect(
      weigh(
        [
          c("package.json", '+  "a": 1'),
          c("src/x.ts", "+import { b } from './b'"),
        ],
        false
      ).kind
    ).toBe("wiring");
    expect(
      weigh(
        [c("test/pay.test.ts", "+expect(1)"), c("src/pay.spec.ts", "+x")],
        false
      ).kind
    ).toBe("tests");
    expect(weigh([], true).kind).toBe("doc");
    // Lines only re-indented weigh nothing: whitespace alone comes late, as wiring does
    expect(
      weigh([c("src/mail.ts", "-  send()", "+    send()")], false)
    ).toEqual({
      kind: "wiring",
      weight: 0,
      why: "Whitespace alone, so it comes late.",
    });
  });

  test("byWeight: the core by most code first, then docs, wiring, tests; ties keep their order", () => {
    const steps = [
      { n: "tests", ...weigh([c("a.test.ts", "+x")], false) },
      { n: "small", ...weigh([c("a.ts", "+x")], false) },
      { n: "wiring", ...weigh([c("a.json", "+x")], false) },
      { n: "big", ...weigh([c("b.ts", "+x", "+y", "-z")], false) },
      { n: "doc", ...weigh([], true) },
      { n: "small2", ...weigh([c("c.ts", "-x")], false) },
    ];
    expect([...steps].sort(byWeight).map((s) => s.n)).toEqual([
      "big",
      "small",
      "small2",
      "doc",
      "wiring",
      "tests",
    ]);
  });
});
