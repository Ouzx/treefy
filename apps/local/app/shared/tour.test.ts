import { readFileSync } from "node:fs";
import { join } from "node:path";

import { describe, expect, test } from "vitest";

import { fileKey } from "../types";
import type { Snapshot } from "../types";
import { keyed, KEYS } from "./keys";
import { KEY_STEPS, keysOf, SAMPLE, STEPS, TOURS } from "./tour";

const data = JSON.parse(
  readFileSync(join(import.meta.dirname, "..", "sample.json"), "utf-8")
) as Snapshot;
const sample = data.projects[SAMPLE]!;
/** Every tour's steps. */
const ALL = TOURS.flatMap((t) => t.steps);

describe("the app's tour: a few steps over its main parts, on the sample", () => {
  test("each step a title of its own, words, a view and the part it points at", () => {
    expect(STEPS.length).toBeGreaterThanOrEqual(6);
    for (const t of TOURS) {
      expect(new Set(t.steps.map((s) => s.title)).size, t.name).toBe(
        t.steps.length
      );
    }
    for (const s of ALL) {
      expect(s.text.length, s.title).toBeGreaterThan(20);
      expect(s.target, s.title).toBeTruthy();
      expect(
        ["overview", "review", "wizard", "docs", "prs", "files", "diff"],
        s.title
      ).toContain(s.route.view);
    }
  });

  test("every change, file and doc a step opens is in the sample", () => {
    const entries = new Set(sample.project.entries.map((e) => e.id));
    const docs = new Set(sample.project.catalog.flows.map((f) => f.path));
    for (const { route, title } of ALL) {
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
    for (const s of ALL) {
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
    for (const s of ALL) {
      expect(keysOf(s), s.title).not.toContain("out");
      expect(keysOf(s), s.title).not.toContain("in");
      expect(keysOf(s), s.title).not.toContain("close");
    }
  });

  test("a step for the review session says it's how you talk to your agent; Review and the Wizard carry the idea", () => {
    const session = STEPS.find((s) => s.target === ".edgetab")!;
    expect(session.text).toMatch(/talk to your agent/i);
    expect(session.text).toMatch(/treefy notes/);
    // A note is written where you are; the window is for changing one
    expect(keysOf(session)).toEqual(["note"]);
    expect(session.text).toMatch(/must-fix/);
    const review = STEPS.find((s) => s.target === ".flowpane")!;
    expect(review.text).toMatch(/A to Z|alphabetical/i);
    const wizard = STEPS.find((s) => s.target === ".wside")!;
    expect(wizard.text).toMatch(/which change to read first/i);
  });
});

describe("the review session's parts, walked with it open", () => {
  test("after the step that introduces it, the tour opens the session and points at its header, notes, kinds, field and copy, in order", () => {
    const at = STEPS.findIndex((s) => s.target === ".edgetab");
    const parts = STEPS.slice(at + 1).filter((s) => s.session);
    expect(parts.map((s) => s.target)).toEqual([
      ".dockh",
      ".dockl",
      ".nkinds",
      ".dockc textarea",
      '.dockh [data-keys="copyNotes"]',
    ]);
    expect(STEPS.slice(at + 1, at + 1 + parts.length)).toEqual(parts);
    expect(STEPS.filter((s) => s.session)).toHaveLength(parts.length);
  });

  test("its kinds' step names each kind, and the copy's step says it copies the open notes as one prompt", () => {
    const kinds = STEPS.find((s) => s.target === ".nkinds")!;
    expect(kinds.text).toMatch(/must-fix/i);
    expect(kinds.text).toMatch(/question/i);
    expect(kinds.text).toMatch(/FYI/);
    expect(
      STEPS.find((s) => s.target === '.dockh [data-keys="copyNotes"]')!.text
    ).toMatch(/one prompt/);
  });
});

describe("the keys' tour: how treefy moves", () => {
  test("listed beside the app's tour", () => {
    expect(TOURS.map((t) => t.name)).toEqual(["The app", "The keys"]);
    expect(TOURS[1]!.steps).toBe(KEY_STEPS);
  });

  test("teaches the model: W A S D move, the arrows scroll, Space acts, a capital is a variant, Ctrl or ⌘ a step further", () => {
    const keys = new Set(KEY_STEPS.flatMap(keysOf));
    for (const k of [
      "up",
      "down",
      "scrollUp",
      "scrollDown",
      "pageUp",
      "pageDown",
      "act",
      "approve",
      "changes",
      "undo",
      "box",
      "help",
    ]) {
      expect(keys, k).toContain(k);
    }
  });

  test("opens with the tree motions by that name, and teaches the newer keys: a whole node at once, the next node, more of a file, the box by kind", () => {
    expect(KEY_STEPS[0]!.title).toBe("Tree motions");
    // D goes from a node into its first change: its words have no stop of their own, as a step of the Wizard has
    expect(KEY_STEPS[0]!.text).not.toMatch(/description/);
    expect(KEY_STEPS[0]!.text).toMatch(/lights up/);
    const keys = new Set(KEY_STEPS.flatMap(keysOf));
    for (const k of [
      "markNode",
      "unmarkNode",
      "nextNode",
      "prevNode",
      "moreUp",
      "moreDown",
      "sinceWhole",
      "narrower",
      "wider",
      "switchPr",
      "prevFlow",
      "nextFlow",
    ]) {
      expect(keys, k).toContain(k);
    }
    // The left hand on W A S D, the right on the arrows (ADR-111): the arrows scroll the changes whatever side the keys are on
    const scroll = KEY_STEPS.find((s) => s.title === "Scroll")!;
    expect(scroll.text).toMatch(/whatever side the keys are on/);
    const box = STEPS.find((s) => s.title === "The box")!;
    expect(box.text).toMatch(/prs:/);
    expect(keysOf(box)).toContain("switchPr");
  });

  test("the verdict's keys point at its bar in Diff, where it lives since Review's header lost it (round 11)", () => {
    const variant = KEY_STEPS.find((s) => s.title === "A key's variant")!;
    expect(variant.route.view).toBe("diff");
    expect(variant.target).toBe(".verdict");
  });

  test("Space's step says it marks and never unmarks, and which key does", () => {
    const act = KEY_STEPS.find((s) => s.title === "Act")!;
    expect(act.text).toMatch(/never unmarks/);
    expect(keysOf(act)).toContain("uncheck");
  });
});

describe("the app's tour shows your agent's calls", () => {
  test("a step points at a call's mark, in the Wizard's steps of the sample, whose pre-review makes one", () => {
    const calls = STEPS.find((s) => /your agent's calls/i.test(s.title))!;
    expect(calls.target).toMatch(/\.call/);
    expect(calls.text).toMatch(/dashed/);
    expect(Object.keys(sample.prereviews ?? {})).toContain(
      "branch:wt/steep-alarm"
    );
  });

  test("it says a call is its mark alone, its words on hover, and that the spark tells the agent's marks from your checks", () => {
    const calls = STEPS.find((s) => /your agent's calls/i.test(s.title))!;
    expect(calls.text).toMatch(/hover/i);
    expect(calls.text).toMatch(/spark/);
    expect(calls.text).not.toMatch(/over the code|right under them/);
  });
});
