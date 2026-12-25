import { docDiff, treeDoc } from "@treefy/core";
import type { FileChange, Review, Tour } from "@treefy/core";
import { expect, test } from "vitest";

import { docView } from "../../shared/derive";
import { units } from "../../shared/marks";

// The store sets the page's theme and sizes on the document: a stand-in for the browser's

(globalThis as { document?: unknown }).document = {
  documentElement: {
    setAttribute() {},
    removeAttribute() {},
    style: { setProperty() {} },
    classList: { toggle() {} },
  },
};
(globalThis as { screen?: unknown }).screen = { width: 1440 };
const { autoTour, fromTour, stayedOn, stepsSince, turnOf } =
  await import("./steps");

const file = (path: string): FileChange => ({
  path,
  status: "modified",
  hunks: [
    {
      old: 1,
      oldLines: 0,
      new: 1,
      newLines: 1,
      context: "",
      lines: ["+a"],
    },
  ],
});

test("a tour's step says what in it wants a look first: the pre-review's call on its code, a doubt in it", () => {
  const review = {
    files: [file("pay.ts"), file("log.ts")],
    docs: [],
    links: [],
    flags: [],
  } as unknown as Review;
  const at = (path: string) => ({ file: path });
  const tour = {
    steps: ["pay.ts", "log.ts"].map((f) => ({ title: f, at: at(f), text: "" })),
  } as unknown as Tour;
  const pre = {
    steps: [{ title: "x", at: at("pay.ts"), text: "", call: "?" }],
  } as unknown as Tour;
  const steps = fromTour(tour, review, [], units(review, []), pre, [
    { file: "log.ts", hunk: 0 } as never,
  ]);
  expect(steps.map((s) => [s.title, s.call, s.doubt])).toEqual([
    ["pay.ts", "?", false],
    ["log.ts", undefined, true],
  ]);
});

test("a node the change reworded is one step, with the marks of its words before and after and of the code either line names; a tour's step on it too", () => {
  const doc = (paid: string) =>
    treeDoc(
      `# Orders\n\n\`\`\`tree\nOrders\n├── Paid → ${paid} (src/pay.ts#pay)\n└── Sent → by post\n\`\`\`\n`
    )!;
  const review = {
    files: [file("src/pay.ts"), file("src/card.ts")],
    docs: [
      {
        path: "docs/orders.md",
        title: "Orders",
        status: "modified",
        attach: [],
        ...docDiff(doc("by card"), doc("by card or by phone")),
      },
    ],
    links: [],
    flags: [],
  } as unknown as Review;
  const v = docView(review, review.docs[0]!);
  const [was, now] = ["-", "+"].map((d) =>
    v.m.order.find((id) => v.m.byId.get(id)!.diff === d)!
  ) as [string, string];
  const link = (path: string, node: string) => ({
    file: path,
    hunk: 0,
    doc: "docs/orders.md",
    node,
    ref: path,
    by: "path" as const,
  });
  // The code its line before named, and the code both name
  review.links = [
    link("src/card.ts", was),
    link("src/pay.ts", was),
    link("src/pay.ts", now),
  ];
  const views = [docView(review, review.docs[0]!)];
  const u = units(review, views);
  const all = [...u.node.values()].flat();
  expect(new Set(all).size).toBe(4);
  const auto = autoTour(review, views, u, new Map(), undefined, []);
  const own = fromTour(
    {
      steps: [
        {
          title: "How it's paid",
          text: "",
          at: { doc: "docs/orders.md", node: "Paid" },
        },
      ],
    } as unknown as Tour,
    review,
    views,
    u,
    undefined,
    []
  );
  for (const [step, ...more] of [auto, own]) {
    expect(more).toEqual([]);
    expect(step!.node).toBe(now);
    expect(new Set(step!.keys)).toEqual(new Set(all));
    expect(step!.items.map((x) => x.f.path)).toEqual([
      "src/pay.ts",
      "src/card.ts",
    ]);
  }
});

