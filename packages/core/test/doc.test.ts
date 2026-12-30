import { existsSync, readFileSync } from "node:fs";

import { describe, expect, test } from "vitest";

import {
  attached,
  docDiff,
  label,
  leads,
  nodes,
  parse,
  reach,
  repoOf,
  resolveLink,
  rootDoc,
  rootOf,
  treeDoc,
} from "../src";
import { spans } from "../src/spans";
import { t } from "./shape";

const FLOW = t(
  "```text",
  "Upload job",
  "├── 1. pick the batch → `nextBatch()`",
  "└── 2. send it ... one upload",
  "    └── ② failed → alert ← see [[retry]]",
  "```"
);

describe("a tree doc: a title, then a tree, then a section for each node that needs more words", () => {
  test("the first block after the title is the tree; each ## heading after it opens a section", () => {
    const doc = treeDoc(
      t(
        "# Uploads",
        "",
        FLOW,
        "",
        "## pick the batch",
        "",
        "The fast pool first.",
        "",
        "## send it",
        "Up to 5 at once.",
        ""
      )
    );
    expect(doc).toEqual({
      title: "Uploads",
      tree: FLOW,
      sections: [
        { heading: "pick the batch", body: "The fast pool first." },
        { heading: "send it", body: "Up to 5 at once." },
      ],
    });
  });

  test("its tree may be fenced as tree, the fence treefy writes, or as text, which older docs use", () => {
    for (const fence of ["```tree", "```text"]) {
      const doc = treeDoc(
        t("# Uploads", "", fence, "Upload job", "└── 1. send it", "```")
      );
      expect(doc?.tree).toBe(t(fence, "Upload job", "└── 1. send it", "```"));
    }
  });

  test("a deeper heading, and a ## line inside a fence, stay in the section", () => {
    const body = t(
      "### Why",
      "Slots run out.",
      "",
      "```md",
      "## not a section",
      "```"
    );
    expect(
      treeDoc(t("# Uploads", FLOW, "## send it ##", body))?.sections
    ).toEqual([{ heading: "send it", body }]);
  });

  test("words between the tree and the first section belong to the root, as a section with no heading", () => {
    expect(
      treeDoc(
        t("# Uploads", FLOW, "", "Runs every night.", "", "## send it", "b")
      )?.sections
    ).toEqual([
      { heading: "", body: "Runs every night." },
      { heading: "send it", body: "b" },
    ]);
  });

  test("no title, words before the tree, or a first block that is not a tree: not a tree doc", () => {
    expect(treeDoc(FLOW)).toBeUndefined();
    expect(treeDoc(t("# Uploads", "How uploads work.", FLOW))).toBeUndefined();
    expect(
      treeDoc(t("# Uploads", "```ts", "const a = 1", "```", FLOW))
    ).toBeUndefined();
    expect(treeDoc(t("## Uploads", FLOW))).toBeUndefined();
    expect(treeDoc("")).toBeUndefined();
  });

  test("CRLF reads as LF", () => {
    expect(
      treeDoc(t("# Uploads", FLOW, "## send it", "b").replaceAll("\n", "\r\n"))
        ?.sections
    ).toEqual([{ heading: "send it", body: "b" }]);
  });
});

describe("a node's label, which its section's heading gives", () => {
  const all = nodes(
    parse(
      t(
        "Root ① (an aside)",
        "├── 1. pick  the `batch` → fast pool ← see 2.",
        "├── ② slow_tier ...... when full",
        "├── B. back off → slower",
        "└── → landed"
      )
    )
  );

  test("its words before leader dots, an arrow or a cross-link; no step number, option letter, markers or asides, spaces collapsed", () => {
    expect(all.map(([, n]) => label(n))).toEqual([
      "Root",
      "pick the `batch`",
      "slow_tier",
      "back off",
      "",
    ]);
  });

  test("nodes walk top to bottom, each with its id: the root index, then child indexes", () => {
    expect(all.map(([id]) => id)).toEqual(["0", "0.0", "0.1", "0.2", "0.3"]);
  });
});

describe("wikilinks: [[doc]] or [[doc#node label]] links another tree doc", () => {
  test("| gives a link its display text; in a table, \\| does", () => {
    expect(spans("[[docs/review#by symbol|symbols]]")).toEqual([
      {
        kind: "wikilink",
        text: "[[docs/review#by symbol|symbols]]",
        doc: "docs/review",
        node: "by symbol",
        display: "symbols",
      },
    ]);
    expect(spans("[[docs/retry\\|the retry rules]]")).toEqual([
      {
        kind: "wikilink",
        text: "[[docs/retry\\|the retry rules]]",
        doc: "docs/retry",
        display: "the retry rules",
      },
    ]);
  });

  test("a wikilink is its own span, and nothing marks inside it", () => {
    expect(spans("retry ← see [[retry rules]]")).toEqual([
      { kind: "text", text: "retry" },
      {
        kind: "xref",
        spans: [
          { kind: "arrow", text: " ← " },
          { kind: "text", text: "see " },
          { kind: "wikilink", text: "[[retry rules]]", doc: "retry rules" },
        ],
      },
    ]);
    expect(spans("[[backup#send it → now]] and `[[code]]`")).toEqual([
      {
        kind: "wikilink",
        text: "[[backup#send it → now]]",
        doc: "backup",
        node: "send it → now",
      },
      { kind: "text", text: " and " },
      { kind: "code", text: "[[code]]" },
    ]);
  });
});

