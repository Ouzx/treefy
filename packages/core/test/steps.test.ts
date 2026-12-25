import { expect, test } from "vitest";

import { noteText, stepIn, stepText, tourFor, tourText } from "../src";
import type { ReviewNote, TourStep } from "../src";
import { branch, io, repo, t } from "./fixture";

const step = (title: string): TourStep => ({ title, at: {}, text: "Look." });

test("a step by its title, its call left out or not, or by its number; none, or two of a title, says what there is", () => {
  const tour = { steps: [step("Send it"), step("Wait"), step("Wait")] };
  expect(stepIn(tour, "Send it")).toBe(0);
  expect(stepIn(tour, "✗ Send it")).toBe(0);
  expect(stepIn(tour, "3")).toBe(2);
  expect(() => stepIn(tour, "Wait")).toThrow("2 steps are titled");
  expect(() => stepIn(tour, "4")).toThrow(
    'no step "4": they are 1. Send it, 2. Wait, 3. Wait'
  );
});

test("a step's node is named as every command names one, or as treefy prints it", async () => {
  const dir = repo({
    "docs/a.md": t("# A", "", "```tree", "A", "└── send it", "```", ""),
  });
  branch(dir, "wt/x", { "a.ts": "a\n" });
  const read = (at: string) =>
    tourFor(
      io,
      dir,
      { kind: "branch", name: "wt/x" },
      `# T\n\n## Send\nat: ${at}\n\nWhy.\n`
    );
  const tour = await read("docs/a.md#send it");
  expect(tour.steps[0]!.at).toEqual({ doc: "docs/a.md", node: "send it" });
  expect((await read("docs/a.md › send it")).steps).toEqual(tour.steps);
  // A blank line under its title, as a formatter puts one
  const apart = await tourFor(
    io,
    dir,
    { kind: "branch", name: "wt/x" },
    "# T\n\n## Send\n\nat: docs/a.md#send it\n\nWhy.\n"
  );
  expect(apart.steps).toEqual(tour.steps);
  expect(stepText(tour.steps[0]!)).toBe(
    "## Send\nat: docs/a.md#send it\n\nWhy."
  );
  expect(tourText(tour)).toBe(`# T\n\n${stepText(tour.steps[0]!)}\n`);
});

test("a note says the reply it has, open still or resolved", () => {
  const note: ReviewNote = {
    id: "n1",
    session: "s",
    at: {},
    text: "Why?",
    created: "2026-12-01T10:00:00.000Z",
    reply: "Looking.",
  };
  expect(noteText(note)).toBe("- n1\n  Why?\n  Replied, still open: Looking.");
  expect(noteText({ ...note, resolved: "2026-12-02T10:00:00.000Z" })).toBe(
    "- n1\n  Why?\n  Resolved 2026-12-02T10:00:00.000Z: Looking."
  );
});