test("the step read is the same one in the walk made again: by what it is, else by its place, else where it was", () => {
  const step = (title: string, node?: string) =>
    ({ title, at: node ? { doc: "docs/a.md", node } : {} }) as never;
  const was = [step("Paid", "Paid"), step("Sent", "Sent"), step("The rest")];
  const now = [step("Kept", "Kept"), ...was];
  expect(was.map((s, i) => stayedOn(now, s, i))).toEqual([1, 2, 3]);
  // A tour written meanwhile names it its own way
  const tour = [step("First, the post", "Sent"), step("Then the card", "Paid")];
  expect(was.map((s, i) => stayedOn(tour, s, i))).toEqual([1, 0, 2]);
  // Two of one name and place are two steps, each the same wherever it is
  const twice = [step("Look"), step("Look")];
  expect(turnOf(twice, 0)).not.toBe(turnOf(twice, 1));
  expect(turnOf([step("Kept", "Kept"), ...twice], 2)).toBe(turnOf(twice, 1));
});

test("since your last check: a step you had done or read is out, one with some of it old holds the rest; the step read gives way to the nearest", () => {
  const item = (path: string) => ({ key: path, f: { path }, i: 0 }) as never;
  const u = { change: new Map(["a", "b", "c"].map((k) => [k, k])) } as never;
  const step = (title: string, keys: string[], more = {}) =>
    ({
      title,
      text: "",
      at: { file: title },
      keys,
      items: keys.map(item),
      ...more,
    }) as never;
  const all = [
    step("read", []),
    step("done", ["a"]),
    step("some", ["a", "b"]),
    step("rest", ["a", "c"], {
      items: [],
      folds: [
        {
          title: "Tests",
          items: [item("a")],
          keys: ["a"],
          files: [{ path: "a" }],
        },
        {
          title: "Docs",
          items: [item("c")],
          keys: ["c"],
          files: [{ path: "c" }],
        },
      ],
    }),
  ] as Parameters<typeof stepsSince>[0];
  const now = stepsSince(
    all,
    { old: new Set(["a"]), was: new Map() },
    u,
    (s) => s.title === "read"
  );
  expect(now.map((s) => [s.title, s.keys, s.items.length])).toEqual([
    ["some", ["b"], 1],
    ["rest", ["c"], 0],
  ]);
  expect(now[1]!.folds!.map((f) => f.title)).toEqual(["Docs"]);
  expect(stayedOn(now, all[1]!, 1, all)).toBe(0);
  expect(stayedOn(all, now[1]!, 1, now)).toBe(3);
});

test("an algorithm is one step, its cases in it, whichever a tour stops at; what the tour says of the others is read there", () => {
  const doc = (cases: string[]) =>
    treeDoc(
      `# Till\n\n\`\`\`tree\nTill → counted at noon\n├── counted → once → src/till.ts#count\n${cases.map((c) => `│   ├── ${c}`).join("\n")}\n│   └── short → asked\n└── notes → by face${cases.length > 1 ? ", all" : ""}\n\`\`\`\n`
    )!;
  const review = {
    target: { kind: "branch", name: "x" },
    repos: [],
    files: [file("src/till.ts")],
    docs: [
      {
        path: "docs/till.md",
        title: "Till",
        status: "modified",
        attach: [],
        ...docDiff(
          doc(["bent → weighed"]),
          doc(["bent → tossed", "torn → taped"])
        ),
      },
    ],
    links: [
      {
        file: "src/till.ts",
        hunk: 0,
        doc: "docs/till.md",
        node: "0.0",
        ref: "src/till.ts#count",
        by: "symbol",
        lines: { side: "+", first: 1, last: 40 },
      },
    ],
    flags: [],
  } as unknown as Review;
  const views = review.docs.map((d) => docView(review, d));
  const u = units(review, views);
  const names = (s: { cases?: readonly string[] }) =>
    s.cases?.map((id) => views[0]!.m.names.get(id));
  const auto = autoTour(review, views, u, new Map(), undefined, []);
  expect(auto.map((s) => [s.title, names(s)])).toEqual([
    ["counted", ["bent", "torn", "short"]],
    ["notes", undefined],
  ]);
  // Its code once, and the words of the two cases the change has
  expect(auto[0]!.items.map((x) => x.f.path)).toEqual(["src/till.ts"]);
  expect(auto[0]!.keys).toHaveLength(4);
  const stop = (node: string) => ({
    title: `On ${node}`,
    text: `Why ${node}.`,
    at: { doc: "docs/till.md", node },
  });
  const tour = fromTour(
    { steps: [stop("torn"), stop("notes"), stop("bent")] } as unknown as Tour,
    review,
    views,
    u,
    undefined,
    []
  );
  expect(tour.map((s) => [s.title, s.keys.length, s.more])).toEqual([
    ["On torn", 4, [{ title: "On bent", text: "Why bent." }]],
    ["On notes", 2, undefined],
  ]);
});
