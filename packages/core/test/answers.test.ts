import { describe, expect, test } from "vitest";

import {
  answered,
  answerFlaw,
  answerTo,
  flagIds,
  keptAnswers,
  parts,
  review,
  workOf,
} from "../src";
import type { Flag, Review } from "../src";
import { own } from "../src/body";
import { branch, commit, git, io, repo } from "./fixture";

/** A flag of code no node explains, and of a reference that names nothing, in a repo at a path of its workspace. */
const flags = (at = "", hunks = 1, reason = "no such file"): Flag[] => [
  {
    kind: "unexplained",
    file: `${at}src/log.ts`,
    hunks: [0],
    text: `${at}src/log.ts: ${hunks} hunk${hunks > 1 ? "s" : ""} no node explains`,
  },
  {
    kind: "stale",
    doc: `${at}docs/a.md`,
    node: "0.0",
    ref: "src/gone.ts",
    text: `${at}docs/a.md › send: src/gone.ts: ${reason}`,
  },
];
const of = (list: Flag[], ...repos: string[]) =>
  ({
    repos: ["", ...repos].map((path) => ({ path, base: "a", head: "b" })),
    flags: list,
    docs: [],
  }) as unknown as Review;
const ids = (r: Review, at?: string) => [...flagIds(r, at).values()];

describe("a flag's id", () => {
  test("stays while the flag is about the same place, whatever its counts and reason; two places, two ids", () => {
    const [log, gone] = ids(of(flags()));
    expect(log).not.toBe(gone);
    expect(ids(of(flags("", 3, "2 files match")))).toEqual([log, gone]);
  });

  test("is the same from the workspace's top and in its own repo, and another in another repo", () => {
    const whole = ids(of(flags("lib/"), "lib"));
    expect(ids(of(flags()), "lib")).toEqual(whole);
    expect(ids(of(flags("app/"), "app"))).not.toEqual(whole);
  });

  test("is its own where a folder in the repo has the repo's name: one answer never closes the other's flag", () => {
    const both = [...flags("app/src/app/"), ...flags("app/src/")];
    const whole = of(both, "app");
    expect(new Set(ids(whole)).size).toBe(4);
    const own = of([...flags("src/app/"), ...flags("src/")]);
    expect(ids(own, "app")).toEqual(ids(whole));
    const kept = answerTo(whole, both[0]!, "branch:wt/x", "a debug line");
    expect(keptAnswers(whole, [kept], "branch:wt/x")).toEqual({
      [both[0]!.text]: "a debug line",
    });
    expect(keptAnswers(own, [kept], "branch:wt/x", "app")).toEqual({
      "src/app/src/log.ts: 1 hunk no node explains": "a debug line",
    });
    // Nor does one in the repo's PR body
    const line = "- src/src/log.ts: 1 hunk no node explains → a debug line";
    expect(Object.keys(answered(whole, { app: line }))).toEqual([
      "app/src/src/log.ts: 1 hunk no node explains",
    ]);
  });
});

test("a flag's words in its own repo: its paths from that repo's top, its doc's own words as they are", () => {
  for (const [whole, its] of [
    ["lib/a.ts: 1 hunk no node explains", "a.ts: 1 hunk no node explains"],
    [
      "lib/docs/a.md › Kept in lib/x: [[lib/docs/b]]: no tree doc lib/docs/b",
      "docs/a.md › Kept in lib/x: [[lib/docs/b]]: no tree doc lib/docs/b",
    ],
    [
      "lib/docs/a.md › Send: [[b#No]]: no No in lib/docs/b.md",
      "docs/a.md › Send: [[b#No]]: no No in docs/b.md",
    ],
    [
      "lib/docs/a.md › Send: lib/x.ts:9: lib/lib/x.ts has 3 lines",
      "docs/a.md › Send: lib/x.ts:9: lib/x.ts has 3 lines",
    ],
    [
      "lib/docs/a.md: the root tree, lib/docs/index.md, can't reach it",
      "docs/a.md: the root tree, docs/index.md, can't reach it",
    ],
    [
      "lib/docs/a.md: also changed in the worktree /w/lib/x (wt/x)",
      "docs/a.md: also changed in the worktree /w/lib/x (wt/x)",
    ],
  ]) {
    expect(own(whole!, "lib")).toBe(its);
    expect(own(its!, "")).toBe(its);
  }
});

