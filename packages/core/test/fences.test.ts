import { describe, expect, test } from "vitest";

import { blocks, isTree, parse } from "../src";
import { shapes, t } from "./shape";

describe("fences, as CommonMark reads them", () => {
  test("a fence opens on 3+ backticks or tildes after 0–3 spaces, and closes on the same character, at least as long", () => {
    const md = t(
      "Intro",
      "~~~markdown",
      "```text",
      "Root",
      "└── a",
      "```",
      "~~~",
      "after",
      "````",
      "```",
      "````"
    );
    expect(blocks(md)).toEqual([
      { source: "Intro" },
      {
        source: t("~~~markdown", "```text", "Root", "└── a", "```", "~~~"),
        code: t("~~~markdown", "```text", "Root", "└── a", "```", "~~~"),
      },
      { source: "after" },
      { source: t("````", "```", "````"), code: t("````", "```", "````") },
    ]);
  });

  test("a fence indented 4 or more, or a backtick line with a backtick after it, is not a fence", () => {
    expect(
      blocks(
        t(
          "```text",
          "Root",
          "    ```",
          "[x](https://example.com/y)",
          "```",
          "after"
        )
      )
    ).toEqual([
      {
        source: t(
          "```text",
          "Root",
          "    ```",
          "[x](https://example.com/y)",
          "```"
        ),
        code: t(
          "```text",
          "Root",
          "    ```",
          "[x](https://example.com/y)",
          "```"
        ),
      },
      { source: "after" },
    ]);
    expect(blocks("```sh``` is inline code")).toEqual([
      { source: "```sh``` is inline code" },
    ]);
  });

  test("a fence's lines lose its indent; CRLF reads as LF; a fence never closed is prose", () => {
    expect(
      blocks(
        "1. Step\r\n   ```text\r\n   Root\r\n   └── a\r\n   ```\r\n```text\r\nRoot"
      )
    ).toEqual([
      { source: "1. Step" },
      {
        source: t("   ```text", "   Root", "   └── a", "   ```"),
        code: t("```text", "Root", "└── a", "```"),
      },
      { source: t("```text", "Root") },
    ]);
  });

  test("isTree and parse read fences the same way: tildes, CRLF, and a fence inside is code", () => {
    expect(isTree("```text\r\nRoot\r\n└── a\r\n```\r\n")).toBe(true);
    expect(isTree(t("~~~diff", " Root", "+└── a", "~~~"))).toBe(true);
    expect(
      isTree(
        t("~~~markdown", "# Tool", "```text", "Root", "└── a", "```", "~~~")
      )
    ).toBe(false);
    expect(shapes(parse(t("~~~diff", " Root", "+└── a", "~~~")))).toEqual([
      { text: "Root", children: [{ text: "a", diff: "+" }] },
    ]);
  });
});
