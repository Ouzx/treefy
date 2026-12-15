import { readFileSync } from "node:fs";
import { join } from "node:path";

import type { Review } from "@treefy/core";
import { expect, test } from "vitest";

import { unanswered } from "../../../../cli/shared/body";

// The store, which FlagsView reads, sets the page's theme on the document: a stand-in for the browser's
(globalThis as { document?: unknown }).document = {
  documentElement: {
    setAttribute() {},
    removeAttribute() {},
    style: { setProperty() {} },
    classList: { toggle() {} },
  },
};
(globalThis as { screen?: unknown }).screen = { width: 1440 };
const { withAnswers } = await import("./FlagsView");

// The sample the app's tour runs on: a commit whose flows changed, its flags made to need quieting and to sit in its body's prose
const sample = JSON.parse(
  readFileSync(join(import.meta.dirname, "../../sample.json"), "utf-8")
) as { projects: Record<string, { reviews: Record<string, Review> }> };
const r = Object.values(sample.projects["tea-timer"]!.reviews).find(
  (x) => x.docs.length && x.flags.length
)!;
const review = {
  ...r,
  flags: [
    ...r.flags,
    { ...r.flags[0]!, text: "docs/brew.md › heat: @kettle backs no code" },
    { ...r.flags[0]!, text: "src/log.ts: `@debug` and @trace, 2 hunks" },
    { ...r.flags[0]!, text: "src/log.ts: 1 hunk no node explains" },
  ],
} as Review;

test("the PR view's open flags, the ones with no answer of their own, are the ones the PR body it would write leaves unanswered", () => {
  const texts = review.flags.map((f) => f.text);
  const said = [
    undefined,
    "",
    "   ",
    "a debug log, gone before merge",
    "\n two lines \n of why ",
  ];
  // Every way of answering each flag, one at a time and all at once
  const cases = [
    ...texts.flatMap((t) =>
      said.map((s) => (s === undefined ? {} : { [t]: s }))
    ),
    Object.fromEntries(texts.map((t, i) => [t, said[i % said.length] ?? ""])),
    Object.fromEntries(texts.map((t) => [t, "yes"])),
  ];
  for (const a of cases) {
    expect(review.flags.filter((f) => !a[f.text]?.trim())).toEqual(
      unanswered(review, withAnswers(review, a))
    );
  }
});
