import type { Call, Doubted, Review, Tour } from "@treefy/core";
import { describe, expect, test } from "vitest";

import { docView } from "./derive";
import { units } from "./marks";
import { bareOf, flowsOf, MANY, needCount, needsOf, touchedIn } from "./needs";

const hunk = (n: number) => ({
  old: n,
  oldLines: 1,
  new: n,
  newLines: 1,
  context: "",
  lines: ["-a", "+b"],
});
const link = (doc: string, node: string, file: string, hunk: number) => ({
  doc,
  node,
  file,
  hunk,
  ref: file,
  by: "path" as const,
});
/** Two flows over three files: both name src/a.ts's first change; docs/b.md's pay node is must-read; src/loose.ts no node names. */
const review = {
  target: { kind: "branch", name: "x" },
  repos: [{ path: "", base: "0", head: "1" }],
  docs: [
    {
      path: "docs/a.md",
      status: "unchanged",
      title: "Send",
      tree: "Send: a batch\n├── read → src/a.ts\n└── write → src/a.ts\n",
      sections: [],
      attach: [],
    },
    {
      path: "docs/b.md",
      status: "unchanged",
      title: "Pay",
      tree: "Pay: a bill\n├── ① charge → src/pay.ts\n└── tell → src/a.ts\nLegend: ① must read\n",
      sections: [],
      attach: [],
    },
  ],
  files: [
    { path: "src/a.ts", status: "modified", hunks: [hunk(1), hunk(20)] },
    { path: "src/pay.ts", status: "modified", hunks: [hunk(1), hunk(9)] },
    { path: "src/loose.ts", status: "modified", hunks: [hunk(1)] },
  ],
  links: [
    link("docs/a.md", "0.0", "src/a.ts", 0),
    link("docs/a.md", "0.1", "src/a.ts", 1),
    link("docs/b.md", "0.0", "src/pay.ts", 0),
    link("docs/b.md", "0.0", "src/pay.ts", 1),
    link("docs/b.md", "0.1", "src/a.ts", 0),
  ],
  flags: [],
} as unknown as Review;
const views = review.docs.map((d) => docView(review, d));
const pre = (...steps: [Call, Tour["steps"][number]["at"]][]) =>
  ({
    entry: "branch:x",
    title: "",
    written: "",
    steps: steps.map(([call, at]) => ({ title: call, text: "", call, at })),
  }) as Tour;
const doubt = (file: string, at: number) =>
  ({ file, hunk: at, lines: [1, 1], doubt: { why: "" } }) as unknown as Doubted;
const placed = (...args: Parameters<typeof needsOf>) => {
  const n = needsOf(...args);
  return [
    ...[...n.nodes].map(([k, x]) => [
      k,
      x.calls.map((c) => c.call).join(""),
      x.doubts.length,
      x.must,
    ]),
    ...[...n.files].map(([k, x]) => [
      k,
      x.calls.map((c) => c.call).join(""),
      x.doubts.length,
      x.must,
    ]),
    ...n.rest.map((s) => s.call),
  ];
};

test("must-read code is on its node, once however many changes it explains; nothing else needs you by itself", () => {
  expect(placed(review, views, null, [])).toEqual([
    ["docs/b.md#0.0", "", 0, true],
  ]);
  expect(needCount(needsOf(review, views, null, []))).toBe(1);
});

test("a call on a node is that node's; one on code, the first node's that explains it, else its file's; ✓ needs no one", () => {
  expect(
    placed(
      review,
      views,
      pre(
        ["?", { doc: "docs/a.md", node: "write" }],
        ["✗", { file: "a.ts", lines: [1, 1] }],
        ["?", { file: "src/loose.ts" }],
        ["✓", { file: "src/a.ts" }]
      ),
      []
    )
  ).toEqual([
    ["docs/b.md#0.0", "", 0, true],
    ["docs/a.md#0.1", "?", 0, false],
    ["docs/a.md#0.0", "✗", 0, false],
    ["src/loose.ts", "?", 0, false],
  ]);
});

test("a call where nothing changed stands on its own; a doubt goes by its change; many on one place are one", () => {
  const all = [
    review,
    views,
    pre(
      ["?", { file: "src/other.ts" }],
      ["?", { file: "src/a.ts", lines: [500, 510] }],
      ["?", { doc: "docs/b.md", node: "charge" }]
    ),
    [doubt("src/pay.ts", 1), doubt("src/loose.ts", 0), doubt("src/pay.ts", 0)],
  ] as const;
  expect(placed(...all)).toEqual([
    ["docs/b.md#0.0", "?", 2, true],
    ["src/loose.ts", "", 1, false],
    "?",
    "?",
  ]);
  expect(needCount(needsOf(...all))).toBe(4);
});