describe("docDiff: the tree diff, and each section added, removed or changed, tied to its node", () => {
  const tree = (...kids: string[]) =>
    t("```text", "Upload job", ...kids, "```");
  const send = [
    "├── 2. send it ... one upload",
    "│   └── ② failed → alert ← see [[retry]]",
  ];
  const before = treeDoc(
    t(
      "# Uploads",
      tree("├── 1. pick the batch → `nextBatch()`", ...send, "└── old step"),
      "",
      "Nightly.",
      "## pick the batch",
      "Fast pool.",
      "## send it",
      "One upload.",
      "Then wait.",
      "## old step",
      "Gone."
    )
  )!;
  const after = treeDoc(
    t(
      "# Uploads",
      tree(...send, "└── 3. log it"),
      "",
      "Nightly.",
      "## send it",
      "One upload.",
      "Then log.",
      "## log it",
      "A line per batch.",
      "## pick the batch",
      "Fast pool."
    )
  )!;

  test("the tree as Diff draws it; sections in order, each with its node in the diff tree and its lines marked", () => {
    const d = docDiff(before, after);
    expect(d.tree).toBe(
      t(
        "```diff",
        " Upload job",
        "-├── 1. pick the batch → `nextBatch()`",
        " ├── 2. send it ... one upload",
        " │   └── ② failed → alert ← see [[retry]]",
        "-└── old step",
        "+└── 3. log it",
        "```",
        ""
      )
    );
    expect(d.sections).toEqual([
      { heading: "", node: "0", lines: [" Nightly."] },
      {
        heading: "pick the batch",
        node: "0.0",
        change: "-",
        lines: ["-Fast pool."],
      },
      {
        heading: "send it",
        node: "0.1",
        change: "~",
        lines: [" One upload.", "-Then wait.", "+Then log."],
      },
      { heading: "old step", node: "0.2", change: "-", lines: ["-Gone."] },
      {
        heading: "log it",
        node: "0.3",
        change: "+",
        lines: ["+A line per batch."],
      },
      // Its node was removed: an added section finds its node among the lines after the change
      { heading: "pick the batch", change: "+", lines: ["+Fast pool."] },
    ]);
  });

  test("a section that only stands elsewhere in its doc is no change, and one that moved and says another thing is that change alone", () => {
    const doc = (...sections: string[]) =>
      treeDoc(
        t(
          "# Tea",
          "```tree",
          "Tea",
          "├── boil",
          "├── pour",
          "└── steep",
          "```",
          ...sections
        )
      );
    const boil = ["", "## boil", "", "Hot."];
    const pour = ["", "## pour", "", "Slow."];
    const steep = ["", "## steep", "", "Three minutes."];
    const said = (now: ReturnType<typeof doc>) =>
      docDiff(doc(...boil, ...pour, ...steep), now).sections.map((s) => [
        s.heading,
        s.change,
      ]);
    expect(said(doc(...steep, ...boil, ...pour))).toEqual([
      ["steep", undefined],
      ["boil", undefined],
      ["pour", undefined],
    ]);
    const other = ["", "## steep", "", "Four minutes."];
    expect(said(doc(...other, ...boil, ...pour))).toEqual([
      ["steep", "~"],
      ["boil", undefined],
      ["pour", undefined],
    ]);
    // Of two under one heading, none is told from the other
    const notes = ["", "## notes", "", "None."];
    const twice = docDiff(
      doc(...boil, ...boil, ...pour, ...steep, ...notes),
      doc(...pour, ...steep, ...notes, ...boil, ...boil)
    ).sections;
    expect(twice.some((s) => s.change)).toBe(true);
  });

  test("a new title and a legend that goes are changes too, said before the root's words, as no node's line has them", () => {
    const doc = (title: string, legend: string[], ...words: string[]) =>
      treeDoc(
        t(
          `# ${title}`,
          "```text",
          ...legend,
          "Upload job",
          "└── ① send it",
          "```",
          ...words
        )
      );
    const LEGEND = "Legend: ① must read";
    const was = doc("Uploads", [LEGEND], "", "Nightly.");
    const root = (now: ReturnType<typeof doc>) => docDiff(was, now).sections;
    expect(root(doc("Uploads", [LEGEND], "", "Nightly."))).toEqual([
      { heading: "", node: "0", lines: [" Nightly."] },
    ]);
    expect(root(doc("Uploads", [], "", "Nightly."))).toEqual([
      {
        heading: "",
        node: "0",
        change: "~",
        lines: [`-${LEGEND}`, " ", " Nightly."],
      },
    ]);
    expect(root(doc("Never retried", ["Legend: ① later"]))).toEqual([
      {
        heading: "",
        node: "0",
        change: "~",
        lines: [
          "-# Uploads",
          "+# Never retried",
          `-${LEGEND}`,
          "+Legend: ① later",
          " ",
          "-Nightly.",
        ],
      },
    ]);
  });

  test("a doc added or deleted: every section added or removed", () => {
    expect(
      docDiff(undefined, before).sections.map((s) => [s.change, s.node])
    ).toEqual([
      ["+", "0"],
      ["+", "0.0"],
      ["+", "0.1"],
      ["+", "0.2"],
    ]);
    expect(
      docDiff(before, undefined).sections.map((s) => [s.change, s.node])
    ).toEqual([
      ["-", "0"],
      ["-", "0.0"],
      ["-", "0.1"],
      ["-", "0.2"],
    ]);
  });
});

