import type { Review } from "@treefy/core";
import { describe, expect, test } from "vitest";

import {
  cursorTo,
  find,
  pattern,
  placeIn,
  reviewLines,
  rowOf,
  stepLines,
} from "./find";

const review: Review = {
  target: { kind: "branch", name: "x" },
  repos: [],
  docs: [
    {
      path: "docs/job.md",
      status: "modified",
      title: "Jobs",
      tree: "```diff\n Job: runs the queue\n-├── old send → src/a.ts#send\n+├── send → src/a.ts#send\n │     retries `twice`\n └── done\n```\n",
      sections: [
        {
          heading: "send",
          node: "0.1",
          change: "~",
          lines: [" Sends a job.", "+Retries it twice.", " "],
        },
        { heading: "Notes", lines: [" A loose word on jobs."] },
      ],
      attach: [],
    },
  ],
  links: [],
  flags: [],
  files: [
    {
      path: "src/a.ts",
      status: "modified",
      hunks: [
        {
          old: 10,
          oldLines: 3,
          new: 10,
          newLines: 3,
          context: "",
          lines: [
            " const a = 1;",
            "-send(job);",
            "+send(job, 2);",
            "\\ No newline at end of file",
            " return a;",
          ],
        },
      ],
    },
  ],
};

describe("reviewLines: every line a review shows, each with where it is", () => {
  const lines = reviewLines(review);

  test("each node's line, its notes and its section's lines, with its flow, its id and its name; code spans as they read", () => {
    const send = lines.filter(
      (l) => l.at.kind === "node" && l.at.node === "0.1"
    );
    expect(send.map((l) => l.text)).toEqual([
      "send → src/a.ts#send",
      "retries twice",
      "Sends a job.",
      "Retries it twice.",
    ]);
    expect(send[0]!.at).toEqual({
      kind: "node",
      doc: "docs/job.md",
      title: "Jobs",
      node: "0.1",
      name: "send",
    });
    // A node reworded is in the diff tree twice: its old line is read too
    expect(lines.some((l) => l.text === "old send → src/a.ts#send")).toBe(true);
    expect(lines[0]!.text).toBe("Job: runs the queue");
  });

  test("a section no node holds reads as its flow's alone", () => {
    expect(lines.find((l) => l.text === "A loose word on jobs.")!.at).toEqual({
      kind: "node",
      doc: "docs/job.md",
      title: "Jobs",
    });
  });

  test("each line of each change, added, removed and left alone, by its place in the hunk and its number on its side", () => {
    const code = lines.filter((l) => l.at.kind === "code");
    expect(code.map((l) => [l.text, l.at])).toEqual([
      [
        "const a = 1;",
        { kind: "code", file: "src/a.ts", hunk: 0, i: 0, n: 10, sign: " " },
      ],
      [
        "send(job);",
        { kind: "code", file: "src/a.ts", hunk: 0, i: 1, n: 11, sign: "-" },
      ],
      [
        "send(job, 2);",
        { kind: "code", file: "src/a.ts", hunk: 0, i: 2, n: 11, sign: "+" },
      ],
      [
        "return a;",
        { kind: "code", file: "src/a.ts", hunk: 0, i: 3, n: 12, sign: " " },
      ],
    ]);
  });
});

describe("find: the lines that hold what's typed", () => {
  const lines = reviewLines(review);

  test("in any case; nothing typed, nothing found", () => {
    const { found, more } = find(lines, "send");
    expect(more).toBe(false);
    expect(found.map((l) => l.text)).toEqual([
      "old send → src/a.ts#send",
      "send → src/a.ts#send",
      "Sends a job.",
      "send(job);",
      "send(job, 2);",
    ]);
    expect(find(lines, "").found).toEqual([]);
  });

  test("a capital tells case apart, as Files' search does", () => {
    expect(find(lines, "Send").found.map((l) => l.text)).toEqual([
      "Sends a job.",
    ]);
  });

  test("at most `cap` lines, and whether there were more", () => {
    const many = Array.from({ length: 600 }, (_, i) => ({
      text: `row ${i}`,
      at: { kind: "words" as const, title: "" },
    }));
    const { found, more } = find(many, "row", 500);
    expect(found).toHaveLength(500);
    expect(more).toBe(true);
    expect(find(many.slice(0, 500), "row", 500).more).toBe(false);
  });
});

describe("pattern: what was typed as written, every match of it, to mark", () => {
  test("its characters as written, a regular expression's too; a capital tells case apart", () => {
    expect(
      "send → src/a.ts#send".match(pattern("SEND".toLowerCase())!)
    ).toEqual(["send", "send"]);
    expect("a.ts a+ts".match(pattern("a.ts")!)).toEqual(["a.ts"]);
    expect("Send send".match(pattern("Send")!)).toEqual(["Send"]);
    expect(pattern("")).toBeUndefined();
  });
});

