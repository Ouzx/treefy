import { describe, expect, test } from "vitest";

import {
  cycle,
  finder,
  historyOf,
  kindIn,
  outlineOf,
  read,
  remember,
  search,
  placesOf,
  wordsIn,
} from "./box";
import type { Recent } from "./box";

describe("the box reads a query by its prefix", () => {
  test("> commands, @ symbols in the open file, # symbols anywhere, : a line, ? the prefixes, a number a PR, else everything", () => {
    expect(read("")).toEqual({ scope: "all", text: "" });
    expect(read("review")).toEqual({ scope: "all", text: "review" });
    expect(read(">theme")).toEqual({ scope: "commands", text: "theme" });
    expect(read(" > theme ")).toEqual({ scope: "commands", text: "theme" });
    expect(read("@run")).toEqual({ scope: "file", text: "run" });
    expect(read("#symbolLines")).toEqual({
      scope: "symbols",
      text: "symbolLines",
    });
    expect(read(":42")).toEqual({ scope: "line", text: "42" });
    expect(read("?")).toEqual({ scope: "help", text: "" });
    expect(read("128")).toEqual({ scope: "pr", text: "128" });
    expect(read(" 7 ")).toEqual({ scope: "pr", text: "7" });
    expect(read("12a")).toEqual({ scope: "all", text: "12a" });
  });

  test("prs:, branches: and commits: search the changes of that kind by name, as do pr:, pr and a space, branch: and commit:", () => {
    expect(read("prs:kettle")).toEqual({ scope: "prs", text: "kettle" });
    expect(read("pr: kettle")).toEqual({ scope: "prs", text: "kettle" });
    expect(read("pr kettle hold")).toEqual({
      scope: "prs",
      text: "kettle hold",
    });
    expect(read("prs: ")).toEqual({ scope: "prs", text: "" });
    expect(read("branches:wt/")).toEqual({ scope: "branches", text: "wt/" });
    expect(read("branch: wt/")).toEqual({ scope: "branches", text: "wt/" });
    expect(read("commits:fix")).toEqual({ scope: "commits", text: "fix" });
    expect(read("commit: fix")).toEqual({ scope: "commits", text: "fix" });
    expect(read("projects:shop")).toEqual({ scope: "projects", text: "shop" });
    expect(read("repos: shop")).toEqual({ scope: "projects", text: "shop" });
    expect(read("repo shop")).toEqual({ scope: "projects", text: "shop" });
    expect(read("project:")).toEqual({ scope: "projects", text: "" });
    // A word alone stays everything's, which lists that kind first; a word that only starts so is a word
    expect(read("prs")).toEqual({ scope: "all", text: "prs" });
    expect(read("pr")).toEqual({ scope: "all", text: "pr" });
    expect(read("prune")).toEqual({ scope: "all", text: "prune" });
    expect(read("commitlint")).toEqual({ scope: "all", text: "commitlint" });
    expect(read("repository")).toEqual({ scope: "all", text: "repository" });
    expect(
      ["pr", "prs", "Branches", "commit", "repos", "project", "prune"].map(
        kindIn
      )
    ).toEqual([
      "pr",
      "pr",
      "branch",
      "commit",
      "project",
      "project",
      undefined,
    ]);
  });

  test("history search: contents:, message: and path:, as Sublime Merge writes them, each running to the next", () => {
    expect(read("contents:retryOnce path:src/")).toEqual({
      scope: "history",
      text: "retryOnce path:src/",
    });
    expect(read("path:src/ message:fix")).toEqual({
      scope: "history",
      text: "path:src/ message:fix",
    });
    expect(
      historyOf("contents:retry once path:src/ web/ message:Fix the send")
    ).toEqual({
      contents: "retry once",
      message: "Fix the send",
      paths: ["src/", "web/"],
    });
    expect(historyOf("path:src/")).toEqual({ paths: ["src/"] });
  });

  test("Tab cycles the scope and Shift+Tab goes back, keeping what was typed", () => {
    expect(
      [
        "run",
        ">run",
        "@run",
        "#run",
        ":run",
        "contents:run",
        "prs:run",
        "branches:run",
        "commits:run",
        "projects:run",
      ].map((q) => cycle(q))
    ).toEqual([
      ">run",
      "@run",
      "#run",
      ":run",
      "contents:run",
      "prs:run",
      "branches:run",
      "commits:run",
      "projects:run",
      "run",
    ]);
    expect(cycle("run", true)).toBe("projects:run");
    expect(cycle(">", true)).toBe("");
    expect(cycle("42")).toBe(">42");
    expect(cycle("?")).toBe(">");
  });

  test("recents: the newest first, each once, at most eight", () => {
    const at = (label: string): Recent => ({ group: "Files", label });
    let list: Recent[] = [];
    for (const l of ["a", "b", "c", "a"]) {
      list = remember(list, at(l));
    }
    expect(list.map((r) => r.label)).toEqual(["a", "c", "b"]);
    for (let i = 0; i < 10; i++) {
      list = remember(list, at(`f${i}`));
    }
    expect(list.map((r) => r.label)).toEqual([
      "f9",
      "f8",
      "f7",
      "f6",
      "f5",
      "f4",
      "f3",
      "f2",
    ]);
    expect(remember([{ group: "Commands", label: "a" }], at("a"))).toHaveLength(
      2
    );
  });
});