test("treefy's own flows are tree docs: every section names a node, and every code reference names a file", () => {
  const dir = `${import.meta.dirname}/../../../docs`;
  // The root tree and the docs it attaches; Orkide's docs beside them (decisions.md, operations.md, …) are prose
  const files = [
    "index.md",
    ...[
      ...readFileSync(`${dir}/index.md`, "utf-8").matchAll(
        /\[\[docs\/([\w-]+)\]\]/g
      ),
    ].map((m) => `${m[1]}.md`),
  ];
  expect(files.length).toBeGreaterThan(1);
  for (const file of files) {
    const doc = treeDoc(readFileSync(`${dir}/${file}`, "utf-8"));
    expect({ file, doc: !!doc }).toEqual({ file, doc: true });
    const labels = new Set(nodes(parse(doc!.tree)).map(([, n]) => label(n)));
    for (const s of doc!.sections) {
      expect({
        file,
        heading: s.heading,
        named: s.heading === "" || labels.has(s.heading),
      }).toEqual({ file, heading: s.heading, named: true });
    }
    const paths = [
      ...readFileSync(`${dir}/${file}`, "utf-8").matchAll(
        /`?([\w./-]+\.[a-z]+)[#:][\w.$]+`?/g
      ),
    ].map((m) => m[1]!);
    for (const path of paths) {
      expect({
        file,
        path,
        exists: existsSync(`${import.meta.dirname}/../../../${path}`),
      }).toEqual({ file, path, exists: true });
    }
  }
});

