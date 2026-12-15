import type { Review } from "@treefy/core";
import { expect, test } from "vitest";

import { answered, unanswered } from "../../../../cli/shared/body";

// The PR view's answers, from a PR's description (ADR-122): tested here, where they're read, as the CLI's own tests run it in Bun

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

test("a PR body's answers: each flag's after its arrow, the flag as the body writes it, GitHub's line ends too; none for one left open", () => {
  const body =
    "Why it changes.\r\n\r\n## Flags\r\n\r\n- src/log.ts: 1 hunk no node explains → a debug log, gone before merge\r\n- docs/brew.md › heat: @<!-- -->kettle backs no code → \r\n";
  expect(answered(review, body)).toEqual({
    "src/log.ts: 1 hunk no node explains": "a debug log, gone before merge",
  });
  expect(unanswered(review, body).map((f) => f.text)).toEqual([
    "docs/brew.md › heat: @kettle backs no code",
  ]);
});