describe("stepLines: the Wizard's steps, each its words, its node's lines and its changes' lines", () => {
  test("each line with its step, a step's words by its title", () => {
    const lines = stepLines(review, [
      {
        title: "Send it",
        text: "Read how a job is sent.\nThen the retry.",
        v: { doc: { path: "docs/job.md" } },
        node: "0.1",
        items: [],
      },
      {
        title: "src/a.ts",
        text: "",
        items: [{ f: { path: "src/a.ts" }, i: 0 }],
      },
    ]);
    expect(lines.filter((l) => l.step === 0).map((l) => l.text)).toEqual([
      "Send it",
      "Read how a job is sent.",
      "Then the retry.",
      "send → src/a.ts#send",
      "retries twice",
      "Sends a job.",
      "Retries it twice.",
    ]);
    expect(lines[0]!.at).toEqual({ kind: "words", title: "Send it" });
    expect(lines.filter((l) => l.step === 1).map((l) => l.text)).toEqual([
      "src/a.ts",
      "const a = 1;",
      "send(job);",
      "send(job, 2);",
      "return a;",
    ]);
  });
});

describe("rowOf: the row a hunk's line draws in, so the list brings it into view", () => {
  const lines = [" a", "-b", "-  c", "+c", "+d", " e"];

  test("in one column, its place; with whitespace hidden, a removed line re-indented reads as the added one beside it", () => {
    expect(
      [0, 1, 2, 3, 4, 5].map((i) => rowOf(lines, i, false, false, "a.ts"))
    ).toEqual([0, 1, 2, 3, 4, 5]);
    // Removed and added lines pair by place, b with c and "  c" with d: none is the other but for spaces, so nothing folds
    expect(rowOf(lines, 5, false, true, "a.ts")).toBe(5);
    const re = [" a", "-  b", "+b", " c"];
    expect([0, 1, 2, 3].map((i) => rowOf(re, i, false, true, "a.ts"))).toEqual([
      0, 1, 1, 2,
    ]);
  });

  test("old beside new, the row that holds it on either side", () => {
    expect(
      [0, 1, 2, 3, 4, 5].map((i) => rowOf(lines, i, true, false, "a.ts"))
    ).toEqual([0, 1, 2, 1, 2, 3]);
  });
});

describe("cursorTo: the row a find's cursor moves to among the rows listed", () => {
  // Rows listed by group, a match's place in the list of matches each: a group's rows need not follow the last group's
  const listed = [0, 2, 1, 5];

  test("the next or the one before among the rows listed, around the ends", () => {
    expect(cursorTo(listed, 2, 1)).toBe(1);
    expect(cursorTo(listed, 2, -1)).toBe(0);
    expect(cursorTo(listed, 5, 1)).toBe(0);
    expect(cursorTo(listed, 0, -1)).toBe(5);
  });

  test("from none, or from a row folded away, the first going down and the last going up; with none listed, none", () => {
    expect(cursorTo(listed, -1, 1)).toBe(0);
    expect(cursorTo(listed, -1, -1)).toBe(5);
    expect(cursorTo(listed, 3, 1)).toBe(0);
    expect(cursorTo([], 0, 1)).toBeUndefined();
  });
});

describe("placeIn: where a note's place is among a review's changes, to go there", () => {
  const files = [
    {
      path: "src/b.ts",
      status: "modified" as const,
      hunks: [
        {
          old: 1,
          oldLines: 2,
          new: 1,
          newLines: 2,
          context: "",
          lines: [" one", "+two"],
        },
        {
          old: 20,
          oldLines: 4,
          new: 21,
          newLines: 4,
          context: "",
          lines: [
            " a",
            "-b",
            "+B",
            "+C",
            " d",
            "\\ No newline at end of file",
            " e",
          ],
        },
      ],
    },
  ];

  test("lines: the change that holds the first of them, from its row to the last's, removed lines between them too", () => {
    expect(placeIn(files, { file: "src/b.ts", lines: [21, 22] })).toEqual({
      hunk: 1,
      i: 0,
      j: 2,
    });
    expect(placeIn(files, { file: "src/b.ts", lines: [24, 24] })).toEqual({
      hunk: 1,
      i: 4,
      j: 4,
    });
  });

  test("words quoted with no lines: the first lines that read as them; else, or lines no change holds, the file's first change", () => {
    expect(placeIn(files, { file: "src/b.ts", quote: "  C\n d" })).toEqual({
      hunk: 1,
      i: 3,
      j: 4,
    });
    expect(placeIn(files, { file: "src/b.ts", quote: "nowhere" })).toEqual({
      hunk: 0,
    });
    expect(placeIn(files, { file: "src/b.ts", lines: [9, 12] })).toEqual({
      hunk: 0,
    });
  });

  test("a file the review doesn't change, or no file: nowhere", () => {
    expect(placeIn(files, { file: "src/z.ts", lines: [1, 1] })).toBeUndefined();
    expect(placeIn(files, { quote: "two" })).toBeUndefined();
  });
});
