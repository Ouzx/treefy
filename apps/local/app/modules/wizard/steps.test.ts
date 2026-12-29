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
const {
  autoTour,
  fromTour,
  placesOf,
  readUnder,
  shownIn,
  stayedOn,
  stepOf,
  stepsSince,
  turnOf,
} = await import("./steps");
const { walkOf } = await import("./walk");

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

test("a node that got another name is one step too, found by a tour and a pre-review written before by the name it had", () => {
  const doc = (paid: string) =>
    treeDoc(
      `# Orders\n\n\`\`\`tree\nLegend: ① must read\nOrders\n├── ${paid} → the till\n└── Sent → by post\n\`\`\`\n`
    )!;
  const review = {
    files: [],
    docs: [
      {
        path: "docs/orders.md",
        title: "Orders",
        status: "modified",
        attach: [],
        ...docDiff(doc("① From PAID"), doc("From state#PAID")),
      },
    ],
    links: [],
    flags: [],
  } as unknown as Review;
  const views = [docView(review, review.docs[0]!)];
  const u = units(review, views);
  const say = (more = {}) =>
    ({
      steps: [
        {
          title: "Once it's paid",
          text: "",
          at: { doc: "docs/orders.md", node: "From PAID" },
          ...more,
        },
      ],
    }) as unknown as Tour;
  const pre = say({ call: "✗" });
  const auto = autoTour(review, views, u, new Map(), pre, []);
  const own = fromTour(say(), review, views, u, pre, []);
  for (const [step, ...more] of [auto, own]) {
    expect(more).toEqual([]);
    expect(step).toMatchObject({ node: "0.1", call: "✗", must: true });
    expect(new Set(step!.keys)).toEqual(new Set(u.all));
  }
  expect(auto[0]!.title).toBe("From state#PAID");
  expect(own[0]!.title).toBe("Once it's paid");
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
    step("rest", ["a", "c", "d"], {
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
        // It has nodes in place of changes
        { title: "Only chips changed", items: [], keys: ["d"], files: [] },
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
    ["rest", ["c", "d"], 0],
  ]);
  expect(now[1]!.folds!.map((f) => f.title)).toEqual([
    "Docs",
    "Only chips changed",
  ]);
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

test("a node of the whole tree goes to its own step, else to the one with its code, else with what's under it; none, it says so", () => {
  const v = { doc: { path: "docs/a.md" } };
  const one = (id: string, own: string[], kids: unknown[] = []) =>
    ({
      own,
      kids,
      touched: true,
      pairs: [{ now: { v, id } }],
    }) as unknown as Parameters<typeof stepOf>[1];
  const step = (keys: string[], more = {}) =>
    ({ keys, items: [], ...more }) as never;
  const steps = [
    step(["c:b"]),
    step(["c:a"]),
    step(["c:b"], { v, node: "0.1" }),
    step([], { v, parts: [{ node: "0.2", items: [], cases: ["0.2.0"] }] }),
    step([], { v, node: "0.6", cases: ["0.6.1"] }),
  ];
  expect(stepOf(steps, one("0.1", ["c:b"]))).toBe(2);
  expect(stepOf(steps, one("0.2", []))).toBe(3);
  expect(stepOf(steps, one("0.3", ["c:a"], [one("0.3.0", ["c:b"])]))).toBe(1);
  expect(stepOf(steps, one("0.4", [], [one("0.4.0", ["c:b"])]))).toBe(0);
  expect(stepOf(steps, one("0.5", []))).toBe(-1);
  // A case of an algorithm, to that one's step
  expect(stepOf(steps, one("0.2.0", []))).toBe(3);
  expect(stepOf(steps, one("0.6.1", []))).toBe(4);
});

test("a node whose change another reads says which, in another step or its own; one the walk leaves out, nothing", () => {
  const walk = (must: string, notes = "") => {
    const tree = (words: string) =>
      treeDoc(
        `# Till\n\n\`\`\`tree\n${must && "Legend: ① must read\n"}Till\n├── ${must}coins → ${words} (src/count.ts, src/tin.ts)\n└── ${notes}notes → ${words} (src/count.ts)\n\`\`\`\n`
      )!;
    const review = {
      files: [file("src/count.ts"), file("src/tin.ts")],
      docs: [
        {
          path: "docs/till.md",
          title: "The till",
          status: "modified",
          attach: [],
          ...docDiff(tree("weighed"), tree("measured")),
        },
      ],
      links: [],
      flags: [],
    } as unknown as Review;
    const { names, byId } = docView(review, review.docs[0]!).m;
    const id = (name: string) =>
      [...names].find(([i, n]) => n === name && byId.get(i)!.diff !== "-")![0];
    review.links = [
      ["coins", "src/count.ts"],
      ["coins", "src/tin.ts"],
      ["notes", "src/count.ts"],
    ].map(([name, path]) => ({
      file: path!,
      hunk: 0,
      doc: "docs/till.md",
      node: id(name!),
      ref: path!,
      by: "path" as const,
    }));
    const v = docView(review, review.docs[0]!);
    const u = units(review, [v]);
    const steps = walkOf({
      auto: autoTour(review, [v], u, new Map(), null, []),
      needless: new Map(),
      excused: new Map(),
      keyOf: (x) => u.change.get(x.key),
    });
    const items = (node: string) =>
      steps
        .flatMap((s) => s.parts ?? [{ node: s.node, items: s.items }])
        .find((p) => p.node === node)!.items;
    const under = (name: string, places = placesOf(steps)) =>
      readUnder(review, v, id(name), items(id(name)), places).map((x) => [
        x.step,
        x.name,
        x.key.split("\0")[0],
      ]);
    const shown = (name: string) =>
      shownIn(review, v, id(name), items(id(name))).map((x) => x.f.path);
    return { titles: steps.map((s) => s.title), under, shown };
  };
  // A must-read change is a step of its own, and any node that names it
  const apart = walk("① ");
  expect(apart.titles).toEqual(["coins", "notes"]);
  expect(apart.under("notes")).toEqual([[0, "coins", "src/count.ts"]]);
  expect(apart.under("coins")).toEqual([]);
  expect(apart.under("notes", new Map())).toEqual([]);
  // One that's must-read itself shows them where it stands too: there's always something to judge it by
  expect(apart.shown("notes")).toEqual([]);
  expect(walk("① ", "① ").shown("notes")).toEqual(["src/count.ts"]);
  expect(walk("① ", "① ").shown("coins")).toEqual([
    "src/count.ts",
    "src/tin.ts",
  ]);
  // Else a flow is one step, its nodes by their names in it
  const one = walk("");
  expect(one.titles).toEqual(["The till"]);
  expect(one.under("notes")).toEqual([[0, "coins", "src/count.ts"]]);
});