describe("attaching: a node opens the tree docs its own text links to, so the app navigates from one root tree", () => {
  test("a wikilink on a node or its notes attaches; after ← it stays a plain link", () => {
    const [, a, b] = nodes(
      parse(
        t(
          "Root",
          "├── a → [[docs/x]] and [[docs/y#send it|sending]]",
          "│     more in [[docs/z.md]]",
          "└── b ← see [[docs/w]]"
        )
      )
    );
    expect(attached(a![1]).map((s) => [s.doc, s.node, s.display])).toEqual([
      ["docs/x", undefined, undefined],
      ["docs/y", "send it", "sending"],
      ["docs/z.md", undefined, undefined],
    ]);
    expect(attached(b![1])).toEqual([]);
  });

  test("a link names a doc by its path from the repo or the top, with or without .md; else the one doc whose path ends with it", () => {
    const docs = [
      "index.md",
      "docs/review.md",
      "lib/docs/review.md",
      "docs/pr.md",
    ];
    expect(resolveLink(docs, "docs/review")).toBe("docs/review.md");
    expect(resolveLink(docs, "docs/pr.md")).toBe("docs/pr.md");
    expect(resolveLink(docs, "pr")).toBe("docs/pr.md");
    expect(resolveLink(docs, "review")).toBeUndefined();
    expect(resolveLink(docs, "docs/review", "lib/")).toBe("lib/docs/review.md");
    expect(resolveLink(docs, "lib/docs/review", "lib/")).toBe(
      "lib/docs/review.md"
    );
  });

  test("a link into another repo: its first folder names the repo, the rest of its path the doc there; a path with no folder names none", () => {
    expect(repoOf("billing/docs/pay")).toEqual({
      repo: "billing",
      rest: "docs/pay",
    });
    expect(repoOf("./billing/pay.md")).toEqual({
      repo: "billing",
      rest: "pay.md",
    });
    expect(repoOf("pay")).toBeUndefined();
    expect(repoOf("billing/")).toBeUndefined();
  });

  test("a link whose first folder is the repo's own name names a doc in the repo itself, that folder dropped, read from its top; a doc here by the whole path comes first", () => {
    const docs = ["docs/review.md", "lib/docs/review.md", "docs/pr.md"];
    const own = ["shop", "shop-main"];
    expect(resolveLink(docs, "shop/docs/review", "", own)).toBe(
      "docs/review.md"
    );
    expect(resolveLink(docs, "shop-main/pr.md", "", own)).toBe("docs/pr.md");
    // From a submodule's doc, the rest is still read from the top
    expect(resolveLink(docs, "shop/docs/review", "lib/", own)).toBe(
      "docs/review.md"
    );
    expect(resolveLink(docs, "shop/docs/gone", "", own)).toBeUndefined();
    expect(resolveLink(docs, "shop/docs/review")).toBeUndefined();
    expect(
      resolveLink(["shop/docs/review.md", ...docs], "shop/docs/review", "", own)
    ).toBe("shop/docs/review.md");
  });

  test("the root is index.md, else docs/index.md; it reaches what its nodes attach, and loops end", () => {
    const attach = new Map([
      ["docs/a.md", ["docs/b.md"]],
      ["docs/b.md", ["docs/a.md"]],
      ["docs/c.md", []],
      ["index.md", ["docs/a.md"]],
      ["docs/d.md", ["docs/c.md"]],
    ]);
    expect(rootOf(attach)).toBe("index.md");
    expect(
      rootOf(
        new Map([
          ["docs/index.md", []],
          ["index.md", []],
        ])
      )
    ).toBe("index.md");
    expect(
      rootOf(
        new Map([
          ["docs/index.md", ["docs/a.md"]],
          ["docs/a.md", ["docs/index.md"]],
        ])
      )
    ).toBe("docs/index.md");
    expect([...reach("index.md", attach)]).toEqual([
      "index.md",
      "docs/a.md",
      "docs/b.md",
    ]);
    expect(
      rootDoc(["docs/a.md", "lib/docs/index.md", "docs/api/index.md"])
    ).toBeUndefined();
    expect(rootDoc(["docs/index.md", "index.md"])).toBe("index.md");
  });

  test("with neither, the tree shown first is the top of the biggest attach tree; a doc attached back from below stays a top", () => {
    const attach = (...lines: string[]) =>
      new Map(
        lines.map(
          (l) =>
            [l.split(":")[0]!, l.split(":")[1]!.split(" ").filter(Boolean)] as [
              string,
              string[],
            ]
        )
      );
    expect(
      rootOf(
        attach(
          "docs/overview.md: docs/job.md docs/auth.md",
          "docs/job.md:",
          "docs/auth.md:",
          "docs/notes.md:",
          "docs/adr.md:"
        )
      )
    ).toBe("docs/overview.md");
    expect(rootOf(attach("docs/b.md:", "docs/a.md:"))).toBe("docs/a.md");
    expect(
      rootOf(
        attach(
          "docs/overview.md: docs/a.md",
          "docs/a.md: docs/overview.md",
          "docs/notes.md:"
        )
      )
    ).toBe("docs/a.md");
  });

  test("a doc that changed lights up every doc whose nodes lead to it, across links", () => {
    const attach = new Map([
      ["index.md", ["docs/a.md", "docs/c.md"]],
      ["docs/a.md", ["docs/b.md"]],
      ["docs/b.md", ["docs/a.md"]],
      ["docs/c.md", []],
    ]);
    expect([...leads(attach, new Set(["docs/b.md"]))].sort()).toEqual([
      "docs/a.md",
      "docs/b.md",
      "index.md",
    ]);
  });
});

test("a doc against itself is as one that says the same is, whatever its tree holds", () => {
  const texts = [
    ...["flow.txt", "format.txt", "syntax.txt", "flow.before.txt"].map(
      (f) =>
        `# T\n\n${"```"}\n${readFileSync(new URL(`samples/${f}`, import.meta.url), "utf-8").replaceAll(/^```.*$/gm, "")}\n${"```"}\n\nThe root's.\n`
    ),
    `# T\n\n${FLOW}\n\n## pick  the batch\n\nWords.\n\n## no node\n\nMore.\n\n## pick the batch\n\nAgain.\n`,
    "# T\n\n```\n├── a\n└── b\n```\n\nWords.\n\n## b\n",
    "# T\n\n```diff\n Root\n-├── a\n+├── c\n └── b\n```\n\nWords.\n\n## c\n",
  ];
  const docs = texts.flatMap((x) => treeDoc(x) ?? []);
  expect(docs).toHaveLength(texts.length);
  for (const doc of docs) {
    expect(docDiff(doc, doc)).toEqual(docDiff(doc, { ...doc }));
  }
});