describe("code search reads a query as GitHub does", () => {
  test("words as written, /a regex/, path: and symbol:, in any case unless it holds a capital", () => {
    expect(search("retry once")).toEqual({
      pattern: "retry once",
      regex: false,
      case: false,
      paths: [],
    });
    expect(search("path:src/ path:*.ts  Retry")).toEqual({
      pattern: "Retry",
      regex: false,
      case: true,
      paths: ["src/", "*.ts"],
    });
    expect(search("/re(try|do)+/ path:web/")).toEqual({
      pattern: "re(try|do)+",
      regex: true,
      case: false,
      paths: ["web/"],
    });
    expect(search("symbol:sendBatch")).toEqual({
      symbol: "sendBatch",
      regex: false,
      case: false,
      paths: [],
    });
    expect(search("path:src/")).toEqual({
      regex: false,
      case: false,
      paths: ["src/"],
    });
    expect(search("  ")).toEqual({ regex: false, case: false, paths: [] });
  });

  test("what it finds, to mark in a line: the words or the regex, as JavaScript reads them; nothing for a regex it cannot read", () => {
    expect(
      "a Retry or retry".replace(
        finder({ pattern: "retry", regex: false, case: false, paths: [] })!,
        "[$&]"
      )
    ).toBe("a [Retry] or [retry]");
    expect(
      "a.b axb".replace(
        finder({ pattern: "a.b", regex: false, case: true, paths: [] })!,
        "[$&]"
      )
    ).toBe("[a.b] axb");
    expect(
      "a.b axb".replace(
        finder({ pattern: "a.b", regex: true, case: true, paths: [] })!,
        "[$&]"
      )
    ).toBe("[a.b] [axb]");
    expect(
      finder({ pattern: "(", regex: true, case: true, paths: [] })
    ).toBeUndefined();
  });
});

describe("a file's outline", () => {
  test("code: the core's symbols; Markdown: its headings, each to the next of its level or above, none inside a fence", () => {
    expect(
      outlineOf("src/job.ts", "export function send() {\n  return 1\n}\n").map(
        (s) => [s.path, s.line, s.end, s.kind]
      )
    ).toEqual([["send", 1, 3, "function"]]);
    const md = [
      "# Tool",
      "",
      "Intro.",
      "## Install",
      "run it",
      "```sh",
      "# not a heading",
      "```",
      "### Linux",
      "apt",
      "## Use",
      "go",
    ].join("\n");
    expect(
      outlineOf("README.md", md).map((s) => [s.name, s.line, s.end, s.depth])
    ).toEqual([
      ["Tool", 1, 12, 0],
      ["Install", 4, 10, 1],
      ["Linux", 9, 10, 2],
      ["Use", 11, 12, 1],
    ]);
  });
});

