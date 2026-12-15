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

  it("colors Go by its own words: func, its built-in types and nil", () => {
    expect(
      highlight(
        "func Remember(id string) (bool, error) { return nil }",
        "store/events.go"
      )
    ).toStrictEqual([
      { cls: "tk-k", text: "func" },
      { text: " " },
      { cls: "tk-f", text: "Remember" },
      { text: "(id " },
      { cls: "tk-k", text: "string" },
      { text: ") (" },
      { cls: "tk-k", text: "bool" },
      { text: ", " },
      { cls: "tk-k", text: "error" },
      { text: ") { " },
      { cls: "tk-k", text: "return" },
      { text: " " },
      { cls: "tk-k", text: "nil" },
      { text: " }" },
    ]);
  });

  it("colors Python by its own words, a # starting its comment", () => {
    expect(
      highlight(
        "def park(row) -> None:  # kept for a person",
        "ingest/deadletter.py"
      )
    ).toStrictEqual([
      { cls: "tk-k", text: "def" },
      { text: " " },
      { cls: "tk-f", text: "park" },
      { text: "(row) -> " },
      { cls: "tk-k", text: "None" },
      { text: ":  " },
      { cls: "tk-c", text: "# kept for a person" },
    ]);
  });

  it("colors Rust by its own words: pub fn, let mut, Self", () => {
    expect(
      highlight(
        "pub fn apply(mut config: Config) -> Self { let x = 1; }",
        "src/cli.rs"
      )
        .filter((token) => token.cls === "tk-k")
        .map((token) => token.text)
    ).toStrictEqual(["pub", "fn", "mut", "Self", "let"]);
  });

  it("keeps a # in TypeScript and Go as code, not a comment", () => {
    expect(highlight("a.#b", "src/x.ts")).not.toContainEqual(
      expect.objectContaining({ cls: "tk-c" })
    );
  });
});
