import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, test } from "vitest";

import { fileKey } from "../types";
import type { Snapshot } from "../types";
import { SAMPLE, STEPS } from "./tour";

const data = JSON.parse(
  readFileSync(join(import.meta.dirname, "..", "sample.json"), "utf-8")
) as Snapshot;
const sample = data.projects[SAMPLE]!;

describe("the app's tour: a few steps over its main parts, on the sample", () => {
  test("each step a title of its own, words, a view and the part it points at", () => {
    expect(STEPS.length).toBeGreaterThanOrEqual(6);
    expect(new Set(STEPS.map((s) => s.title)).size).toBe(STEPS.length);
    for (const s of STEPS) {
      expect(s.text.length, s.title).toBeGreaterThan(20);
      expect(s.target, s.title).toBeTruthy();
      expect(
        ["overview", "review", "wizard", "docs", "prs", "files"],
        s.title
      ).toContain(s.route.view);
    }
  });

  test("every change, file and doc a step opens is in the sample", () => {
    const entries = new Set(sample.project.entries.map((e) => e.id));
    const docs = new Set(sample.project.catalog.flows.map((f) => f.path));
    for (const { route, title } of STEPS) {
      if (route.entry) {
        expect(entries, title).toContain(route.entry);
      }
      if (route.doc) {
        expect(docs, title).toContain(route.doc);
      }
      if (route.view === "files" && route.file) {
        expect(Object.keys(sample.files), title).toContain(fileKey(route.file));
      }
    }
  });
});