describe("the answers an agent keeps", () => {
  const r = of(flags("lib/"), "lib");
  const [log] = r.flags;
  const kept = answerTo(r, log!, "branch:wt/x", "a debug line");

  test("answer the flag in its piece of work, while it says the same, wherever the review starts", () => {
    const said = { [log!.text]: "a debug line" };
    expect(keptAnswers(r, [kept], "branch:wt/x")).toEqual(said);
    expect(keptAnswers(of(flags()), [kept], "branch:wt/x", "lib")).toEqual({
      "src/log.ts: 1 hunk no node explains": "a debug line",
    });
    expect(keptAnswers(r, [kept], "branch:wt/y")).toEqual({});
    expect(
      keptAnswers(of(flags("lib/", 2), "lib"), [kept], "branch:wt/x")
    ).toEqual({});
    const later = { ...kept, why: "a later word" };
    expect(Object.values(keptAnswers(r, [kept, later], kept.of))).toEqual([
      "a later word",
    ]);
  });

  test("come out in the PR body, each after its flag", () => {
    const { body } = parts(r, [], {}, { [log!.text]: "for @you" });
    expect(body).toContain(
      "<summary>1 answered</summary>\n\n- lib/src/log.ts: 1 hunk no node explains → for @<!-- -->you\n"
    );
  });

  test("an answer that says only what the flag does, none, or one beside must-read code, is refused with what to do", () => {
    expect(answerFlaw(log!, "only a debug line")).toBeUndefined();
    expect(answerFlaw(log!, "No tree doc covers it yet")).toContain(
      "say why the code needs no node"
    );
    expect(answerFlaw(log!, "")).toContain("a sentence");
    expect(
      answerFlaw({ ...log!, must: true } as Flag, "only a debug line")
    ).toContain("name the code in its node");
  });
});

test("a piece of work goes by its branch, from its first uncommitted line to its PR; on main, by the commit it's on top of", async () => {
  const dir = repo({ "a.ts": "a\n" });
  const head = git(dir, "rev-parse", "HEAD").trim();
  const here = { kind: "worktree", path: dir } as const;
  expect(await workOf(io, dir, here)).toBe(`commit:${head}..`);
  git(dir, "checkout", "-qb", "wt/x");
  expect(await workOf(io, dir, here)).toBe("branch:wt/x");
  commit(dir, { "a.ts": "b\n" });
  const range = (rev: string) =>
    workOf(io, dir, { kind: "commit", from: "main", rev });
  expect(await range("HEAD")).toBe("branch:wt/x");
  expect(await range("wt/x")).toBe("branch:wt/x");
  const tip = git(dir, "rev-parse", "HEAD").trim();
  expect(await range(tip)).toBe("branch:wt/x");
  expect(await range(head)).toBe(`commit:main..${head}`);
  expect(await workOf(io, dir, { kind: "commit", rev: tip })).toBe(
    `commit:${tip}`
  );
  // HEAD is another commit after the next one
  expect(await workOf(io, dir, { kind: "commit", rev: "HEAD" })).toBe(
    `commit:${tip}`
  );
  expect(await workOf(io, dir, { kind: "branch", name: "wt/y" })).toBe(
    "branch:wt/y"
  );
});

test("the ids of a real review's flags hold after another commit of the same kind", async () => {
  const dir = repo({ "a.ts": "a\n" });
  branch(dir, "wt/x", { "src/b.ts": "one()\n" });
  const read = () => review(io, dir, { kind: "branch", name: "wt/x" });
  const before = ids(await read());
  git(dir, "checkout", "-q", "wt/x");
  commit(dir, { "src/b.ts": "one()\ntwo()\n" });
  expect(before).toHaveLength(1);
  expect(ids(await read())).toEqual(before);
});
