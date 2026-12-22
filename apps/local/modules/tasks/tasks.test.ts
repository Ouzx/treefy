import { describe, expect, test } from "vitest";

import { numbered, ordered } from "./order";
import { plain } from "./tasks";

describe("the order tasks are best merged in", () => {
  const task = (id: string, code: number, more: object = {}) => ({
    id,
    lane: "look" as const,
    size: { code, files: 1, lines: code, median: code },
    after: [] as string[],
    ...more,
  });

  test("from the simplest to the biggest: by lane, then by the code to read", () => {
    expect(
      ordered([
        task("deep", 900, { lane: "deep" }),
        task("mid", 80),
        task("small", 70),
        task("quick", 9, { lane: "quick" }),
        task("rule", 10, { lane: "sample" }),
      ]).map((t) => t.id)
    ).toEqual(["quick", "small", "mid", "rule", "deep"]);
  });

  test("what others wait on goes before them, whatever it costs; a task none here waits on any more doesn't hold one back", () => {
    expect(
      ordered([
        task("a", 1, { lane: "quick", after: ["base"] }),
        task("b", 5, { after: ["merged already"] }),
        task("base", 900, { lane: "deep" }),
      ]).map((t) => t.id)
    ).toEqual(["b", "base", "a"]);
  });

  test("one with no PR yet comes last", () => {
    expect(
      ordered([task("early", 1, { early: true }), task("b", 900)]).map(
        (t) => t.id
      )
    ).toEqual(["b", "early"]);
  });

  test("two that wait on each other still come, the simpler first", () => {
    expect(
      ordered([
        task("a", 9, { after: ["b"] }),
        task("b", 5, { after: ["a"] }),
      ]).map((t) => t.id)
    ).toEqual(["b", "a"]);
  });
});

test("a PR's title read as a sentence: no type or scope, no emoji before it, its first letter up", () => {
  for (const [title, words] of [
    ["feat(web): the menu slides", "The menu slides"],
    ["fix!: a crash", "A crash"],
    ["✨ feat(web,api)!: new menu", "New menu"],
    ["feat: 🎉 new menu", "New menu"],
    ["🧑‍💻 ⚡️ faster", "Faster"],
    ["harbor-api(db): a table", "A table"],
    ["(orders) a contract", "A contract"],
    ["✨ (orders, web): a contract", "A contract"],
    ["(2) menus", "(2) menus"],
    ["(orders)", "(orders)"],
    ["`send` skips an empty batch", "`send` skips an empty batch"],
    ["Note: 3 files moved", "Note: 3 files moved"],
    ["2 menus: one is new", "2 menus: one is new"],
    ["feat:", "Feat:"],
  ] as const) {
    expect(plain(title)).toBe(words);
  }
});

describe("migrations two tasks give one number", () => {
  const added = (...paths: string[]) =>
    paths.map((path) => ({ path, status: "added" as const, hunks: [] }));

  test("in the same folder, a different file of the same number; not the same file, another folder's, a file that was there, nor one outside migrations", () => {
    expect(
      numbered(
        added(
          "db/migrations/0007_send.sql",
          "db/migrations/0008_same.sql",
          "src/01_intro.ts",
          "api/migrations/0009_a.sql"
        ),
        added(
          "db/migrations/0007_form.sql",
          "db/migrations/0008_same.sql",
          "src/01_other.ts",
          "web/migrations/0009_b.sql"
        )
      )
    ).toEqual(["db/migrations/0007_send.sql"]);
    expect(
      numbered(
        [{ path: "db/migrations/0007_a.sql", status: "modified", hunks: [] }],
        added("db/migrations/0007_b.sql")
      )
    ).toEqual([]);
  });
});
