import { readFileSync } from "node:fs";
import { join } from "node:path";

import { revOf } from "@treefy/core";
import type { Review } from "@treefy/core";
import { expect, test } from "vitest";

// The store, which keeps your review, sets the page's theme on the document: a stand-in for the browser's
(globalThis as { document?: unknown }).document = {
  documentElement: {
    setAttribute() {},
    removeAttribute() {},
    style: { setProperty() {} },
    classList: { toggle() {} },
  },
};
(globalThis as { screen?: unknown }).screen = { width: 1440 };
const { judgeKey, verdicts } = await import("./Verdict");

// The sample the app's tour runs on, its branch read at two revisions
const sample = JSON.parse(
  readFileSync(join(import.meta.dirname, "../../sample.json"), "utf-8")
) as { projects: Record<string, { reviews: Record<string, Review> }> };
const ENTRY = "branch:wt/steep-alarm";
const r = sample.projects["tea-timer"]!.reviews[ENTRY]!;
const later = {
  ...r,
  repos: r.repos.map((x) => ({ ...x, head: "f00d" })),
} as Review;

test("R approves the change at its revision, and pressed again takes it back; approved before, a new revision approves again", () => {
  judgeKey("approve", ENTRY, r);
  expect(verdicts.value[ENTRY]).toMatchObject({
    kind: "approved",
    rev: revOf(r),
  });
  judgeKey("approve", ENTRY, later);
  expect(verdicts.value[ENTRY]).toMatchObject({
    kind: "approved",
    rev: revOf(later),
  });
  judgeKey("approve", ENTRY, later);
  expect(verdicts.value[ENTRY]).toBeUndefined();
});

test("Shift and R asks for changes, and pressed again takes it back; asked after an approval, it replaces it", () => {
  judgeKey("approve", ENTRY, r);
  judgeKey("changes", ENTRY, r);
  expect(verdicts.value[ENTRY]).toMatchObject({ kind: "changes" });
  judgeKey("changes", ENTRY, r);
  expect(verdicts.value[ENTRY]).toBeUndefined();
});

test("the verdict is the change's, kept by its entry: given in Diff, it is Review's, and taken back in Review, Diff's", () => {
  // Diff and Review both press through judgeKey on the change's entry, and both bars read verdicts by it
  judgeKey("approve", ENTRY, r);
  const inReview = verdicts.value[ENTRY];
  expect(inReview?.kind).toBe("approved");
  judgeKey("approve", ENTRY, r);
  expect(verdicts.value[ENTRY]).toBeUndefined();
  expect(verdicts.value["branch:wt/other"]).toBeUndefined();
});
