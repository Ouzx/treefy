import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, test } from "vitest";

import { fileKey } from "../types";
import type { Snapshot } from "../types";
import { keyed, KEYS } from "./keys";
import { keysOf, SAMPLE, STEPS } from "./tour";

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

describe("the tour's words: keys drawn as keys, and the idea treefy is built on", () => {
  test("a key in a step is written as its action, never as a bare letter or a modifier's name", () => {
    for (const s of STEPS) {
      const prose = keyed(s.text)
        .filter((p) => typeof p === "string")
        .join("");
      expect(prose, s.title).not.toMatch(/⌘|⇧|⌥|\bCtrl\b|\bShift\b|\besc\b/);
      // "press a node" is an article, "press x" a key
      expect(prose, s.title).not.toMatch(
        /\b(?:press|key|keys)\s+(?:[A-Z0-9]|[b-z])\b/
      );
      expect(prose, s.title).not.toMatch(/\b[a-z] (?:and|then) (?:a )?[a-z]\b/);
      for (const p of keyed(s.text)) {
        if (typeof p !== "string") {
          expect(Object.keys(KEYS), s.title).toContain(p.key);
        }
      }
    }
  });

  test("a step's keys are the ones it shows, so pressing one there is noticed; the tour's own keys are no step's", () => {
    const views = STEPS.find((s) => s.title === "The views")!;
    expect(keysOf(views)).toEqual(expect.arrayContaining(["overview", "docs"]));
    for (const s of STEPS) {
      expect(keysOf(s), s.title).not.toContain("out");
      expect(keysOf(s), s.title).not.toContain("in");
      expect(keysOf(s), s.title).not.toContain("close");
    }
  });

  test("a step for the review session says it's how you talk to your agent; Review and the Wizard carry the idea", () => {
    const session = STEPS.find((s) => s.target === ".dockfab")!;
    expect(session.text).toMatch(/talk to your agent/i);
    expect(session.text).toMatch(/treefy notes/);
    const review = STEPS.find((s) => s.target === ".flowpane")!;
    expect(review.text).toMatch(/A to Z|alphabetical/i);
    const wizard = STEPS.find((s) => s.target === ".wside")!;
    expect(wizard.text).toMatch(/which change to read first/i);
  });
});

describe("the review session's parts, walked with it open", () => {
  test("after the step that introduces it, the tour opens the session and points at its header, notes, kinds, field and copy, in order", () => {
    const at = STEPS.findIndex((s) => s.target === ".dockfab");
    const parts = STEPS.slice(at + 1).filter((s) => s.session);
    expect(parts.map((s) => s.target)).toEqual([
      ".dockh",
      ".dockl",
      ".nkinds",
      ".dockc textarea",
      ".dockf .vivid",
    ]);
    expect(STEPS.slice(at + 1, at + 1 + parts.length)).toEqual(parts);
    expect(STEPS.filter((s) => s.session)).toHaveLength(parts.length);
  });

  test("its kinds' step names each kind, and the copy's step says it copies the open notes as one prompt", () => {
    const kinds = STEPS.find((s) => s.target === ".nkinds")!;
    expect(kinds.text).toMatch(/must-fix/i);
    expect(kinds.text).toMatch(/question/i);
    expect(kinds.text).toMatch(/FYI/);
    expect(STEPS.find((s) => s.target === ".dockf .vivid")!.text).toMatch(
      /one prompt/
    );
  });
});
