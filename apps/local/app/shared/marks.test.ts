import { checksOf, filesChecked } from "@treefy/core";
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

  test("a must-read node's changed words are a must-read change, as the core counts them", () => {
    const r = review(
      "```diff\n Legend: ① must read\n Job\n ├── send → src/b.ts\n+└── ① retry → twice, then it says so\n```\n"
    );
    r.links = [];
    expect([...of(r).must]).toEqual(
      checksOf(r).flatMap((c) => (c.must ? [c.mark] : []))
    );
    expect(of(r).must.size).toBe(1);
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

test("the page and treefy verdict count the same checks: words and code in one node, two nodes of one change, a node reworded, words no node holds, code no node explains", () => {
  const hunk = (lines: string[]) => ({
    old: 1,
    oldLines: 1,
    new: 1,
    newLines: 1,
    context: "",
    lines,
  });
  const link = (node: string) => ({
    file: "src/a.ts",
    hunk: 0,
    doc: "docs/job.md",
    node,
    ref: "src/a.ts",
    by: "path" as const,
  });
  const r: Review = {
    target: { kind: "branch", name: "x" },
    repos: [],
    docs: [
      {
        path: "docs/job.md",
        status: "modified",
        title: "Job",
        tree: "```diff\n Job\n ├── send → src/a.ts\n ├── retry → src/a.ts\n │     three times\n-├── wait a minute\n+├── wait → two minutes\n+│\n └── stop\n```\n",
        sections: [
          {
            heading: "send",
            node: "0.0",
            change: "~",
            lines: ["-One.", "+Two."],
          },
          { heading: "Later", change: "+", lines: ["+Told tomorrow."] },
        ],
        attach: [],
      },
      // Its chips alone changed: one check with all others of its kind, and a file of the count by itself
      {
        path: "docs/states.md",
        status: "modified",
        title: "States",
        tree: "```diff\n States\n-├── PAID\n+├── state#PAID\n-└── LATE\n+└── state#LATE\n```\n",
        pairs: [
          ["0.0", "0.1"],
          ["0.2", "0.3"],
        ],
        sections: [],
        attach: [],
      },
    ],
    links: [link("0.0"), link("0.1")],
    flags: [],
    files: [
      { path: "src/a.ts", status: "modified", hunks: [hunk(["-a", "+b"])] },
      { path: "src/b.ts", status: "modified", hunks: [hunk(["-c", "+d"])] },
    ],
  };
  const { all, files } = units(
    r,
    r.docs.map((d) => docView(r, d))
  );
  // As marks were kept before the core had the rule, so each still counts for what it covered
  expect(all).toEqual([
    changeMark(r.files[0]!, 0),
    changeMark(r.files[1]!, 0),
    "n:docs/job.md#:mza2vg",
    "n:docs/job.md#send:c0isb0",
    "n:docs/job.md#wait a minute:odkl0e",
    "n:docs/job.md#wait:1y588bq",
    expect.stringMatching(/^n:#chips:\w+$/),
  ]);
  const checks = checksOf(r, new Set(all.slice(1)));
  expect(checks.map((c) => c.mark).sort()).toEqual([...all].sort());
  expect(checks.filter((c) => !c.done).map((c) => c.mark)).toEqual([all[0]]);
  // And as many files: its two code files, and its doc
  for (const marks of [[], all.slice(1), all]) {
    const m = new Set(marks);
    expect(filesChecked(checksOf(r, m))).toEqual({
      done: filesDone(files, m),
      all: files.size,
    });
  }
  expect(filesChecked(checks)).toEqual({ done: 3, all: 4 });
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
