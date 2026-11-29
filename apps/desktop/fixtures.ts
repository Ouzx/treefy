// Writes what the Rust ports of the web app's tree and review logic are tested against: `bun --tsconfig-override ../local/tsconfig.json
// fixtures.ts` in apps/desktop. Trees as the core parses them, and what apps/local/app/lib (tree.ts, derive.ts, marks.ts, turns.ts) and
// apps/cli/body.ts make of them, so each Rust test checks the port gives the same. Run it again after any of those change; never edit
// what it writes (src/views/fixtures.json).
import { writeFileSync } from "node:fs";
import path from "node:path";

import { parse } from "@treefy/core";
import type { DocChange, Review } from "@treefy/core";

import { body, unanswered } from "../cli/body";
import { docView, flagWords, stats } from "../local/app/lib/derive";
import { nodeMark, units } from "../local/app/lib/marks";
import { groups, model, parts, places } from "../local/app/lib/tree";
import { revOf } from "../local/app/lib/turns";

const PARTS = [
  "1. treefy web [--port N] → the outermost repo here → cli/treefy.ts",
  "/api/project ... where HEAD is, the catalog → web/data.ts#project",
  "a request → refused: 127.0.0.1 only (web/data.ts#safe)",
  "the look → web/app/styles.css, web/app/ui/icons.tsx",
  "just a name (src/a.ts)",
  "a job → src/job.ts → runs it again",
  "src/job.ts#retry → tries a failed job again (src/queue.ts)",
  "a note → saved → listed ← see [[docs/notes]]",
];

const TREES = [
  [
    "Upload job: a batch at a time (src/job.ts)",
    "├── 1. send it → src/job.ts#send",
    "│     only full batches; `retry` once",
    "│   ├── a batch ... full → sent",
    "│   └── short → kept for the next (src/batch.ts:12)",
    "│",
    "├── 2. retry → [[docs/queue#retry|the queue's retry]]",
    "└── done → logged",
    "",
    "Second root",
    "└── its child",
  ].join("\n"),
  [
    "```diff",
    " Upload job (src/job.ts)",
    "-├── send it → src/job.ts#send",
    "+├── send it all → src/job.ts#send",
    "+│     every batch",
    " └── retry → src/job.ts#retry",
    "```",
  ].join("\n"),
];

const treeOf = (src: string) => {
  const t = parse(src);
  const m = model(src);
  return {
    closed: groups(t, new Set(["0.0"])),
    groups: groups(t),
    kept: groups(t, new Set(), (id) => id === "0" || id.startsWith("0.0")),
    names: m.order.map((id) => m.names.get(id)),
    order: m.order,
    places: m.order.map((id) => {
      const n = m.byId.get(id);
      return n ? places(n) : [];
    }),
    src,
    tree: t,
  };
};

const doc = (
  p: string,
  status: string,
  tree: string,
  more: Partial<DocChange> = {}
): DocChange => ({
  attach: [],
  path: p,
  sections: [],
  status: status as DocChange["status"],
  title: `Doc ${p}`,
  tree,
  ...more,
});

const hunk = (lines: string[], at = 1) => ({
  context: "",
  lines,
  new: at,
  newLines: lines.filter((l) => l[0] !== "-").length,
  old: at,
  oldLines: lines.filter((l) => l[0] !== "+").length,
});

const REVIEW: Review = {
  docs: [
    doc("docs/job.md", "modified", TREES[1] ?? "", {
      from: "docs/old.md",
      sections: [
        {
          change: "+",
          heading: "send it all",
          lines: ["+Every batch, @someone.", "+```ts", "+send()", "+```"],
          node: "0.1",
        },
        { change: "~", heading: "", lines: [" under", "-old", "+new"] },
      ],
    }),
    doc(
      "docs/queue.md",
      "unchanged",
      "Queue (src/queue.ts)\n└── retry → src/queue.ts#retry"
    ),
  ],
  files: [
    {
      hunks: [hunk(["-a", "+b", " c"]), hunk(["+d"], 9)],
      path: "src/job.ts",
      status: "modified",
    },
    { hunks: [hunk([" x", "-y"])], path: "src/queue.ts", status: "modified" },
    { hunks: [hunk(["+z"])], path: "src/loose.ts", status: "added" },
    { binary: true, hunks: [], path: "img/a.png", status: "added" },
  ],
  flags: [
    {
      file: "src/loose.ts",
      hunks: [0],
      kind: "unexplained",
      text: "src/loose.ts: 1 hunk no node explains",
    },
    {
      doc: "docs/job.md",
      kind: "unbacked",
      node: "0.1",
      text: "docs/job.md › send it all: changed, and no code change backs it",
    },
    {
      doc: "docs/job.md",
      kind: "stale",
      ref: "src/gone.ts",
      text: "docs/job.md: names src/gone.ts, which is not there",
    },
  ],
  links: [
    {
      by: "symbol",
      doc: "docs/job.md",
      file: "src/job.ts",
      hunk: 0,
      node: "0.1",
      ref: "src/job.ts#send",
    },
    {
      by: "path",
      doc: "docs/job.md",
      file: "src/job.ts",
      hunk: 1,
      node: "0",
      ref: "src/job.ts",
    },
    {
      by: "symbol",
      doc: "docs/queue.md",
      file: "src/queue.ts",
      hunk: 0,
      node: "0.0",
      ref: "src/queue.ts#retry",
    },
  ],
  repos: [{ base: "b1", head: "h1", path: "" }],
  target: { kind: "branch", name: "wt/send" },
} as Review;

const views = REVIEW.docs.map((d) => docView(REVIEW, d));
const u = units(REVIEW, views);
const answered = body(REVIEW).replace(
  "- src/loose.ts: 1 hunk no node explains",
  "- src/loose.ts: 1 hunk no node explains → a fixture"
);

const WORKTREE = {
  ...REVIEW,
  target: { kind: "worktree", path: "/w" },
} as Review;

writeFileSync(
  path.join(import.meta.dirname, "src/views/fixtures.json"),
  `${JSON.stringify(
    {
      answered,
      body: body(REVIEW),
      docTrees: REVIEW.docs.map((d) => parse(d.tree)),
      flagWords: REVIEW.flags.map((f) => [
        flagWords(f),
        flagWords(f, views[0]?.m.names),
      ]),
      parts: PARTS.map((line) => {
        const [root] = parse(`root\n└── ${line}`).roots;
        const spans = root?.children[0]?.spans ?? [];
        return { line, parts: parts(spans), spans };
      }),
      rev: [revOf(REVIEW), revOf(WORKTREE), JSON.stringify(WORKTREE.files)],
      review: REVIEW,
      stats: stats(REVIEW),
      trees: TREES.map(treeOf),
      unanswered: [
        unanswered(REVIEW, body(REVIEW)).map((f) => f.text),
        unanswered(REVIEW, answered).map((f) => f.text),
      ],
      units: {
        all: u.all,
        change: [...u.change],
        doc: [...u.doc],
        loose: u.loose,
        node: [...u.node],
      },
      views: views.map((v) => ({
        changed: v.changed,
        docFlags: v.docFlags.map((x) => x.text),
        flags: [...v.flags].map(([id, f]) => [id, f.map((x) => x.text)]),
        loose: v.loose.map((s) => s.heading),
        marks: v.m.order.flatMap((id) =>
          v.changed.includes(id) ? [[id, nodeMark(v, id)]] : []
        ),
      })),
    },
    null,
    1
  )}\n`
);
