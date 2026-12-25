import type { Review } from "@treefy/core";
import { describe, expect, test } from "vitest";

import { docView } from "./derive";
import { changeMark, filesDone, filesOf, units } from "./marks";

describe("units: what there is to review in a change, as marks", () => {
  test("each code change by its mark, with its file and lines: what a mark remembers, so a later round shows what moved since", () => {
    const lines = ["-a", "+b"];
    const r: Review = {
      target: { kind: "branch", name: "x" },
      repos: [],
      docs: [],
      links: [],
      flags: [],
      files: [
        {
          path: "src/a.ts",
          status: "modified",
          hunks: [
            { old: 1, oldLines: 1, new: 1, newLines: 1, context: "", lines },
          ],
        },
      ],
    };
    const u = units(r, []);
    const key = changeMark(r.files[0]!, 0);
    expect(u.all).toEqual([key]);
    expect(u.lines.get(key)).toEqual({ file: "src/a.ts", lines });
  });
});

describe("a node's words are its own to review, whatever its code was checked under", () => {
  const lines = ["-a", "+b"];
  const review = (
    tree: string,
    sections: Review["docs"][0]["sections"] = []
  ): Review => ({
    target: { kind: "branch", name: "x" },
    repos: [],
    docs: [
      {
        path: "docs/job.md",
        status: "modified",
        title: "Job",
        tree,
        sections,
        attach: [],
      },
    ],
    links: [
      {
        file: "src/a.ts",
        hunk: 0,
        doc: "docs/job.md",
        node: "0.0",
        ref: "src/a.ts",
        by: "path",
      },
      {
        file: "src/a.ts",
        hunk: 0,
        doc: "docs/job.md",
        node: "0.1",
        ref: "src/a.ts",
        by: "path",
      },
    ],
    flags: [],
    files: [
      {
        path: "src/a.ts",
        status: "modified",
        hunks: [
          { old: 1, oldLines: 1, new: 1, newLines: 1, context: "", lines },
        ],
      },
    ],
  });
  const of = (r: Review) =>
    units(
      r,
      r.docs.map((d) => docView(r, d))
    );

  test("two nodes of one code change: the reworded one keeps its words' mark beside the code's, the other the code's alone", () => {
    const r = review(
      "```diff\n Job\n ├── send → src/a.ts\n+└── retry → twice, then it says so → src/a.ts\n```\n"
    );
    const u = of(r);
    const code = changeMark(r.files[0]!, 0);
    expect(u.node.get("docs/job.md#0.0")).toEqual([code]);
    const retry = u.node.get("docs/job.md#0.1")!;
    expect(retry[0]).toBe(code);
    expect(retry).toHaveLength(2);
    expect(u.files.get("docs/job.md")).toEqual([retry[1]]);
  });

  test("a doc's words that no node holds are read with its first node; a blank line alone is nothing to read", () => {
    const tree =
      "```diff\n Job\n ├── send → src/a.ts\n+│\n └── retry → src/a.ts\n```\n";
    expect(of(review(tree)).files.has("docs/job.md")).toBe(false);
    const u = of(
      review(tree, [
        { heading: "Later", change: "+", lines: ["+Told tomorrow."] },
      ])
    );
    expect(u.node.get("docs/job.md#0")).toHaveLength(1);
    expect(u.files.get("docs/job.md")).toEqual(u.node.get("docs/job.md#0"));
  });
});

describe("files: Review's progress counts files, as the header and GitHub do", () => {
  const hunk = (at: number, lines: string[]) => ({
    old: at,
    oldLines: 1,
    new: at,
    newLines: 1,
    context: "",
    lines,
  });
  const r: Review = {
    target: { kind: "branch", name: "x" },
    repos: [],
    docs: [
      {
        path: "docs/job.md",
        status: "modified",
        title: "Job",
        tree: "```diff\n Job\n-├── old → somewhere\n+├── new → elsewhere\n └── send\n```\n",
        sections: [],
        attach: [],
      },
    ],
    links: [],
    flags: [],
    files: [
      {
        path: "src/a.ts",
        status: "modified",
        hunks: [hunk(1, ["-a", "+b"]), hunk(9, ["-c", "+d"])],
      },
      { path: "src/b.ts", status: "modified", hunks: [hunk(1, ["-e", "+f"])] },
    ],
  };
  const u = units(
    r,
    r.docs.map((d) => docView(r, d))
  );

  test("each changed file with its changes' marks, and a doc with its changed nodes'", () => {
    expect([...u.files.keys()].sort()).toEqual([
      "docs/job.md",
      "src/a.ts",
      "src/b.ts",
    ]);
    expect(u.files.get("src/a.ts")).toEqual([
      changeMark(r.files[0]!, 0),
      changeMark(r.files[0]!, 1),
    ]);
    expect(u.files.get("docs/job.md")!.length).toBeGreaterThan(0);
  });

  test("filesOf: a list's changes by file, as a pane counts them, each mark whole", () => {
    expect([
      ...filesOf([
        { path: "src/a.ts", mark: "c:src/a.ts:1" },
        { path: "src/b.ts" },
        { path: "src/a.ts", mark: "c:src/a.ts:2" },
      ]),
    ]).toEqual([["src/a.ts", ["c:src/a.ts:1", "c:src/a.ts:2"]]]);
  });

  test("a file counts once every change in it is marked", () => {
    const a = u.files.get("src/a.ts")!;
    expect(filesDone(u.files, new Set([a[0]!]))).toBe(0);
    expect(filesDone(u.files, new Set(a))).toBe(1);
    expect(filesDone(u.files, new Set(u.all))).toBe(3);
  });
});
