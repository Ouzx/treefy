import { describe, expect, test } from "vitest";

import { answered, body, flows, header, quiet, unanswered } from "../src";
import type { Doubted, Review } from "../src";

// A PR body, written by the CLI and read back by the app: its parts here, the CLI's treefy review --body and check in its own tests

const review = {
  flags: [
    {
      kind: "unexplained",
      file: "src/log.ts",
      hunks: [0],
      text: "src/log.ts: 1 hunk no node explains",
    },
    {
      kind: "unbacked",
      doc: "docs/brew.md",
      node: "0.1",
      text: "docs/brew.md › heat: @kettle backs no code",
    },
  ],
} as unknown as Review;

test("a PR body's answers (ADR-122): each flag's after its arrow, the flag as the body writes it, GitHub's line ends too; none for one left open", () => {
  const body =
    "Why it changes.\r\n\r\n## Flags\r\n\r\n- src/log.ts: 1 hunk no node explains → a debug log, gone before merge\r\n- docs/brew.md › heat: @<!-- -->kettle backs no code → \r\n";
  expect(answered(review, body)).toEqual({
    "src/log.ts: 1 hunk no node explains": "a debug log, gone before merge",
  });
  expect(unanswered(review, body).map((f) => f.text)).toEqual([
    "docs/brew.md › heat: @kettle backs no code",
  ]);
});

describe("body: a PR body's parts", () => {
  const changed = {
    ...review,
    docs: [
      {
        path: "docs/brew.md",
        title: "Brewing @home",
        status: "renamed",
        from: "docs/tea.md",
        tree: "Brewing\n└── heat → src/kettle.ts\n\n",
        sections: [
          {
            heading: "heat",
            change: "~",
            lines: [" ```ts", "-boil()", "+boil(90)", " ```"],
          },
          { heading: "", change: "+", lines: ["+Why it brews"] },
          { heading: "pour", lines: [" as it was"] },
        ],
      },
    ],
  } as unknown as Review;

  test("the flows under ## Flow, each section changed in a diff block fenced past the fences in it; the flags to answer; the doubts; the heading treefy files writes under", () => {
    const doubts = [
      {
        file: "src/kettle.ts",
        hunk: 0,
        lines: [3, 5],
        doubt: { why: "is 90 right for @green tea?" },
      },
      { file: "src/log.ts", hunk: 0, lines: [7, 7], doubt: { why: "kept?" } },
    ] as unknown as Doubted[];
    expect(body(changed, doubts)).toBe(
      [
        "## Flow",
        "",
        "### docs/brew.md: Brewing @<!-- -->home (renamed from docs/tea.md)",
        "",
        "Brewing",
        "└── heat → src/kettle.ts",
        "",
        "#### heat (changed)",
        "",
        "````diff",
        " ```ts",
        "-boil()",
        "+boil(90)",
        " ```",
        "````",
        "",
        "#### (under the tree) (added)",
        "",
        "```diff",
        "+Why it brews",
        "```",
        "",
        "## Flags",
        "",
        "- src/log.ts: 1 hunk no node explains",
        "- docs/brew.md › heat: @<!-- -->kettle backs no code",
        "",
        "## Doubts",
        "",
        "- `src/kettle.ts:3-5`: is 90 right for @<!-- -->green tea?",
        "- `src/log.ts:7`: kept?",
        "",
        "## Changed files",
        "",
      ].join("\n")
    );
    // Printed as a review, not a PR body: the words as written
    expect(flows(changed, "##")[0]).toBe(
      "## docs/brew.md: Brewing @home (renamed from docs/tea.md)"
    );
  });

  test("no flow touched, no ## Flow; no flag, None.", () => {
    expect(body({ ...review, flags: [], docs: [] } as unknown as Review)).toBe(
      "## Flags\n\nNone.\n\n## Changed files\n"
    );
  });

  test("an @ mentions no one, a code span kept as written; a hunk's header as git writes it", () => {
    expect(quiet("@kettle and `@kettle`")).toBe(
      "@<!-- -->kettle and `@kettle`"
    );
    expect(header({ old: 3, oldLines: 1, new: 3, newLines: 2 } as never)).toBe(
      "@@ -3 +3,2 @@"
    );
  });
});
