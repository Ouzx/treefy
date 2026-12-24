import { describe, expect, test } from "vitest";

import { plain, worksOf } from "../src/index";
import type { MergePr, TaskLine, TasksSaid } from "../src/index";

let n = 0;
const pr = (head: string, more: Partial<MergePr> = {}): MergePr => ({
  id: `pr:${++n}`,
  number: n,
  title: head,
  state: "open",
  base: "main",
  head,
  additions: 10,
  deletions: 0,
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
  links: Record<string, string> = {},
  order?: string[]
): TasksSaid => ({ lines, links, ...(order && { order }) });
const ids = (prs: MergePr[], tasks = said()) =>
  worksOf(prs, tasks).map((w) => w.id);

describe("worksOf: the work with a PR open, in the order to merge it", () => {
  test("the PRs of one branch name are one piece, in the order its agent said, the workspace's own last", () => {
    const prs = [
      pr("wt/pour"),
      pr("wt/pour", { repo: "apps/shop" }),
      pr("wt/pour", { repo: "apps/till" }),
    ];
    const order = (tasks = said()) =>
      worksOf(prs, tasks).map((w) => w.prs.map((p) => p.repo ?? ""));
    expect(order()).toEqual([["apps/shop", "apps/till", ""]]);
    expect(order(said([line("wt/pour", { repos: ["till"] })]))).toEqual([
      ["apps/till", "apps/shop", ""],
    ]);
  });

  test("each after what it's stacked on and what its agent said it waits for, then the smallest first, drafts last", () => {
    const prs = [
      pr("wt/big", { additions: 900, id: "pr:big" }),
      pr("wt/small", { additions: 2 }),
      pr("wt/on-big", { additions: 1, base: "wt/big", parent: "pr:big" }),
      pr("wt/draft", { additions: 1, state: "draft" }),
    ];
    expect(ids(prs)).toEqual(["wt/small", "wt/big", "wt/on-big", "wt/draft"]);
    expect(
      ids(prs, said([line("wt/small", { after: ["wt/on-big"] })]))
    ).toEqual(["wt/big", "wt/on-big", "wt/small", "wt/draft"]);
  });

  test("as the agents arranged them, whatever their size; the ones not placed yet last, a merged one's place gone", () => {
    const prs = [
      pr("wt/big", { additions: 900 }),
      pr("wt/small", { additions: 2 }),
      pr("wt/new", { additions: 1 }),
      pr("wt/draft", { state: "draft" }),
      pr("wt/done", { state: "merged" }),
    ];
    const order = ["wt/done", "wt/draft", "wt/big", "wt/small"];
    expect(
      worksOf(prs, said([], {}, order)).map((w) => [w.id, w.placed])
    ).toEqual([
      ["wt/draft", true],
      ["wt/big", true],
      ["wt/small", true],
      ["wt/new", false],
    ]);
  });

  test("an arranged order never puts one before what it's stacked on, nor before what it was said to wait for since", () => {
    const prs = [
      pr("wt/a", { id: "pr:a" }),
      pr("wt/on-a", { base: "wt/a", parent: "pr:a" }),
      pr("wt/b"),
    ];
    expect(ids(prs, said([], {}, ["wt/on-a", "wt/b", "wt/a"]))).toEqual([
      "wt/b",
      "wt/a",
      "wt/on-a",
    ]);
    expect(
      ids(
        prs,
        said([line("wt/b", { after: ["wt/on-a"] })], {}, [
          "wt/b",
          "wt/a",
          "wt/on-a",
        ])
      )
    ).toEqual(["wt/a", "wt/on-a", "wt/b"]);
  });

  test("a branch that joined another's task has that one's place; its lines and commits are its PRs' together, none where one can't be counted", () => {
    const prs = [
      pr("wt/pour", { additions: 5, deletions: 2, commits: 3 }),
      pr("wt/pour-docs", { additions: 1, commits: 1 }),
      pr("wt/kettle", { commits: undefined }),
    ];
    const [first, second] = worksOf(
      prs,
      said([], { "wt/pour-docs": "wt/pour" }, ["wt/kettle", "wt/pour-docs"])
    );
    expect(first).toMatchObject({ id: "wt/kettle", placed: true });
    expect(first).not.toHaveProperty("commits");
    expect(second).toMatchObject({
      id: "wt/pour",
      placed: true,
      added: 6,
      removed: 2,
      commits: 4,
    });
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
    expect(worksOf(prs, said())[0]!.after).toEqual([]);
  });

  test("branches linked into one task are one piece, a branch stacked on the other after it", () => {
    const [work] = worksOf(
      [
        pr("wt/pour-docs", { base: "wt/pour", parent: "pr:pour" }),
        pr("wt/pour", { id: "pr:pour" }),
      ],
      said([line("wt/pour")], { "wt/pour-docs": "wt/pour" })
    );
    expect([work!.id, work!.says, work!.prs.map((p) => p.head)]).toEqual([
      "wt/pour",
      "wt/pour does it.",
      ["wt/pour", "wt/pour-docs"],
    ]);
  });

  test("a release from the branch the work lands on holds none of it, nor does a fork's PR of that name", () => {
    const into = { base: "dev", parent: "pr:release" };
    const prs = [
      pr("dev", { additions: 5000, id: "pr:release" }),
      pr("dev", { additions: 1, fork: true, id: "pr:fork" }),
      pr("wt/a", { additions: 20, ...into }),
      pr("wt/b", { additions: 30, ...into }),
      pr("wt/old", { state: "merged", ...into }),
      pr("wt/older", { state: "merged", ...into }),
    ];
    const works = worksOf(prs, said());
    expect(works.map((w) => [w.id, w.after])).toEqual([
      ["pr:fork", []],
      ["wt/a", []],
      ["wt/b", []],
      ["dev", []],
    ]);
  });

  test("a piece waits for what any of its branches' agents said, though another's sentence speaks for it", () => {
    const prs = [
      pr("wt/pour", { additions: 1 }),
      pr("wt/kettle", { additions: 9 }),
    ];
    const tasks = said(
      [line("wt/pour"), line("wt/pour-docs", { after: ["wt/kettle"] })],
      { "wt/pour-docs": "wt/pour" }
    );
    expect(worksOf(prs, tasks).map((w) => [w.id, w.after, w.says])).toEqual([
      ["wt/kettle", [], "Wt/kettle"],
      ["wt/pour", ["wt/kettle"], "wt/pour does it."],
    ]);
  });

  test("with no line, its PR's title as a sentence", () => {
    const says = (title: string) =>
      worksOf([pr("x", { title })], said())[0]!.says;
    expect(says("fix(till): count the change twice")).toBe(
      "Count the change twice"
    );
    expect(says("✨ feat: pour slower")).toBe("Pour slower");
    expect(plain("Pour: slower")).toBe("Pour: slower");
  });
});
