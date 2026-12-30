import { beforeEach, expect, test, vi } from "vitest";

import type { Anchor, Note } from "../../types";

// The page's theme and what this browser keeps: a stand-in for the browser's
const kept = new Map<string, string>();
Object.assign(globalThis, {
  document: {
    documentElement: {
      setAttribute() {},
      removeAttribute() {},
      style: { setProperty() {} },
      classList: { toggle() {} },
    },
  },
  localStorage: {
    getItem: (k: string) => kept.get(k) ?? null,
    setItem: (k: string, v: string) => void kept.set(k, v),
  },
  screen: { width: 1440 },
});
/** The window's draft and the store as a page just loaded has them, on a change. */
async function load(entry: string) {
  vi.resetModules();
  const store = await import("../../store");
  const draft = await import("./draft");
  store.route.value = { view: "diff", entry };
  store.name.value = "shop";
  return { ...store, ...draft };
}
const at = (entry: string, line: number): Anchor => ({
  file: "src/pay.ts",
  lines: [line, line],
  from: { view: "diff", entry, label: "Diff › pay.ts" },
});
beforeEach(() => kept.clear());

test("a draft is one: after a reload its places, what it asks and its change are there with its words, whatever change is on screen", async () => {
  const a = await load("branch:a");
  a.noteRefs.value = [at("branch:a", 3), at("branch:a", 9)];
  a.nextKind.value = "must-fix";
  a.compose({ text: "Charge once" });
  const b = await load("branch:b");
  expect([b.noteRefs.value, b.nextKind.value, b.composer.value]).toMatchObject([
    [at("branch:a", 3), at("branch:a", 9)],
    "must-fix",
    { text: "Charge once", entry: "branch:a" },
  ]);
  // More of it written here goes with it; a place picked here moves it here
  b.compose({ text: "Charge once." });
  expect(b.composer.value.entry).toBe("branch:a");
  b.noteRefs.value = [...b.noteRefs.value, at("branch:b", 1)];
  expect(b.composer.value.entry).toBe("branch:b");
  // Sent, or emptied, the next one is where it begins
  b.clear();
  expect([b.noteRefs.value, b.nextKind.value]).toEqual([[], undefined]);
  b.compose({ text: "Why?" });
  b.route.value = { view: "diff", entry: "branch:c" };
  b.compose({ text: "" });
  b.compose({ text: "And here?" });
  expect(b.composer.value.entry).toBe("branch:c");
});

test("each project has its own, and a sent note's edit is apart from what was being written, back as it's put away; one kept by an older treefy is read", async () => {
  kept.set(
    "treefy:unsent:shop",
    JSON.stringify({ images: [], text: "Older words" })
  );
  const s = await load("branch:a");
  expect(s.composer.value).toMatchObject({ text: "Older words" });
  s.noteRefs.value = [at("branch:a", 3)];
  s.name.value = "cafe";
  expect([s.composer.value.text, s.noteRefs.value]).toEqual(["", []]);
  s.name.value = "shop";
  expect([s.composer.value.text, s.noteRefs.value]).toEqual([
    "Older words",
    [at("branch:a", 3)],
  ]);
  const sent = {
    id: "n1",
    session: "s1",
    created: "",
    text: "Sent",
    kind: "question",
    at: at("branch:a", 7),
  } as Note;
  s.notes.value = [sent];
  s.editNote(sent);
  s.compose({ text: "Sent, and more" });
  s.nextKind.value = undefined;
  // Another project and back: the edit goes on as it was, once the notes are read
  s.name.value = "cafe";
  s.editing.value = undefined;
  s.notes.value = [];
  s.name.value = "shop";
  s.notes.value = [sent];
  expect([
    (s.editing.value as Note | undefined)?.id,
    s.composer.value.text,
    s.nextKind.value,
    s.noteRefs.value,
  ]).toEqual(["n1", "Sent, and more", undefined, [at("branch:a", 7)]]);
  s.clear();
  expect([s.editing.value, s.composer.value.text, s.noteRefs.value]).toEqual([
    undefined,
    "Older words",
    [at("branch:a", 3)],
  ]);
});
