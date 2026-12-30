import { chipsIn, docDiff, heldAt, review, treeDoc } from "@treefy/core";
import type { Reviewed, ReviewFile } from "@treefy/core";
import { git, io, repo, write } from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import { applied } from "../app/types";
import { changedAt, reviewAt } from "./joined";

const E = "branch:wt/send";
const T = (h: number) => `2026-12-24T${String(h).padStart(2, "0")}:00:00.000Z`;
const none: Reviewed = { marks: [], marked: {}, answers: {} };
/** A review file from each repo's review of the one branch. */
const file = (by: Record<string, Partial<Reviewed>>): ReviewFile => ({
  version: 1,
  projects: Object.fromEntries(
    Object.entries(by).map(([repo, r]) => [
      repo,
      { entries: { [E]: { ...none, ...r } } },
    ])
  ),
});
const at = (f: ReviewFile, repo: string) => reviewAt(f, repo)[E] ?? none;
const marks = (f: ReviewFile, repo: string) => [...at(f, repo).marks].sort();
/** What each repo's own part of the file holds of the branch. */
const kept = (f: ReviewFile) =>
  Object.fromEntries(
    Object.entries(f.projects).map(([repo, p]) => [repo, p.entries[E]?.marks])
  );

describe("reviewAt: a workspace and its inner repos read one review", () => {
  test("a mark made in an inner repo shows in the workspace under its path, and one made there shows inside without it", () => {
    const f = file({
      "": { marks: ["c:README.md:1", "c:shop/src/pay.ts:2", "c:mail/a.ts:3"] },
      shop: { marks: ["c:src/cart.ts:4", "n:docs/pay.md#send it:5"] },
    });
    expect(marks(f, "")).toEqual([
      "c:README.md:1",
      "c:mail/a.ts:3",
      "c:shop/src/cart.ts:4",
      "c:shop/src/pay.ts:2",
      "n:shop/docs/pay.md#send it:5",
    ]);
    expect(marks(f, "shop")).toEqual([
      "c:src/cart.ts:4",
      "c:src/pay.ts:2",
      "n:docs/pay.md#send it:5",
    ]);
    // One with no mark of its own yet
    expect(marks(f, "mail")).toEqual(["c:a.ts:3"]);
  });

  test("repos inside a repo inside: each reads its own part, by whole folder names", () => {
    const f = file({
      "": { marks: ["c:shop/ui/a.ts:1", "c:shop:9"] },
      shop: { marks: ["c:ui/b.ts:2", "c:ui-kit/c.ts:3"] },
      "shop/ui": { marks: ["c:d.ts:4"] },
      shopping: { marks: ["c:e.ts:5"] },
    });
    expect(marks(f, "shop/ui")).toEqual(["c:a.ts:1", "c:b.ts:2", "c:d.ts:4"]);
    expect(marks(f, "shop")).toEqual([
      "c:ui-kit/c.ts:3",
      "c:ui/a.ts:1",
      "c:ui/b.ts:2",
      "c:ui/d.ts:4",
    ]);
    expect(marks(f, "shopping")).toEqual(["c:e.ts:5"]);
    expect(marks(f, "")).toContain("c:shopping/e.ts:5");
  });

  test("the nodes whose chips alone changed, checked in either, are checked in both, while they're the same ones", () => {
    const doc = (line: string) =>
      treeDoc(`# Orders\n\n\`\`\`tree\nOrders\n└── ${line}\n\`\`\`\n`)!;
    const change = (path: string, was: string, now: string) => ({
      path,
      title: "Orders",
      status: "modified" as const,
      attach: [],
      ...docDiff(doc(was), doc(now)),
    });
    const markOf = (...docs: ReturnType<typeof change>[]) =>
      chipsIn({ docs })!.mark;
    const inner = markOf(change("docs/a.md", "PAID", "state#PAID"));
    const outer = markOf(change("shop/docs/a.md", "PAID", "state#PAID"));
    for (const [at, from, mark] of [
      ["", "shop", inner],
      ["shop", "", outer],
    ] as const) {
      const f = file({ [from]: { marks: [mark] } });
      expect(marks(f, at)).toContain(at ? inner : outer);
      expect(
        kept(changedAt(f, at, { entry: E, unmark: [at ? inner : outer] }))[from]
      ).toEqual([]);
    }
    // Another repo's beside them, or another word there, is more to check
    const more = change("mail/docs/a.md", "LATE", "state#LATE");
    expect(
      markOf(change("shop/docs/a.md", "PAID", "state#PAID"), more)
    ).not.toBe(outer);
    expect(markOf(more)).not.toBe(outer);
  });

  test("a mark in both is one, remembering the newer, its file as the reader names it", () => {
    const f = file({
      "": {
        marks: ["c:shop/a.ts:1"],
        marked: {
          "c:shop/a.ts:1": {
            rev: "r,s1",
            at: T(9),
            file: "shop/a.ts",
            lines: ["+a"],
          },
        },
      },
      shop: {
        marks: ["c:a.ts:1"],
        marked: {
          "c:a.ts:1": { rev: "s1", at: T(8), file: "a.ts", lines: ["+a"] },
        },
      },
    });
    expect(at(f, "shop")).toEqual({
      ...none,
      marks: ["c:a.ts:1"],
      marked: {
        "c:a.ts:1": { rev: "r,s1", at: T(9), file: "a.ts", lines: ["+a"] },
      },
    });
    expect(at(f, "").marked).toEqual({
      "c:shop/a.ts:1": {
        rev: "r,s1",
        at: T(9),
        file: "shop/a.ts",
        lines: ["+a"],
      },
    });
  });

  test("a mark made inside remembers no revision in the workspace, whose repo has no such commit to diff from", () => {
    const own = { rev: "s1", at: T(8), file: "a.ts", lines: ["+a"] };
    const f = file({
      shop: { marks: ["c:a.ts:1"], marked: { "c:a.ts:1": own } },
    });
    expect(at(f, "").marked["c:shop/a.ts:1"]).toEqual({
      ...own,
      rev: "",
      file: "shop/a.ts",
    });
    expect(at(f, "shop").marked["c:a.ts:1"]).toEqual(own);
  });

  test("one you know is gone stays known, whichever repo of the two says it of the same check", () => {
    const m = { rev: "s1", at: T(8), file: "a.ts", lines: ["+a"] };
    const f = file({
      "": {
        marks: ["c:shop/a.ts:1"],
        marked: { "c:shop/a.ts:1": { ...m, file: "shop/a.ts", gone: true } },
      },
      shop: { marks: ["c:a.ts:1"], marked: { "c:a.ts:1": m } },
    });
    expect(at(f, "").marked["c:shop/a.ts:1"]!.gone).toBe(true);
    expect(at(f, "shop").marked["c:a.ts:1"]!.gone).toBe(true);
  });

  test("each mark's sum goes with it, by the names the repo open has", () => {
    const sum = "a".repeat(64);
    const f = file({
      shop: { marks: ["c:a.ts:1"], sums: { "c:a.ts:1": sum } },
    });
    expect(at(f, "").sums).toEqual({ "c:shop/a.ts:1": sum });
    expect(at(f, "shop").sums).toEqual({ "c:a.ts:1": sum });
  });

  test("the newest 400 a review remembers, as the page keeps them, its own marks last", () => {
    const many = (repo: string, from: number) =>
      Object.fromEntries(
        Array.from({ length: 300 }, (_, i) => [
          `c:${repo}${i}.ts:1`,
          { rev: "r", at: new Date((from + i) * 1000).toISOString() },
        ])
      );
    const [ws, shop] = [many("w", 1000), many("s", 0)];
    const f = file({
      "": { marks: Object.keys(ws), marked: ws },
      shop: { marks: Object.keys(shop), marked: shop },
    });
    const r = at(f, "");
    expect([r.marks.length, Object.keys(r.marked).length]).toEqual([600, 400]);
    expect(r.marks.at(-1)).toBe("c:w299.ts:1");
    expect(Object.keys(r.marked)).toContain("c:w0.ts:1");
    expect(Object.keys(r.marked)).not.toContain("c:shop/s0.ts:1");
  });

  test("a flag answered in either repo is answered in both: each flag of a real review, whatever files its words name", async () => {
    const doc = (title: string, ...kids: string[]) =>
      [`# ${title}`, "", "```text", title, ...kids, "```", ""].join("\n");
    const lib = repo({
      "docs/index.md": doc("Shop", "└── Pay → [[docs/pay]]"),
      "docs/pay.md": doc(
        "Pay",
        "├── take it → src/pay.ts#take",
        "└── the last line → src/pay.ts:3"
      ),
      "src/pay.ts":
        "export const take = () => 1;\nconst b = 2;\nconst c = 3;\n",
    });
    const top = repo({ "README.md": "workspace\n" });
    git(top, "submodule", "add", "-q", lib, "shop");
    git(top, "commit", "-qm", "add shop");
    write(`${top}/shop`, {
      "docs/index.md": doc("Shop", "└── Pay"),
      "docs/pay.md": doc(
        "Pay",
        "├── take it, once → src/pay.ts#take",
        "├── a rule of its own",
        "└── the last line → src/pay.ts:3"
      ),
      "src/pay.ts": "export const took = () => 1;\n",
      "src/more.ts": "export const more = 1;\n",
    });
    const flags = async (dir: string) =>
      (
        await review(io, dir, { kind: "worktree", path: `${top}/shop` })
      ).flags.map((x) => x.text);
    const [whole, own] = [await flags(top), await flags(`${top}/shop`)];
    expect(own.join("\n")).toMatch(/no take in src\/pay\.ts/);
    expect(own.join("\n")).toMatch(/src\/pay\.ts has 1 line/);
    expect(own.join("\n")).toMatch(/the root tree, docs\/index\.md, can't/);
    const said = (all: string[]) =>
      Object.fromEntries(all.map((x) => [x, "as meant"]));
    const inShop = file({ shop: { answers: said(own) } });
    expect(at(inShop, "").answers).toEqual(said(whole));
    const inTop = file({ "": { answers: said(whole) } });
    expect(at(inTop, "shop").answers).toEqual(said(own));
    // And taken back from both
    const none = Object.fromEntries(own.map((x) => [x, ""]));
    const gone = changedAt(inTop, "shop", { entry: E, answers: none });
    expect(at(gone, "").answers).toEqual({});
  });

  test("a look at the workspace is one at each repo in it; one at a repo since counts there, and in the workspace", () => {
    const f = file({
      "": { seen: { rev: "r1,s1,m1", at: T(9) } },
      shop: { seen: { rev: "s2", at: T(11) } },
      mail: { seen: { rev: "m0", at: T(7) } },
    });
    // The shop moved to s2 and was looked at there: nothing in the workspace is new
    expect(at(f, "").seen).toEqual({ rev: "s2,r1,s1,m1", at: T(9) });
    expect(heldAt(at(f, "").seen!.rev, "r1,s2,m1")).toBe(true);
    expect(heldAt(at(f, "").seen!.rev, "r1,s2,m2")).toBe(false);
    expect(at(f, "shop").seen).toEqual({ rev: "s2", at: T(11) });
    // The mail repo's own look is older than the workspace's, which holds it at m1
    expect(at(f, "mail").seen).toEqual({ rev: "r1,s1,m1", at: T(9) });
    expect(heldAt(at(f, "mail").seen!.rev, "m1")).toBe(true);
  });

  test("the workspace never looked at whole: the looks in it count for their repos alone, as of the oldest", () => {
    const f = file({
      shop: { seen: { rev: "s1", at: T(11) } },
      mail: { seen: { rev: "m1", at: T(10) } },
    });
    expect(at(f, "").seen).toEqual({ rev: "s1,m1", at: T(10) });
    expect(heldAt(at(f, "").seen!.rev, "s1,m1")).toBe(true);
    expect(heldAt(at(f, "").seen!.rev, "r1,s1,m1")).toBe(false);
  });

  test("an approval of the workspace approves each repo in it; one of a repo alone never the workspace", () => {
    const whole = file({
      "": { verdict: { kind: "approved", rev: "r1,s1", at: T(9) } },
    });
    expect(at(whole, "shop").verdict?.kind).toBe("approved");
    expect(heldAt(at(whole, "shop").verdict!.rev, "s1")).toBe(true);
    const part = file({
      shop: { verdict: { kind: "approved", rev: "s1", at: T(9) } },
    });
    expect(heldAt(at(part, "").verdict!.rev, "r1,s1")).toBe(false);
    // Each part approved is the whole approved
    const both = file({
      "": { verdict: { kind: "approved", rev: "r1,s1", at: T(9) } },
      shop: { verdict: { kind: "approved", rev: "s2", at: T(11) } },
    });
    expect(at(both, "").verdict).toEqual({
      kind: "approved",
      rev: "s2,r1,s1",
      at: T(11),
    });
  });

  test("changes asked for in a repo since are asked of the workspace, until it's judged again; the newest word of a repo is its own", () => {
    const asked = file({
      "": { verdict: { kind: "approved", rev: "r1,s1", at: T(9) } },
      shop: { verdict: { kind: "changes", rev: "s1", at: T(10) } },
    });
    const changes = { kind: "changes", rev: "s1", at: T(10) };
    expect(at(asked, "").verdict).toEqual(changes);
    expect(at(asked, "shop").verdict).toEqual(changes);
    expect(at(asked, "mail").verdict?.kind).toBe("approved");
    const again = changedAt(asked, "", {
      entry: E,
      verdict: { kind: "approved", rev: "r1,s2", at: T(12) },
    });
    expect(at(again, "").verdict).toEqual({
      kind: "approved",
      rev: "r1,s2",
      at: T(12),
    });
    expect(at(again, "shop").verdict?.kind).toBe("approved");
    // The other way: a repo approved leaves what was asked of the rest
    const rest = file({
      "": { verdict: { kind: "changes", rev: "r1,s1", at: T(9) } },
      shop: { verdict: { kind: "approved", rev: "s1", at: T(10) } },
    });
    expect(at(rest, "").verdict?.kind).toBe("changes");
    expect(at(rest, "shop").verdict?.kind).toBe("approved");
  });
});

describe("changedAt: a change is kept where it was made, and what it takes back goes everywhere", () => {
  const two = file({
    "": { marks: ["c:README.md:1", "c:shop/a.ts:2"] },
    shop: { marks: ["c:b.ts:3"] },
    mail: { marks: ["c:c.ts:4"] },
  });

  test("a mark goes in the repo it was made in alone, in the file every older treefy reads", () => {
    const f = changedAt(two, "shop", {
      entry: E,
      mark: { "c:d.ts:5": { rev: "s1", at: T(9) } },
    });
    expect(kept(f)).toEqual({
      "": ["c:README.md:1", "c:shop/a.ts:2"],
      shop: ["c:b.ts:3", "c:d.ts:5"],
      mail: ["c:c.ts:4"],
    });
    expect(f.version).toBe(1);
  });

  test("unmarked in an inner repo, a mark made in the workspace is gone from both; and the other way round", () => {
    const inner = changedAt(two, "shop", { entry: E, unmark: ["c:a.ts:2"] });
    expect(marks(inner, "shop")).toEqual(["c:b.ts:3"]);
    expect(marks(inner, "")).toEqual([
      "c:README.md:1",
      "c:mail/c.ts:4",
      "c:shop/b.ts:3",
    ]);
    const outer = changedAt(two, "", {
      entry: E,
      unmark: ["c:shop/b.ts:3", "c:mail/c.ts:4"],
    });
    expect(marks(outer, "shop")).toEqual(["c:a.ts:2"]);
    expect(marks(outer, "mail")).toEqual([]);
    expect(marks(outer, "")).toEqual(["c:README.md:1", "c:shop/a.ts:2"]);
  });

  test("an answer written again replaces the one in the other repo, and an empty one removes both", () => {
    const f = file({
      shop: { answers: { "a.ts: no node": "old" } },
    });
    const flag = "shop/a.ts: no node";
    const next = changedAt(f, "", { entry: E, answers: { [flag]: "new" } });
    expect(at(next, "shop").answers).toEqual({ "a.ts: no node": "new" });
    expect(at(next, "").answers).toEqual({ [flag]: "new" });
    const gone = changedAt(next, "shop", {
      entry: E,
      answers: { "a.ts: no node": "" },
    });
    expect([at(gone, "").answers, at(gone, "shop").answers]).toEqual([{}, {}]);
  });

  test("a verdict taken back is taken back whole: from the workspace and the repo; a repo beside keeps its own", () => {
    const v = (rev: string, h: number) => ({
      verdict: { kind: "approved" as const, rev, at: T(h) },
    });
    const f = file({
      "": v("r1,s1,m1", 9),
      shop: v("s2", 10),
      mail: v("m2", 10),
    });
    const back = changedAt(f, "shop", { entry: E, verdict: null });
    expect(at(back, "shop").verdict).toBeUndefined();
    expect(at(back, "").verdict).toEqual({
      kind: "approved",
      rev: "m2",
      at: T(10),
    });
    expect(at(back, "mail").verdict?.rev).toBe("m2");
    const all = changedAt(f, "", { entry: E, verdict: null });
    expect(["", "shop", "mail"].map((r) => at(all, r).verdict)).toEqual([
      undefined,
      undefined,
      undefined,
    ]);
  });

  test("a verdict the workspace's stood over doesn't come back once that one is taken back", () => {
    for (const [first, then] of [
      ["changes", "approved"],
      ["approved", "changes"],
    ] as const) {
      const f = file({
        shop: { verdict: { kind: first, rev: "s1", at: T(10) } },
      });
      const whole = changedAt(f, "", {
        entry: E,
        verdict: { kind: then, rev: "r1,s1,m1", at: T(12) },
      });
      expect(at(whole, "shop").verdict?.kind).toBe(then);
      const back = changedAt(whole, "mail", { entry: E, verdict: null });
      expect(["", "shop", "mail"].map((r) => at(back, r).verdict)).toEqual([
        undefined,
        undefined,
        undefined,
      ]);
    }
  });

  test("the page's own state after a change reads as the file does", () => {
    const at9 = { rev: "s1", at: T(9) };
    const f = file({
      "": { marks: ["c:shop/a.ts:2"], seen: { rev: "r1,s1", at: T(8) } },
      shop: { marks: ["c:b.ts:3"], marked: { "c:b.ts:3": at9 } },
    });
    for (const repo of ["", "shop"]) {
      const key = repo ? "c:n.ts:7" : "c:shop/n.ts:7";
      const c = { entry: E, mark: { [key]: { rev: "x", at: T(10) } } };
      expect(JSON.stringify(applied(at(f, repo), c))).toBe(
        JSON.stringify(at(changedAt(f, repo, c), repo))
      );
    }
  });

  test("another entry, and a repo that holds none of this one, stay as they were", () => {
    const f: ReviewFile = {
      version: 1,
      projects: {
        "": { entries: { "branch:other": { ...none, marks: ["c:x.ts:1"] } } },
      },
    };
    const next = changedAt(f, "shop", { entry: E, unmark: ["c:a.ts:1"] });
    expect(next.projects[""]).toEqual(f.projects[""]);
  });
});