test("touchedIn: a flow's nodes the change touches, with those above them, and no other", () => {
  const u = units(review, views);
  expect([...touchedIn(views[0]!, u)]).toEqual(["0", "0.0", "0.1"]);
  const one = {
    ...review,
    links: review.links.filter((l) => l.node !== "0.1"),
  };
  const [a] = one.docs.map((d) => docView(one, d));
  expect([...touchedIn(a!, units(one, [a!]))]).toEqual(["0", "0.0"]);
});

test("bareOf: the code no node explains by file, those that miss their node first; the rest need none, by rule or their agent's word", () => {
  const more = {
    ...review,
    files: [
      { path: "src/a.test.ts", status: "added", hunks: [hunk(1)] },
      { path: "src/wire.ts", status: "added", hunks: [hunk(1)] },
      ...review.files,
    ],
    needless: [{ file: "src/a.test.ts", hunks: [0], why: "tests" }],
  } as unknown as Review;
  expect(
    bareOf(more, new Map([["src/wire.ts", "a call only"]])).map((b) => [
      b.f.path,
      b.hunks,
      b.why,
    ])
  ).toEqual([
    ["src/loose.ts", [0], undefined],
    ["src/a.test.ts", [0], "a test"],
    ["src/wire.ts", [0], "a call only"],
  ]);
});

describe("flowsOf: how much of a change's trees shows at first", () => {
  /** A flow of a root and `n` nodes, each naming a changed file of its own. */
  const flow = (path: string, n: number) => ({
    path,
    status: "unchanged",
    title: path,
    tree: `${path}: a flow\n${Array.from({ length: n }, (_, i) => `${i === n - 1 ? "└──" : "├──"} step ${i} → ${path}/${i}.ts`).join("\n")}\n`,
    sections: [],
    attach: [],
  });
  const change = (...sizes: number[]) => {
    const docs = sizes.map((n, k) => flow(`f${k}`, n));
    const names = docs.flatMap((d, k) =>
      Array.from({ length: sizes[k]! }, (_, i) => [d.path, i] as const)
    );
    const r = {
      ...review,
      docs,
      files: names.map(([p, i]) => ({
        path: `${p}/${i}.ts`,
        status: "modified",
        hunks: [hunk(1)],
      })),
      links: names.map(([p, i]) => link(p, `0.${i}`, `${p}/${i}.ts`, 0)),
    } as unknown as Review;
    const all = r.docs.map((d) => docView(r, d));
    return { r, all, u: units(r, all) };
  };
  const shown = (
    { r, all, u }: ReturnType<typeof change>,
    calls: Tour | null = null,
    lit?: ReadonlySet<string>
  ) => {
    const x = flowsOf(all, u, needsOf(r, all, calls, []), lit);
    return {
      flows: x.flows.map(({ v, first }) => [v.doc.path, [...first]]),
      rest: x.rest.map((v) => v.doc.path),
    };
  };

  test("few nodes: every flow, each with all it touches", () => {
    expect(shown(change(2, 1))).toEqual({
      flows: [
        ["f0", ["0", "0.0", "0.1"]],
        ["f1", ["0", "0.0"]],
      ],
      rest: [],
    });
  });

  test("many: only the flows that need you, by the nodes that do and those above them; the others wait behind a line", () => {
    const big = change(MANY, 2, 1);
    const calls = pre(["?", { doc: "f0", node: "step 3" }]);
    expect(shown(big, calls)).toEqual({
      flows: [["f0", ["0", "0.3"]]],
      rest: ["f1", "f2"],
    });
    // What's read now shows too, wherever it is
    expect(shown(big, calls, new Set(["f1#0.1"]))).toEqual({
      flows: [
        ["f0", ["0", "0.3"]],
        ["f1", ["0", "0.1"]],
      ],
      rest: ["f2"],
    });
  });

  test("many, and none needs you: the first flow, by its root alone, so the card is never empty", () => {
    expect(shown(change(MANY, 2))).toEqual({
      flows: [["f0", ["0"]]],
      rest: ["f1"],
    });
  });
});
