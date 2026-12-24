import { expect, test } from "vitest";

import type { Note, Pr, PrGraph } from "../../types";

// The store sets the page's theme on the document, and the bell was turned on in this browser: stand-ins for both
Object.assign(globalThis, {
  document: {
    documentElement: {
      setAttribute() {},
      removeAttribute() {},
      style: { setProperty() {} },
      classList: { toggle() {} },
    },
  },
  screen: { width: 1440 },
  localStorage: {
    getItem: (key: string) => (key === "treefy:turns" ? "true" : null),
    setItem() {},
  },
});
const { name, notes, resolvedHere, set, toasts } = await import("../../store");
const { graph, inside } = await import("../../shared/prs");
await import("./TurnBell");

const pr = (more: Partial<Pr>): Pr => ({
  id: "pr:tray:5",
  number: 5,
  repo: "tray",
  title: "A lid for the pot",
  state: "open",
  base: "main",
  head: "wt/lid",
  entry: "branch:wt/lid",
  tip: "one",
  created: "2026-12-20T10:00:00Z",
  additions: 1,
  deletions: 0,
  files: [],
  mentions: [],
  ...more,
});

test("the bell tells of every repo of a workspace, naming it: new commits and failing checks there, never on the branch its own checkout is on, nor what the first read says", () => {
  const own: PrGraph = { base: "main", source: "github", prs: [] };
  const tray = (...prs: Pr[]) =>
    (inside.value = {
      at: "tea",
      graphs: [{ ...own, repo: "tray", on: "wt/mine", prs }],
    });
  const mine = { id: "pr:tray:6", number: 6, head: "wt/mine" };
  set({ sound: false });
  name.value = "tea";
  graph.value = { at: "tea", g: own };
  tray(pr({}), pr(mine));
  expect(toasts.value).toEqual([]);
  tray(pr({ tip: "two" }), pr({ ...mine, tip: "two" }));
  const failing = [{ name: "lint" }];
  tray(
    pr({
      tip: "two",
      checks: { state: "fail", pass: 0, fail: 1, pending: 0, failing },
    }),
    pr({ ...mine, tip: "two" })
  );
  expect(toasts.value.map((t) => t.text)).toEqual([
    "New commits on wt/lid in tray: tray #5 A lid for the pot",
    "Checks failing on tray #5: lint",
  ]);
});

test("the bell tells of your agent's answer whoever reads it first, the server's word of the change as the bell's own look; never of a note you resolved yourself", () => {
  const note = (id: string, more: Partial<Note> = {}): Note => ({
    id,
    session: "s1",
    at: {},
    text: `The ${id}`,
    created: "2026-12-20T10:00:00Z",
    ...more,
  });
  set({ sound: false });
  toasts.value = [];
  notes.value = [note("lid"), note("spout"), note("handle")];
  // As the page reads them when the server tells a change
  const resolved = "2026-12-20T11:00:00Z";
  notes.value = [
    note("lid", { resolved, reply: "It fits now" }),
    note("spout"),
    note("handle"),
  ];
  expect(toasts.value.map((t) => t.text)).toEqual([
    "Your agent answered a note: It fits now",
  ]);
  // Read again, it's no news; resolved without a word, its own words say which
  notes.value = [...notes.value];
  notes.value = notes.value.map((n) =>
    n.id === "spout" ? { ...n, resolved } : n
  );
  expect(toasts.value.map((t) => t.text)).toEqual([
    "Your agent answered a note: It fits now",
    "Your agent answered a note: The spout",
  ]);
  resolvedHere.add("handle");
  notes.value = notes.value.map((n) => ({ ...n, resolved }));
  expect(toasts.value).toHaveLength(2);
});
