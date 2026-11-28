import { setTimeout as sleep } from "node:timers/promises";

import type { Review } from "@treefy/core";
import { expect, test } from "vitest";

import type { Entry, Project, Source, Tour } from "./types";

// The store sets the page's theme and sizes on the document: a stand-in for the browser's

(globalThis as { document?: unknown }).document = {
  documentElement: {
    setAttribute() {},
    removeAttribute() {},
    style: { setProperty() {} },
    classList: { toggle() {} },
  },
};
const store = await import("./store");

/** A made-up repo's source: each review at the head it holds now, and the reviews it was asked for. */
let head = "h1";
const asked: string[] = [];
let told = (_: string) => {};
const written = new Map<string, Tour>();
store.src.value = {
  snapshot: false,
  listen: (on: (p: string) => void) => void (told = on),
  project: async () => store.project.value!,
  review: async (_: string, entry: string) => (
    asked.push(entry),
    {
      target: { kind: "branch", name: entry },
      repos: [{ path: "", base: "b0", head }],
      docs: [],
      files: [],
      links: [],
      flags: [],
    } as unknown as Review
  ),
  sessions: async () => ({ sessions: [] }),
  notes: async () => [],
  tour: async (_: string, entry: string) => written.get(entry),
} as unknown as Source;
const entry = (id: string): Entry =>
  ({
    id,
    label: id,
    target: id.startsWith("commit:")
      ? { kind: "commit", rev: id.slice(7) }
      : { kind: "branch", name: id.slice(7) },
  }) as unknown as Entry;

test("a change the server tells reads again every review read here, on any view: the one open, and the rest a pass at most every few seconds", async () => {
  store.name.value = "repo";
  store.project.value = {
    entries: ["branch:open", "branch:other", "commit:c1"].map(entry),
  } as unknown as Project;
  store.route.value = { view: "review", entry: "branch:open" };
  for (const id of ["branch:open", "branch:other", "commit:c1"]) {
    await store.loadReview(id);
  }
  store.listen();
  asked.length = 0;
  // An agent commits on the branch not open: its review is read again, a commit's never
  head = "h2";
  told("repo");
  await sleep(0);
  expect(asked.sort()).toEqual(["branch:open", "branch:other"]);
  expect(store.reviews.value.get("branch:other")?.repos[0]?.head).toBe("h2");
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
