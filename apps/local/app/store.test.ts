import { readFileSync } from "node:fs";
import { join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";

import type { Review } from "@treefy/core";
import { expect, test } from "vitest";

import { applied } from "./types";
import type {
  Entry,
  Note,
  Project,
  ReviewChange,
  Reviewed,
  Source,
  Tour,
} from "./types";

// The store sets the page's theme and sizes on the document: a stand-in for the browser's

let shown = () => {};
const page = {
  hidden: false,
  addEventListener: (_: string, on: () => void) => void (shown = on),
  documentElement: {
    setAttribute() {},
    removeAttribute() {},
    style: { setProperty() {} },
    classList: { toggle() {} },
  },
};
(globalThis as { document?: unknown }).document = page;
(globalThis as { screen?: unknown }).screen = { width: 1440 };
// This browser's kept settings, from before the minimap was Auto, On or Off: it was turned off
let keptSettings = JSON.stringify({ minimap: false });
(globalThis as { localStorage?: unknown }).localStorage = {
  getItem: (k: string) => (k === "treefy:settings" ? keptSettings : null),
  setItem: (k: string, v: string) =>
    void (k === "treefy:settings" && (keptSettings = v)),
};
const store = await import("./store");

/** A made-up repo's source: each review at the head it holds now, and the reviews it was asked for. */
let head = "h1";
const asked: string[] = [];
/** The entries whose review can't be read now. */
const broken = new Set<string>();
let told = (_?: string, _marks?: boolean) => {};
const written = new Map<string, Tour>();
// The review file, as the server keeps it: each read and write waits for `hold`
let file: Record<string, Reviewed> = {};
const saved: ReviewChange[] = [];
let hold = Promise.resolve();
store.src.value = {
  snapshot: false,
  listen: (on: (p?: string, marks?: boolean) => void) => void (told = on),
  project: async () => store.project.value!,
  review: async (_: string, entry: string) => {
    asked.push(entry);
    if (broken.has(entry)) {
      throw new Error(`${entry} can't be read`);
    }
    return {
      target: { kind: "branch", name: entry },
      repos: [{ path: "", base: "b0", head }],
      docs: [],
      files: [],
      links: [],
      flags: [],
    } as unknown as Review;
  },
  sessions: async () => ({ sessions: [] }),
  notes: async () => [],
  tour: async (_: string, entry: string) => written.get(entry),
  reviewed: async () => (await hold, structuredClone(file)),
  async saveReview(_: string, c: ReviewChange) {
    await hold;
    saved.push(c);
    file = { ...file, [c.entry]: applied(file[c.entry], c) };
    return { [c.entry]: file[c.entry]! };
  },
} as unknown as Source;
const entry = (id: string): Entry =>
  ({
    id,
    label: id,
    target: id.startsWith("commit:")
      ? { kind: "commit", rev: id.slice(7) }
      : { kind: "branch", name: id.slice(7) },
  }) as unknown as Entry;

test("on Overview, a change the server tells reads again every review read here: the one open, and the rest a pass at most every few seconds; one whose read failed too, which the change may have fixed", async () => {
  store.name.value = "repo";
  const ids = ["branch:open", "branch:other", "branch:sick", "commit:c1"];
  store.project.value = { entries: ids.map(entry) } as unknown as Project;
  store.route.value = { view: "overview", entry: "branch:open" };
  broken.add("branch:sick");
  for (const id of ids) {
    await store.loadReview(id).catch(() => {});
  }
  expect(store.errors.value.has("branch:sick")).toBe(true);
  store.listen();
  asked.length = 0;
  // An agent commits on the branch not open: its review is read again, a commit's never
  head = "h2";
  broken.clear();
  told("repo");
  await sleep(0);
  expect(asked.sort()).toEqual(["branch:open", "branch:other", "branch:sick"]);
  expect(store.reviews.value.get("branch:other")?.repos[0]?.head).toBe("h2");
  expect(store.reviews.value.get("branch:sick")?.repos[0]?.head).toBe("h2");
});

test("on any other view, only what's on screen is read again, the one open and one a view shows beside it; the rest let go, and read anew once shown", async () => {
  await sleep(3000);
  store.route.value = { view: "review", entry: "branch:open" };
  await store.loadTour("branch:other");
  const hide = store.showReview("branch:sick");
  asked.length = 0;
  head = "h3";
  told("repo");
  await sleep(0);
  expect(asked.sort()).toEqual(["branch:open", "branch:sick"]);
  expect(store.reviews.value.get("branch:sick")?.repos[0]?.head).toBe("h3");
  expect(store.reviews.value.has("branch:other")).toBe(false);
  expect(store.tours.value.has("branch:other")).toBe(false);
  // A commit's never changes: it's kept
  expect(store.reviews.value.has("commit:c1")).toBe(true);
  await store.loadReview("branch:other");
  expect(store.reviews.value.get("branch:other")?.repos[0]?.head).toBe("h3");
  // No longer shown, it's let go as the others are
  hide();
  await sleep(3000);
  told("repo");
  await sleep(0);
  expect([...store.reviews.value.keys()].sort()).toEqual([
    "branch:open",
    "commit:c1",
  ]);
});

test("a hidden page asks for nothing as changes are told, and once for them all when it shows again", async () => {
  store.route.value = { view: "review", entry: "branch:open" };
  await store.loadReview("branch:open");
  asked.length = 0;
  page.hidden = true;
  told("repo");
  told("repo", true);
  told("repo");
  await sleep(0);
  expect(asked).toEqual([]);
  page.hidden = false;
  shown();
  await sleep(0);
  expect(asked).toEqual(["branch:open"]);
  shown();
  await sleep(0);
  expect(asked).toHaveLength(1);
  // A mark another window made, then a change: both are read
  page.hidden = true;
  const was = file;
  file = {
    "branch:open": applied(undefined, {
      entry: "branch:open",
      mark: { m9: { rev: "h1", at: new Date().toISOString() } },
    }),
  };
  told("repo", true);
  told("repo");
  page.hidden = false;
  shown();
  await sleep(10);
  expect(asked).toHaveLength(2);
  expect([...store.marks.value]).toEqual(["m9"]);
  file = was;
});

test("a review still being read as a change is told is asked for again, as it may have been read before it", async () => {
  await sleep(3000);
  store.reviews.value = new Map();
  let free = () => {};
  const { review } = store.src.value;
  store.src.value.review = async (...args) => {
    const r = await review(...args);
    await new Promise<void>((done) => (free = done));
    return r;
  };
  asked.length = 0;
  const first = store.loadReview("branch:open");
  await sleep(0);
  store.src.value.review = review;
  told("repo");
  free();
  await first;
  expect(asked).toEqual(["branch:open", "branch:open"]);
});

test("a review that can't be read again stays, as one that may be old: quiet for a moment, and read again after it; an older read that comes in last changes nothing", async () => {
  await store.loadReview("branch:open");
  broken.add("branch:open");
  head = "h8";
  const was = store.reviews.value.get("branch:open");
  await store.reread("branch:open");
  expect(store.reviews.value.get("branch:open")).toBe(was);
  expect(store.stale.value.get("branch:open")).toMatchObject({
    said: false,
    why: "branch:open can't be read",
  });
  // Read again by itself, and failed again: no moment's failure
  const { since } = store.stale.value.get("branch:open")!;
  await sleep(2100);
  expect(store.stale.value.get("branch:open")).toMatchObject({
    said: true,
    since,
  });
  broken.clear();
  await store.reread("branch:open");
  expect(store.stale.value.size).toBe(0);
  expect(store.reviews.value.get("branch:open")?.repos[0]?.head).toBe("h8");
  // The first of two reads answered last, with what was there before; then one that fails last
  const { review } = store.src.value;
  for (const end of ["old", "failed"]) {
    let free = () => {};
    store.src.value.review = async (...args) => {
      const r = await review(...args);
      await new Promise<void>((done) => (free = done));
      if (end === "failed") {
        throw new Error("late");
      }
      return r;
    };
    const first = store.reread("branch:open");
    await sleep(0);
    store.src.value.review = review;
    head = `${end}+1`;
    await store.reread("branch:open");
    free();
    await first;
    expect(store.reviews.value.get("branch:open")?.repos[0]?.head).toBe(head);
    expect(store.stale.value.size).toBe(0);
  }
  // One asked for before the one that failed, read after it: from before the change, perhaps
  let free = () => {};
  store.src.value.review = async (...args) => {
    const r = await review(...args);
    await new Promise<void>((done) => (free = done));
    return r;
  };
  const before = store.reread("branch:open");
  await sleep(0);
  store.src.value.review = review;
  broken.add("branch:open");
  await store.reread("branch:open");
  free();
  await before;
  expect(store.stale.value.has("branch:open")).toBe(true);
  broken.clear();
  await store.reread("branch:open");
  expect(store.stale.value.size).toBe(0);
});

test("a tour read here is read again as the server tells a change, so one the agent writes after you ask for it shows", async () => {
  await store.loadTour("branch:open");
  expect(store.tours.value.get("branch:open")).toBeNull();
  const tour = { title: "The change", steps: [] } as unknown as Tour;
  written.set("branch:open", tour);
  told("repo");
  await sleep(0);
  expect(store.tours.value.get("branch:open")).toEqual(tour);
});

test("your review shows at once, and goes to the Source in order; a read a change here overtook is dropped; told the file changed, it's read again, and nothing more", async () => {
  file = { "branch:other": { marks: ["o"], marked: {}, answers: {} } };
  store.loadMarks();
  await sleep(10);
  expect([...store.marksIn("branch:other")]).toEqual(["o"]);
  // The server slow to answer: a read asked, then a check and its undo, an answer, a verdict
  let go = () => {};
  hold = new Promise((done) => (go = done));
  store.loadMarks();
  store.revNow.value = "h1";
  store.mark(["m1"], true, () => ({ file: "a.ts", lines: ["+a"] }));
  store.mark(["m1"], false);
  store.mark(["m2"], true);
  store.changeReview({ answers: { "Why?": "so" } });
  expect([
    [...store.marks.value],
    Object.keys(store.marked.value),
    store.reviewed.value["branch:open"]?.answers,
  ]).toEqual([["m2"], ["m2"], { "Why?": "so" }]);
  go();
  await sleep(10);
  // The read answered before the changes reached the file: dropped, so they still show
  expect([...store.marks.value]).toEqual(["m2"]);
  expect(saved.map((c) => Object.keys(c))).toEqual([
    ["entry", "mark"],
    ["entry", "unmark"],
    ["entry", "mark"],
    ["entry", "answers"],
  ]);
  expect(file["branch:open"]).toMatchObject({
    marks: ["m2"],
    marked: { m2: { rev: "h1" } },
    answers: { "Why?": "so" },
  });
  // Another app marks: told so, the file is read again, and no review
  file = {
    ...file,
    "branch:open": applied(file["branch:open"], {
      entry: "branch:open",
      mark: { m3: { rev: "h1", at: new Date().toISOString() } },
    }),
  };
  asked.length = 0;
  told("repo", true);
  await sleep(10);
  expect([[...store.marks.value], asked]).toEqual([["m2", "m3"], []]);
  // Told that anything may have changed, unheard, as another window's stream is taken over: both are read
  file = {
    ...file,
    "branch:open": applied(file["branch:open"], {
      entry: "branch:open",
      mark: { m4: { rev: "h1", at: new Date().toISOString() } },
    }),
  };
  told();
  await sleep(10);
  expect([...store.marks.value]).toEqual(["m2", "m3", "m4"]);
  expect(asked).toContain("branch:open");
});

test("with the server gone, what you mark is not shown as read: each refused goes back to what it last had", async () => {
  file = {
    "branch:open": { marks: ["m1"], marked: {}, answers: {} },
  };
  store.loadMarks();
  await sleep(10);
  const { reviewed, saveReview } = store.src.value;
  store.mark(["m2"], true);
  await sleep(10);
  const gone = () => Promise.reject(new Error("Failed to fetch"));
  Object.assign(store.src.value, { reviewed: gone, saveReview: gone });
  store.mark(["m3"], true);
  store.mark(["m4"], true);
  store.mark(["m1"], false);
  expect([...store.marks.value]).toEqual(["m2", "m3", "m4"]);
  await sleep(10);
  expect([...store.marks.value]).toEqual(["m1", "m2"]);
  expect(store.toasts.value.at(-1)?.text).toBe("Not saved: Failed to fetch");
  // One refused alone, the next taken: what the server has shows, its news too
  let once = true;
  Object.assign(store.src.value, {
    reviewed,
    saveReview: (n: string, c: ReviewChange) =>
      once ? ((once = false), gone()) : saveReview(n, c),
  });
  store.mark(["m5"], true);
  store.mark(["m6"], true);
  await sleep(10);
  expect([...store.marks.value]).toEqual(["m1", "m2", "m6"]);
});

test("an ask is a note in the session shown, whose window stays shut: Initialize treefy now's, to set treefy up as the skill says, else ask you to install it", async () => {
  const notes: { text: string; session: string }[] = [];
  // The server's session: the note saved, then read back
  Object.assign(store.src.value, {
    activate: async () => {},
    saveNote: async (_: string, n: { text: string; session: string }) => (
      notes.push(n),
      n
    ),
    sessions: async () => ({ active: notes[0]?.session, sessions: [] }),
    notes: async () => notes,
  });
  store.sessionOpen.value = false;
  await store.askAgent(store.SETUP_ASK);
  expect(notes).toHaveLength(1);
  expect(notes[0]!.text).toContain("“Setting treefy up in a repo”");
  expect(notes[0]!.text).toContain(
    "curl -fsSL https://treefy.ouzx.me/install.sh | sh"
  );
  expect(notes[0]!.text).toContain(
    "irm https://treefy.ouzx.me/install.ps1 | iex"
  );
  expect([store.sessionOpen.value, store.notes.value.at(-1)?.text]).toEqual([
    false,
    notes[0]!.text,
  ]);
});

test("a place to note opens a box there, the window shut; with the window open it joins the note written in it, once; another project closes the box", async () => {
  const { noteRefs, noting, replace, sessionOpen, writeNote } = store;
  replace({ view: "files", entry: "branch:open", file: "src/a.ts" });
  const at = { file: "src/a.ts", lines: [3, 5] as [number, number] };
  writeNote(at);
  expect([sessionOpen.value, noteRefs.value]).toEqual([false, []]);
  // The change it's on and where it was written, as the box opened, whatever page shows as it's sent
  expect(noting.value).toMatchObject({ at, entry: "branch:open" });
  expect(noting.value!.at.from?.label).toContain("a.ts");
  const first = noting.value!.id;
  writeNote();
  expect(noting.value).toMatchObject({ at: {} });
  expect(noting.value!.id).not.toBe(first);
  sessionOpen.value = true;
  writeNote(at);
  writeNote(at);
  expect(noteRefs.value).toMatchObject([at]);
  noteRefs.value = [];
  sessionOpen.value = false;
  void store.open("third").catch(() => {});
  expect(noting.value).toBeUndefined();
});

test("the session's tab shows unless its setting is off", () => {
  expect(store.DEFAULTS.sessionTab).toBe(true);
});

test("a project read that another open overtook is dropped: the tour's sample stays, whatever the first read brings late", async () => {
  const was = store.src.value;
  let late: (p: Project) => void = () => {};
  store.src.value = {
    ...was,
    project: () => new Promise<Project>((done) => (late = done)),
  } as Source;
  const first = store.open("real");
  const sample = { entries: [] } as unknown as Project;
  store.src.value = { ...was, project: async () => sample } as Source;
  await store.open("tea-timer");
  late({ entries: [entry("branch:real")] } as unknown as Project);
  await first;
  expect(store.name.value).toBe("tea-timer");
  expect(store.project.value).toBe(sample);
  store.src.value = was;
});

test("a tree drawn goes to the server, which keeps it for its run, and the page opens on it, a step of its own; a snapshot page keeps it itself", async () => {
  const was = store.src.value;
  const kept = new Map<string, string>();
  store.src.value = {
    ...was,
    draw: async (text: string) => (kept.set("k1", text), "k1"),
    drawn: async (id: string) => kept.get(id),
  };
  await store.draw("Root\n└── a");
  expect(store.route.value).toEqual({ view: "draw", id: "k1" });
  expect(store.toHash(store.route.value)).toBe("#draw?id=k1");
  expect(store.fromHash("#draw?id=k1")).toEqual({ view: "draw", id: "k1" });
  // Diff's address: the change, and the card picked, as Review's
  expect(
    store.fromHash("#diff?entry=branch%3Awt%2Fx&file=src%2Fa.ts&hunk=0")
  ).toEqual({ view: "diff", entry: "branch:wt/x", file: "src/a.ts", hunk: 0 });
  expect(await store.drawing("k1")).toBe("Root\n└── a");
  kept.set("k2", "Other\n└── b");
  expect(await store.drawing("k2")).toBe("Other\n└── b");
  expect(await store.drawing("k3")).toBeUndefined();
  // A snapshot page has no server: the page keeps the tree for as long as it's open
  store.src.value = {
    ...was,
    snapshot: true,
    draw: undefined,
    drawn: undefined,
  };
  await store.draw("Third\n└── c");
  const { id } = store.route.value;
  expect(id).toBeTruthy();
  expect(await store.drawing(id!)).toBe("Third\n└── c");
  store.src.value = was;
});

test("a toast eases out a moment before it goes, so it never just blinks off", async () => {
  const { vi } = await import("vitest");
  vi.useFakeTimers();
  store.toast("Saved");
  const mine = () => store.toasts.value.find((t) => t.text === "Saved");
  expect(mine()?.out).toBeFalsy();
  vi.advanceTimersByTime(2400);
  expect(mine()?.out).toBe(true);
  vi.advanceTimersByTime(300);
  expect(mine()).toBeUndefined();
  vi.useRealTimers();
});

test("a toast of a kind takes the place of the one of its kind showing: a list's first change, then its last, say only the last", () => {
  store.toast("This node's first change", "edge");
  store.toast("Saved");
  store.toast("This node's last change", "edge");
  const texts = store.toasts.value.map((t) => t.text);
  expect(texts).not.toContain("This node's first change");
  expect(texts).toEqual(
    expect.arrayContaining(["Saved", "This node's last change"])
  );
});

test("the same words again, while they show, start them over rather than stack a second", async () => {
  const { vi } = await import("vitest");
  vi.useFakeTimers();
  store.toast("The node's last change");
  vi.advanceTimersByTime(2000);
  store.toast("The node's last change");
  const same = () =>
    store.toasts.value.filter((t) => t.text === "The node's last change");
  expect(same()).toHaveLength(1);
  vi.advanceTimersByTime(2000);
  expect(same()).toHaveLength(1);
  expect(same()[0]?.out).toBeFalsy();
  vi.advanceTimersByTime(700);
  expect(same()).toHaveLength(0);
  vi.useRealTimers();
});

test("a card shows the lines around the changes by default again, a minimap on a long one; the whole file is a setting and Alt and V (round 17)", () => {
  expect(store.DEFAULTS.lines).toBe("around");
  expect(store.DEFAULTS.minimap).toBe("auto");
});

test("the minimap is Auto, On or Off, Auto by default; a switch kept from before reads as it was, on as Auto, off as Off (round 15)", () => {
  expect(store.minimapOf(true)).toBe("auto");
  expect(store.minimapOf(false)).toBe("off");
  expect(store.minimapOf("on")).toBe("on");
  expect(store.minimapOf(undefined)).toBe("auto");
  // This browser kept it off before round 15: it opens on Off
  expect(store.settings.value.minimap).toBe("off");
});

test("the picture's blur is 12 by default; kept under its old name, one you picked stays, and the 8 every other setting's change kept with it doesn't (ADR-170)", () => {
  expect(store.DEFAULTS.pictureBlur).toBe(12);
  expect(store.blurOf({})).toBe(12);
  expect(store.blurOf({ blur: 8, theme: "dark" })).toBe(12);
  expect(store.blurOf({ blur: 0 })).toBe(0);
  expect(store.blurOf({ blur: 20 })).toBe(20);
  expect(store.blurOf({ blur: 20, pictureBlur: 8 })).toBe(8);
});

test("a picture kept that treefy no longer draws is the default; one it draws, yours and none stay (ADR-171)", () => {
  for (const gone of ["paper", "orbits", "silk", undefined]) {
    expect(store.pictureOf(gone)).toBe("ours");
  }
  for (const there of ["blobs", "lake", "yours", "none"]) {
    expect(store.pictureOf(there)).toBe(there);
  }
});

test("a setting never changed isn't kept, so it follows its default as that changes", () => {
  const was = keptSettings;
  keptSettings = "{}";
  store.set({ sound: false });
  expect(JSON.parse(keptSettings)).toEqual({ sound: false });
  store.set({ sound: true });
  keptSettings = was;
});

test("a color theme is a setting of its own beside the theme, treefy's by default: the root wears another's name, treefy's none (round 14)", () => {
  expect(store.DEFAULTS.colors).toBe("treefy");
  expect(store.COLORS[0].id).toBe("treefy");
  const root = document.documentElement as unknown as Record<string, unknown>;
  const was = { set: root.setAttribute, remove: root.removeAttribute };
  const attrs = new Map<string, string>();
  root.setAttribute = (k: string, v: string) => attrs.set(k, v);
  root.removeAttribute = (k: string) => attrs.delete(k);
  store.set({ colors: "kiln" });
  expect(attrs.get("data-colors")).toBe("kiln");
  store.set({ colors: "treefy" });
  expect(attrs.has("data-colors")).toBe(false);
  Object.assign(root, { setAttribute: was.set, removeAttribute: was.remove });
  // Each named here has its palette in the sheet, light and dark
  const sheet = readFileSync(
    join(import.meta.dirname, "shared/palettes.css"),
    "utf-8"
  );
  for (const c of store.COLORS) {
    expect(sheet, c.id).toContain(`[data-colors="${c.id}"]`);
  }
});

test("the box's Switch color theme goes one along, past the last to treefy's, and says which (round 14)", () => {
  const { COLORS, cycleColors, set, settings, toasts } = store;
  set({ colors: COLORS.at(-1)!.id });
  cycleColors();
  expect(settings.value.colors).toBe("treefy");
  cycleColors();
  expect(settings.value.colors).toBe(COLORS[1].id);
  expect(toasts.value.at(-1)!.text).toContain(COLORS[1].name);
  set({ colors: "treefy" });
});

test("undo goes back where the step was taken and says what it took back", async () => {
  const { go, replace, route, step, toasts, undo } = store;
  replace({ view: "review", entry: "branch:x", file: "a.ts", hunk: 0 });
  let undone = 0;
  step("Marked 1 change reviewed", () => undone++);
  go({ view: "review", entry: "branch:x", file: "b.ts", hunk: 2 });
  await undo();
  expect(undone).toBe(1);
  expect(route.value).toMatchObject({ file: "a.ts", hunk: 0 });
  expect(toasts.value.at(-1)?.text).toBe("Undone: Marked 1 change reviewed");
});

test("undo and redo run back where the step was taken, so its change is the one they write to; another project forgets them", async () => {
  const { go, redo, replace, route, step, steps, undo } = store;
  replace({ view: "review", entry: "branch:a", file: "a.ts", hunk: 0 });
  const at: (string | undefined)[] = [];
  step(
    "Marked 1 change reviewed",
    () => at.push(route.value.entry),
    () => at.push(route.value.entry)
  );
  go({ view: "review", entry: "branch:b" });
  await undo();
  go({ view: "review", entry: "branch:c" });
  await redo();
  expect(at).toEqual(["branch:a", "branch:a"]);
  step("Note deleted", () => undefined);
  void store.open("another").catch(() => undefined);
  expect(steps.value).toEqual([]);
  expect(await undo()).toBe(false);
});

test("a step taken where the route names no change, as Settings' Clear over Overview, is undone on the change it was on, another first in the list since", async () => {
  const { active, project, redo, replace, step, undo } = store;
  const was = project.value;
  const list = (...ids: string[]) =>
    (project.value = { entries: ids.map(entry) } as unknown as Project);
  replace({ view: "overview" });
  list("branch:b", "branch:c");
  const at: (string | undefined)[] = [];
  step(
    "Cleared 1 mark",
    () => at.push(active.value),
    () => at.push(active.value)
  );
  // Nothing moved: it's undone where you are, no change named for it
  await undo();
  expect(store.route.value).toEqual({ view: "overview" });
  await redo();
  // An agent's new branch comes first
  list("branch:a", "branch:b", "branch:c");
  await undo();
  expect(at).toEqual(["branch:b", "branch:b", "branch:b"]);
  project.value = was;
});

test("redo takes again what undo took back, there, and a new step ends what's left to redo", async () => {
  const { go, redo, replace, route, step, toasts, undo } = store;
  replace({ view: "review", entry: "branch:x", file: "a.ts", hunk: 0 });
  let on = 0;
  step(
    "Marked 1 change reviewed",
    () => on--,
    () => on++
  );
  on = 1;
  go({ view: "review", entry: "branch:x", file: "b.ts", hunk: 2 });
  await undo();
  expect(on).toBe(0);
  go({ view: "review", entry: "branch:x", file: "c.ts", hunk: 1 });
  expect(await redo()).toBe(true);
  expect(on).toBe(1);
  expect(route.value).toMatchObject({ file: "a.ts", hunk: 0 });
  expect(toasts.value.at(-1)?.text).toBe("Redone: Marked 1 change reviewed");
  // Undone again, then a new step: nothing is left to redo
  await undo();
  step("Note deleted", () => undefined);
  expect(await redo()).toBe(false);
});

test("undo in the Wizard goes back to the step it was taken at, so what it took back shows", async () => {
  const { go, replace, route, step, undo } = store;
  replace({ view: "wizard", entry: "branch:x", step: 2 });
  step("Marked 1 change reviewed", () => undefined);
  go({ view: "wizard", entry: "branch:x", step: 3 });
  await undo();
  expect(route.value.step).toBe(2);
});

test("a note deleted is given back as the store held it, so its undo brings back your agent's reply written since the page read it", async () => {
  const was = store.src.value;
  const page = {
    id: "n1",
    session: "s1",
    at: {},
    text: "Why the wait?",
    created: "2026-12-01T10:00:00Z",
  } as Note;
  const held = {
    ...page,
    reply: "The tea steeps.",
    resolved: "2026-12-01T11:00:00Z",
  };
  const deleted: string[] = [];
  store.src.value = {
    ...was,
    notes: async () => [held],
    deleteNote: async (of: string, id: string) =>
      void deleted.push(`${of}: ${id}`),
  } as Source;
  store.notes.value = [page];
  expect(await store.dropNote("n1")).toEqual(held);
  // Another project opened while the store is asked: it's deleted where it was written
  const at = store.name.value;
  store.notes.value = [page];
  const gone = store.dropNote("n1");
  store.name.value = "other";
  await gone;
  expect(deleted).toEqual([`${at}: n1`, `${at}: n1`]);
  store.name.value = at;
  store.src.value = was;
});

test("the session's notes are each project's own, and what's being written is let go of: none of them in another opened; one whose notes can't be read says so", async () => {
  const was = store.src.value;
  const mine = { id: "n1", session: "s1", at: {}, text: "Why?" } as Note;
  store.src.value = {
    ...was,
    project: async () => ({ entries: [] }) as unknown as Project,
    // The second's sessions can't be read
    sessions: async (at: string) => {
      if (at === "second") {
        throw new Error("no sessions");
      }
      return { active: "s1", sessions: [{ id: "s1" }] };
    },
    notes: async () => [mine],
  } as unknown as Source;
  const { nextKind, noteRefs, notes, open, sessionId, sessionList } = store;
  const { editing, notesFrom, notesWhy } = store;
  await open("first");
  await sleep(0);
  expect(notes.value).toEqual([mine]);
  noteRefs.value = [{ file: "src/a.ts", lines: [3, 3] }];
  nextKind.value = "question";
  editing.value = mine;
  await open("second");
  await sleep(0);
  expect([
    notes.value,
    noteRefs.value,
    nextKind.value,
    editing.value,
    sessionId.value,
    sessionList.value,
  ]).toEqual([[], [], undefined, undefined, undefined, []]);
  expect([notesFrom.value, notesWhy.value]).toEqual([undefined, "no sessions"]);
  await open("first");
  await sleep(0);
  expect([notes.value, notesFrom.value]).toEqual([[mine], "first"]);
  store.src.value = was;
});

test("a read of the notes asked for before you turned to another session changes nothing as it comes in late, and what the one left asks still holds its change", async () => {
  const was = store.src.value;
  let active = "a";
  let gate = Promise.resolve();
  const note = (id: string, session: string) =>
    ({ id, session, at: {}, created: id, text: id }) as Note;
  const must = { ...note("n1", "a"), entry: "branch:open", kind: "must-fix" };
  const all = [must as Note, note("n2", "b")];
  store.src.value = {
    ...was,
    project: async () => ({ entries: [] }) as unknown as Project,
    sessions: async () => {
      const said = { active, sessions: [{ id: "a" }, { id: "b" }], asked: [] };
      await gate;
      return said;
    },
    notes: async (_: string, id: string) => all.filter((n) => n.session === id),
    activate: async (_: string, id: string) => void (active = id),
  } as unknown as Source;
  await store.open("first");
  await sleep(0);
  let go = () => {};
  gate = new Promise((done) => (go = done));
  const late = store.loadNotes(true);
  let read = () => {};
  gate = new Promise((done) => (read = done));
  const turned = store.openSession("b");
  await sleep(0);
  // The one left holds its change all along
  expect(store.askedOn("branch:open")).toMatchObject([{ session: "a" }]);
  read();
  await turned;
  go();
  await late;
  expect([store.sessionId.value, store.notes.value.map((n) => n.id)]).toEqual([
    "b",
    ["n2"],
  ]);
  store.src.value = was;
});

test("the first read of your review, overtaken by a change made meanwhile, is asked for again, so it's known what you checked", async () => {
  file = { "branch:other": { marks: ["o"], marked: {}, answers: {} } };
  store.name.value = "slow";
  store.changeReview({ seen: { rev: "r1", at: "" } }, "branch:open");
  await sleep(10);
  expect([store.marksFrom.value, [...store.marksIn("branch:other")]]).toEqual([
    "slow",
    ["o"],
  ]);
});

test("a note still being saved, or a session still being opened, as you open another project stays in its own", async () => {
  const was = store.src.value;
  const saves: string[] = [];
  let go = () => {};
  const held = new Promise<void>((done) => (go = done));
  store.src.value = {
    ...was,
    project: async () => ({ entries: [] }) as unknown as Project,
    sessions: async () => ({ active: null, sessions: [] }),
    activate: () => held,
    saveNote: async (at: string, n: Note) => (saves.push(at), n),
  } as unknown as Source;
  await store.open("first");
  const note = { id: "n2", session: "s2", at: {}, created: "" } as Note;
  const sent = [store.putNote(note), store.openSession("s3")];
  await store.open("second");
  go();
  await Promise.all(sent);
  expect(saves).toEqual(["first"]);
  expect(store.notes.value).toEqual([]);
  expect(store.sessionId.value).not.toBe("s3");
  store.src.value = was;
});

test("the review open whose read failed is asked for again as the server tells a change, at once", async () => {
  store.name.value = "repo";
  store.route.value = { view: "review", entry: "branch:ill" };
  broken.add("branch:ill");
  await store.loadReview("branch:ill").catch(() => {});
  expect(store.errors.value.has("branch:ill")).toBe(true);
  broken.clear();
  asked.length = 0;
  told("repo");
  await sleep(0);
  expect(asked).toContain("branch:ill");
});

test("a review that failed, then reads as the one shown before it, shows again: its branch gone and back at the same commit", async () => {
  const { review } = store.src.value;
  const same = await review("shop", "back");
  let gone = false;
  const answer = (e: string) =>
    gone ? Promise.reject(new Error("gone")) : review("shop", e);
  store.src.value = {
    ...store.src.value,
    // The page holds it already, so nothing newer than it is told
    review: async (_: string, e: string) => (await answer(e), same),
  };
  store.go({ view: "review", entry: "back" });
  gone = true;
  await store.loadReview("back").catch(() => {});
  expect(store.errors.value.has("back")).toBe(true);
  gone = false;
  told(store.name.value);
  await sleep(20);
  expect(store.reviews.value.get("back")).toBe(same);
  store.src.value = { ...store.src.value, review };
});

test("a mark made again with what it remembered, as undoing an unmark does, is as it was: when, at what revision, its lines", () => {
  store.route.value = { view: "review", entry: "branch:open" };
  store.revNow.value = "r1";
  store.mark(["k"], true, () => ({ file: "a.ts", lines: ["+a"] }));
  const was = store.marked.value;
  store.revNow.value = "r2";
  store.mark(["k"], false);
  store.mark(["k"], true, () => ({ file: "a.ts", lines: ["+b"] }), was);
  expect(store.marked.value.k).toEqual(was.k);
});

test("the app's home is Overview; a link to a page it no longer has goes there", () => {
  expect(store.home()).toEqual({ view: "overview" });
  expect(store.fromHash("#queue?entry=branch%3Awt%2Fx")).toBeUndefined();
});

test("a setting changed in another window stays as this one changes another; put back as they came, all of them go", () => {
  const was = store.settings.value;
  // The other window, opened beside this one: the theme it was given
  keptSettings = JSON.stringify({ ...was, theme: "dark" });
  store.set({ wrap: !was.wrap });
  expect(JSON.parse(keptSettings)).toEqual({
    ...was,
    theme: "dark",
    wrap: !was.wrap,
  });
  // This one looks as it did
  expect(store.settings.value).toEqual({ ...was, wrap: !was.wrap });
  store.set(store.DEFAULTS);
  expect(JSON.parse(keptSettings)).toEqual(store.DEFAULTS);
  store.set(was);
});