describe("wordsIn: what a query finds an item by", () => {
  const pr = {
    label: "#12 The order's contract, checked on send",
    hint: "app · wt/order-contract → main",
    also: [
      ["repo", "app"],
      ["branch", "wt/order-contract"],
      ["into", "main"],
      ["author", "sam-lee"],
      ["state", "merged"],
      ["task", "Contracts first"],
    ],
  } as const;

  test("every word, in any order and in part, in its label or in what else it's found by; none when one word is nowhere", () => {
    for (const q of ["order contr", "contr ord", "12", "#12 send", "SEND"]) {
      expect([q, wordsIn(q, pr)?.hint]).toEqual([q, pr.hint]);
    }
    expect(wordsIn("order nowhere", pr)).toBeUndefined();
  });

  test("a repo's letters and a number, as front#173, are that PR's, the whole number before one it starts; another repo's or number isn't", () => {
    const of = (ref: string, label = "A cup") => ({
      label,
      hint: "app",
      also: [["PR", ref]] as const,
    });
    const at = (q: string, ref: string) => wordsIn(q, of(ref))?.score;
    expect(at("front#173", "book-front #173")).toBeGreaterThan(
      at("front#17", "book-front #173")!
    );
    expect(at("bf#173", "book-front #173")).toBeDefined();
    expect(at("front#", "book-front #9")).toBeDefined();
    expect(at("front#173", "book-front #17")).toBeUndefined();
    expect(at("front#173", "book-back #173")).toBeUndefined();
    // Before a row whose words only hold it, and beside other words
    expect(at("front#173", "book-front #173")).toBeGreaterThan(
      wordsIn("front#173", { label: "See front#173" })!.score
    );
    expect(wordsIn("front#173 cup", of("book-front #173"))).toBeDefined();
    expect(wordsIn("front#173 tea", of("book-front #173"))).toBeUndefined();
  });

  test("found by what its row doesn't show, it says by what; by what its row shows already, the row stays as it is", () => {
    expect(wordsIn("sam", pr)?.hint).toBe("author sam-lee");
    expect(wordsIn("order merg sam", pr)?.hint).toBe(
      "state merged · author sam-lee"
    );
    expect(wordsIn("contracts first", pr)?.hint).toBe("task Contracts first");
    expect(wordsIn("wt/order app", pr)?.hint).toBe(pr.hint);
  });

  test("found by one of its files, it says which, after what's found by any other word of theirs", () => {
    const kettle = {
      label: "#3 A quieter kettle",
      also: [["file", "src/steam.ts\nsrc/lid.ts"]],
    } as const;
    expect(wordsIn("lid", kettle)?.hint).toBe("file src/lid.ts");
    expect(wordsIn("lid", kettle)!.score).toBeLessThan(
      wordsIn("sam", pr)!.score
    );
    expect(wordsIn("steam lid", kettle)?.hint).toBe(
      "file src/steam.ts · file src/lid.ts"
    );
  });

  test("its label counts before anything else, a word's start before its middle", () => {
    const score = (label: string, q: string) =>
      wordsIn(q, { label, also: [["branch", "wt/send"]] })!.score;
    expect(score("Send it", "send")).toBeGreaterThan(score("Resend", "send"));
    expect(score("Resend", "send")).toBeGreaterThan(score("Mail", "send"));
  });

  test("placesOf: where a query's words are in a text, to mark them", () => {
    expect(placesOf("con or", "Order contract")).toEqual([0, 1, 6, 7, 8]);
    expect(placesOf("x", "Order")).toEqual([]);
  });
});
