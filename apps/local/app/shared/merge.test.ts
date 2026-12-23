import { describe, expect, test } from "vitest";

import type { Pr, TaskLine, Tasks } from "../types";

// The store, which tasks.ts reads the project open from, sets the page's theme on the document: a stand-in for the browser's
(globalThis as { document?: unknown }).document = {
  documentElement: {
    setAttribute() {},
    removeAttribute() {},
    style: { setProperty() {} },
    classList: { toggle() {} },
  },
};
(globalThis as { screen?: unknown }).screen = { width: 1440 };
const { plain, worksOf } = await import("./merge");

let n = 0;
const pr = (head: string, more: Partial<Pr> = {}): Pr => ({
  id: `pr:${++n}`,
  number: n,
  title: head,
  state: "open",
  base: "main",
  head,
  created: "2026-12-20T10:00:00Z",
  additions: 10,
  deletions: 0,
  files: [],
  mentions: [],
  ...more,
});
const line = (branch: string, more: Partial<TaskLine> = {}): TaskLine => ({
  entry: `branch:${branch}`,
  says: `${branch} does it.`,
  after: [],
  repos: [],
  written: "2026-12-20T10:00:00Z",
  ...more,
});
const said = (
  lines: TaskLine[] = [],
  links: Record<string, string> = {}
): Tasks => ({ lines, links });
const ids = (prs: Pr[], tasks?: Tasks) => worksOf(prs, tasks).map((w) => w.id);

describe("worksOf: the work with a PR open, in the order to merge it", () => {
  test("the PRs of one branch name are one piece, in the order its agent said, the workspace's own last", () => {
    const prs = [
      pr("wt/pour"),
      pr("wt/pour", { repo: "apps/shop" }),
      pr("wt/pour", { repo: "apps/till" }),
    ];
    const order = (tasks?: Tasks) =>
      worksOf(prs, tasks).map((w) => w.prs.map((p) => p.repo ?? ""));
    expect(order()).toEqual([["apps/shop", "apps/till", ""]]);
    expect(order(said([line("wt/pour", { repos: ["till"] })]))).toEqual([
      ["apps/till", "apps/shop", ""],
    ]);
  });

  test("each after what it's stacked on and what its agent said it waits for, then the smallest first, drafts last", () => {
    const prs = [
      pr("wt/big", { additions: 900 }),
      pr("wt/small", { additions: 2 }),
      pr("wt/on-big", { additions: 1, base: "wt/big" }),
      pr("wt/draft", { additions: 1, state: "draft" }),
    ];
    expect(ids(prs)).toEqual(["wt/small", "wt/big", "wt/on-big", "wt/draft"]);
    expect(
      ids(prs, said([line("wt/small", { after: ["wt/on-big"] })]))
    ).toEqual(["wt/big", "wt/on-big", "wt/small", "wt/draft"]);
  });

  test("a base of the same name in another repo stacks nothing; one merged, or never opened, holds nothing", () => {
    const prs = [
      pr("wt/a", { additions: 1, base: "wt/b" }),
      pr("wt/b", { additions: 9, repo: "apps/shop" }),
      pr("wt/done", { state: "merged" }),
      pr("wt/local", { number: undefined, state: "local" }),
    ];
    expect(ids(prs, said([line("wt/a", { after: ["wt/done"] })]))).toEqual([
      "wt/a",
      "wt/b",
    ]);
    expect(worksOf(prs, undefined)[0]!.after).toEqual([]);
  });

  test("branches linked into one task are one piece, a branch stacked on the other after it", () => {
    const [work] = worksOf(
      [pr("wt/pour-docs", { base: "wt/pour" }), pr("wt/pour")],
      said([line("wt/pour")], { "wt/pour-docs": "wt/pour" })
    );
    expect([work!.id, work!.says, work!.prs.map((p) => p.head)]).toEqual([
      "wt/pour",
      "wt/pour does it.",
      ["wt/pour", "wt/pour-docs"],
    ]);
  });

  test("with no line, its PR's title as a sentence", () => {
    const says = (title: string) =>
      worksOf([pr("x", { title })], undefined)[0]!.says;
    expect(says("fix(till): count the change twice")).toBe(
      "Count the change twice"
    );
    expect(says("✨ feat: pour slower")).toBe("Pour slower");
    expect(plain("Pour: slower")).toBe("Pour: slower");
  });
});
