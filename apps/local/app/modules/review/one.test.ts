import { docDiff, treeDoc } from "@treefy/core";
import type { Attach, Catalog, Flow, Link, Review } from "@treefy/core";
import { cost } from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import { docView } from "../../shared/derive";
import { units } from "../../shared/marks";
import type { TourStep } from "../../types";

// The store, which the changes read, sets the page's theme on the document: a stand-in for the browser's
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
  beside,
  covers,
  itemsOf,
  joined,
  LOOSE,
  marksOf,
  movedOf,
  oneTree,
  pageOf,
  placeOf,
  rowsOf,
  sameIn,
  shows,
  stretches,
  wayRead,
} = await import("./one");
const { linesOf, prose, refsOf, renamed } = await import("./prose");
const { movedIn, remember } = await import("./since");
type One = ReturnType<typeof oneTree>["root"];

const doc = (title: string, lines: string, more = "") =>
  `# ${title}\n\n\`\`\`tree\n${lines}\n\`\`\`\n${more}`;
const INDEX = doc(
  "shop",
  [
    "Legend: ① must read",
    "shop: sells tea",
    "├── ① Orders → [[docs/orders]]",
    "├── Stock → [[docs/stock]]",
    "├── Staff → [[docs/staff]]",
    "└── Rent",
  ].join("\n")
);
const STAFF = doc("Staff", "Staff: who works when\n├── Mornings\n└── Nights");
const STOCK = doc("Stock", "Stock\n└── Counted → once a week");
const ORDERS = [
  doc(
    "Orders",
    [
      "Orders: from the basket to the door",
      "├── Paid → by card (src/pay.ts#pay)",
      "├── Packed → in a box → src/pack.ts",
      "├── Sent → by post",
      "└── Late → a refund",
    ].join("\n")
  ),
  doc(
    "Orders",
    [
      "Orders: from the basket to the door",
      "├── Paid → by card or by phone (src/pay.ts#pay)",
      "├── Packed → in a box → src/pack.ts",
      "├── Sent → by post",
      "└── Kept → for a week",
      "    └── Late → a refund, less the post",
    ].join("\n")
  ),
] as const;

const at = (path: string, node: string): Attach => ({ doc: path, node });
const flow = (path: string, text: string, attach: Attach[] = []): Flow => {
  const td = treeDoc(text)!;
  return { path, title: td.title, tree: td.tree, attach, variants: [] };
};
const catalog: Catalog = {
  root: "docs/index.md",
  roots: ["docs/index.md"],
  variants: [],
  flows: [
    flow("docs/index.md", INDEX, [
      at("docs/orders.md", "0.0"),
      at("docs/stock.md", "0.1"),
      at("docs/staff.md", "0.2"),
    ]),
    flow("docs/orders.md", ORDERS[1]),
    flow("docs/stock.md", STOCK),
    flow("docs/staff.md", STAFF),
  ],
};
const file = (path: string, lines = ["-a", "+b"]) => ({
  path,
  status: "modified" as const,
  hunks: [{ old: 1, oldLines: 1, new: 1, newLines: 1, context: "", lines }],
});
const review: Review = {
  target: { kind: "branch", name: "x" },
  repos: [],
  docs: [
    {
      path: "docs/orders.md",
      title: "Orders",
      status: "modified",
      attach: [],
      ...docDiff(treeDoc(ORDERS[0]), treeDoc(ORDERS[1])),
    },
  ],
  files: [
    file("src/pay.ts"),
    file("src/pack.ts"),
    file("src/log.ts"),
    file("src/pay.test.ts"),
  ],
  links: [],
  flags: [],
  needless: [{ file: "src/pay.test.ts", hunks: [0], why: "tests" }],
};
const names = new Map(
  docView(review, review.docs[0]!).m.order.map((id) => {
    const { names, byId } = docView(review, review.docs[0]!).m;
    return [`${byId.get(id)!.diff ?? " "}${names.get(id)}`, id] as const;
  })
);
const link = (path: string, name: `${" " | "+" | "-"}${string}`): Link => ({
  file: path,
  hunk: 0,
  doc: "docs/orders.md",
  node: names.get(name)!,
  ref: path,
  by: "path",
});
review.links = [
  link("src/pay.ts", "-Paid"),
  link("src/pay.ts", "+Paid"),
  link("src/pack.ts", " Packed"),
];
const views = review.docs.map((d) => docView(review, d));
const u = units(review, views);
const tree = oneTree(catalog, review, views, u, new Map(), "shop");
const drawn = (folds = new Map<string, boolean>(), all = false) =>
  rowsOf(tree.root, folds, all).map(
    (r) =>
      `${"  ".repeat(r.depth)}${"same" in r ? `${r.same.length} untouched` : r.one.name}`
  );
const named = (name: string) => tree.walk.find((o) => o.name === name)!;

describe("oneTree: every doc in the root tree's place for it", () => {
  test("what the change touches unfolded, the rest folded, two or more in a row to one line; Everything else last", () => {
    expect(drawn()).toEqual([
      "shop",
      "  Orders",
      "    Paid",
      "    Packed",
      "    Sent",
      "    Kept",
      "      Late",
      "  3 untouched",
      "  Everything else",
      "    Code no node explains",
      "    Tests",
    ]);
  });

  test("a fold by hand, a line of untouched nodes opened, and all of it", () => {
    expect(drawn(new Map([["docs/orders.md#", false]])).slice(1, 3)).toEqual([
      "  Orders",
      "  3 untouched",
    ]);
    const { key } = rowsOf(tree.root, new Map(), false).find(
      (r) => "same" in r
    )!;
    expect(drawn(new Map([[key, true]])).slice(7, 10)).toEqual([
      "  Stock",
      "  Staff",
      "  Rent",
    ]);
    expect(drawn(new Map(), true)).toContain("    Mornings");
  });

  test("a node the change leaves alone is found and shown, its doc read only then", () => {
    const o = tree.at("docs/staff.md", "0.1")!;
    expect(o.name).toBe("Nights");
    expect(drawn(new Map(shows(o).map((k) => [k, true])))).toContain(
      "    Nights"
    );
  });

  test("a reworded node is one row, moved or not, its line before with it; an added one is new", () => {
    const facts = (name: string) => {
      const o = named(name);
      return [o.kind, !!o.pairs[0]!.was, o.from];
    };
    expect(facts("Paid")).toEqual(["chg", true, undefined]);
    expect(facts("Late")).toEqual(["chg", true, "Orders"]);
    expect(facts("Kept")).toEqual(["add", false, undefined]);
    expect(facts("Packed")).toEqual(["code", false, undefined]);
  });

  test("must read sits on the node that sets it alone", () => {
    const musts = (o: One): string[] => [
      ...(o.must ? [o.name] : []),
      ...o.kids.flatMap(musts),
    ];
    expect(musts(tree.root)).toEqual(["Orders"]);
  });

  test("a doc's node, the doc whole and the node that opens it are one; a place goes there and back", () => {
    const o = tree.at("docs/orders.md")!;
    expect(tree.at("docs/orders.md", "0")).toBe(o);
    expect(tree.at("docs/index.md", "0.0")).toBe(o);
    const rest = tree.at(LOOSE)!;
    for (const x of [o, tree.root, rest, ...rest.kids]) {
      const { doc, node } = placeOf(x);
      expect(tree.at(doc!, node)).toBe(x);
    }
  });

  test("each change is read under the first node that explains it, else in its group of Everything else", () => {
    const home = (path: string) => tree.home(`${path}\u00000`)?.name;
    expect(
      ["src/pay.ts", "src/pack.ts", "src/log.ts", "src/pay.test.ts"].map(home)
    ).toEqual(["Paid", "Packed", "Code no node explains", "Tests"]);
    expect(itemsOf(named("Paid"), review).map((x) => x.f.path)).toEqual([
      "src/pay.ts",
    ]);
  });

  test("a check marks what's shown with the row picked: the node; folded, or a heading, all under it", () => {
    const kept = named("Kept");
    expect(covers(kept, false)).toEqual([kept]);
    expect(covers(kept, true).map((o) => o.name)).toEqual(["Kept", "Late"]);
    expect(new Set(marksOf(covers(tree.root, false)))).toEqual(new Set(u.all));
  });

  test("your agent's calls each have a row, on what the change leaves alone too: a node, a whole doc; the rest on the tree's first", () => {
    const call = (title: string, at: TourStep["at"]): TourStep => ({
      call: "✗",
      title,
      text: "",
      at,
    });
    const steps = [
      call("nights", { doc: "docs/staff.md", node: "Nights" }),
      call("stock", { doc: "docs/stock.md" }),
      call("paid", { file: "src/pay.ts" }),
      call("elsewhere", { file: "src/till.ts" }),
      call("past it", { file: "src/pack.ts", lines: [40, 42] }),
      call("gone", { doc: "docs/staff.md", node: "Evenings" }),
    ];
    const t = oneTree(catalog, review, views, u, new Map(), "shop", steps);
    const said = (o: One) => o.said.map((c) => c.title);
    expect(said(t.root)).toEqual(["elsewhere", "past it", "gone"]);
    expect(said(t.at("docs/stock.md")!)).toEqual(["stock"]);
    const nights = t.at("docs/staff.md", "0.1")!;
    expect(said(nights)).toEqual(["nights"]);
    // Its row is there with nothing unfolded by hand, and W and S stop at it
    const rows = rowsOf(t.root, new Map(), false);
    expect(rows.some((r) => "one" in r && r.one === nights)).toBe(true);
    expect(t.walk).toContain(nights);
    // Nothing of it is there to check
    expect(marksOf(covers(nights, false))).toEqual([]);
    // One on code the change holds reads on the nodes that explain it (Tree.tsx), not here
    expect(t.walk.flatMap(said)).not.toContain("paid");
  });

  test("a change read again has each node by its name, wherever its agent moved it; one reworded or gone, none", () => {
    const later = ORDERS[1]
      .replace("├── Paid", "├── Picked → from the shelf\n├── Paid")
      .replace("Sent", "Posted");
    const again: Review = {
      ...review,
      docs: [
        {
          ...review.docs[0]!,
          ...docDiff(treeDoc(ORDERS[0]), treeDoc(later)),
        },
      ],
    };
    const made = (r: Review) => {
      const vs = r.docs.map((d) => docView(r, d));
      return oneTree(catalog, r, vs, units(r, vs), new Map(), "shop");
    };
    const [was, now] = [made(review), made(again)];
    const find = (t: typeof was, name: string) =>
      t.at("docs/orders.md")!.kids.find((k) => k.name === name)!;
    for (const name of ["Paid", "Packed", "Kept"]) {
      const to = sameIn(now, find(was, name).key);
      expect(to).toBe(find(now, name));
      expect(placeOf(to!)).not.toEqual(placeOf(find(was, name)));
    }
    expect(sameIn(now, was.at("docs/orders.md")!.key)).toBe(
      now.at("docs/orders.md")
    );
    expect(sameIn(now, was.at("docs/staff.md", "0.1")!.key)).toBe(
      now.at("docs/staff.md", "0.1")
    );
    expect(sameIn(now, find(was, "Sent").key)).toBeUndefined();
    // A group of Everything else, of no doc
    const code = tree.at(LOOSE, "Code no node explains")!;
    expect(sameIn(tree, code.key)).toBe(code);
  });

  test("a doc of 2,000 reworded nodes, each with its code, is a tree at once, and each node's lines before", async () => {
    const n = 2000;
    const many = (word: string) =>
      doc(
        "Many",
        [
          "Many",
          ...Array.from(
            { length: n },
            (_, i) => `├── part ${i} → ${word} ${i}`
          ),
          "└── end",
        ].join("\n")
      );
    const d = docDiff(treeDoc(many("does")), treeDoc(many("did")));
    const files = Array.from({ length: n }, (_, i) => file(`src/${i}.ts`));
    const at = (id: string, i: number): Link => ({
      ...link("src/pay.ts", "+Paid"),
      file: `src/${i}.ts`,
      doc: "docs/many.md",
      node: id,
    });
    const r: Review = {
      ...review,
      files,
      docs: [
        {
          path: "docs/many.md",
          title: "Many",
          status: "modified",
          attach: [],
          ...d,
        },
      ],
    };
    const { order, byId } = docView(r, r.docs[0]!).m;
    r.links = order.filter((id) => byId.get(id)!.diff === "+").map(at);
    const v = r.docs.map((x) => docView(r, x));
    const all = units(r, v);
    const cat = { ...catalog, roots: [], flows: [] };
    const took = await cost(() => {
      const t = oneTree(cat, r, v, all, new Map(), "shop");
      expect(t.walk).toHaveLength(n);
      for (const _ of t.walk) {
        joined(v[0]!);
      }
    });
    expect(took).toBeLessThan(2500);
  });

  test("with no tree docs at all, the change is the tree", () => {
    const bare = { ...review, docs: [], links: [] };
    const t = oneTree(
      { variants: [], flows: [] },
      bare,
      [],
      units(bare, []),
      new Map([["src/log.ts", "a log line"]]),
      "shop"
    );
    expect(rowsOf(t.root, new Map(), false).map((r) => r.key)).toEqual([
      "#",
      LOOSE,
      `${LOOSE}#Code no node explains`,
      `${LOOSE}#Needs no node, says your agent`,
      `${LOOSE}#Tests`,
    ]);
  });
});

describe("pageOf: all the change says and does, one node after another", () => {
  const u = units(review, views);
  const tree = oneTree(catalog, review, views, u, new Map(), "shop");
  const page = (
    folds = new Map<string, boolean>(),
    asked: string[] = [],
    shown: (path: string) => boolean = () => true
  ) =>
    pageOf(rowsOf(tree.root, folds, false), review, new Set(asked), (x) =>
      shown(x.f.path)
    );
  const said = (list: ReturnType<typeof page>) =>
    list.map(
      (p) =>
        `${p.bare ? "# " : ""}${p.o.name}${p.items.map((x) => ` ${x.f.path}`).join("")}`
    );

  test("in the tree's order: each node the change touches, a heading by its name; nothing it leaves alone, nor the project's own name", () => {
    expect(said(page())).toEqual([
      "# Orders",
      "Paid src/pay.ts",
      "Packed src/pack.ts",
      "Kept",
      "Late",
      "# Everything else",
      "Code no node explains src/log.ts",
      "Tests src/pay.test.ts",
    ]);
  });

  /** A workspace of two repos, a tree in each, the first's holding a flow in its middle. */
  test("a flow starts something new, the headings it's in said over it; a node is set apart in it, and one of a sentence reads on from the node it's under", () => {
    const text = (title: string, lines: string[], more = "") =>
      doc(title, lines.join("\n"), more);
    const says: Record<string, [string, string]> = {
      "docs/index.md": [
        text("all", [
          "all",
          "├── The repos",
          "│   ├── Api",
          "│   └── Web",
          "└── Rent",
        ]),
        text("all", [
          "all",
          "├── The repos",
          "│   ├── Api",
          "│   └── Web",
          "└── Rent → monthly",
        ]),
      ],
      "api/index.md": [
        text("Api", ["Api", "├── Sales", "│   └── Orders", "└── Logs"]),
        text("Api", [
          "Api",
          "├── Sales",
          "│   └── Orders",
          "└── Logs → a line each",
        ]),
      ],
      "api/orders.md": [
        text("Orders", ["Orders", "├── Status", "└── Sent"]),
        text("Orders", [
          "Orders",
          "├── Status → by hand",
          "│   ├── Any move → allowed",
          "│   └── Nothing moved → no word sent",
          "└── Sent → by post",
        ]),
      ],
      "web/index.md": [
        text("Web", ["Web", "└── Page"]),
        text("Web", ["Web", "└── Page → loads once"]),
      ],
    };
    const flows = Object.entries(says).map(([path, [, now]]) =>
      flow(
        path,
        now,
        path === "docs/index.md"
          ? [at("api/index.md", "0.0.0"), at("web/index.md", "0.0.1")]
          : path === "api/index.md"
            ? [at("api/orders.md", "0.0.0")]
            : []
      )
    );
    const all: Review = {
      ...review,
      files: [],
      links: [],
      needless: [],
      docs: flows.map((f) => ({
        path: f.path,
        title: f.title,
        status: "modified" as const,
        attach: f.attach,
        ...docDiff(treeDoc(says[f.path]![0]), treeDoc(says[f.path]![1])),
      })),
    };
    const views = all.docs.map((d) => docView(all, d));
    const tree = oneTree(
      { root: "docs/index.md", roots: ["docs/index.md"], variants: [], flows },
      all,
      views,
      units(all, views),
      new Map(),
      "all"
    );
    const read = pageOf(
      rowsOf(tree.root, new Map(), false),
      all,
      new Set(),
      () => true
    ).map(
      (p) =>
        `${p.level}: ${[...p.over, p.o].map((o) => o.name).join(" › ")}${p.bare ? " ·" : ""}`
    );
    expect(read).toEqual([
      "flow: The repos › Api › Sales › Orders ·",
      "node: Status",
      "short: Any move",
      "short: Nothing moved",
      "node: Sent",
      // The rest of the flow it hangs in, which says so
      "flow: Api › Logs",
      "flow: Web ·",
      "short: Page",
      "flow: Rent",
    ]);
  });

  test("what a row folds away is folded on the page too, and said how much", () => {
    const kept = tree.at("docs/orders.md", names.get("+Kept"))!;
    const at = page(new Map([[kept.key, false]]));
    expect(said(at)).not.toContain("Late");
    expect(at.find((p) => p.o === kept)?.away).toBe(1);
  });

  test("a node the change leaves alone is on it once it's picked", () => {
    const staff = tree.at("docs/staff.md")!;
    expect(said(page(new Map(), [staff.key]))).not.toContain("# Staff");
    // Its row, folded among other untouched ones, shows first
    expect(
      said(page(new Map(shows(staff).map((k) => [k, true])), [staff.key]))
    ).toContain("# Staff");
  });

  test("a change two nodes explain is read once, under the first; the other says where", () => {
    const both: Review = {
      ...review,
      links: [...review.links, link("src/pay.ts", "+Kept")],
    };
    const views = both.docs.map((d) => docView(both, d));
    const u = units(both, views);
    const tree = oneTree(catalog, both, views, u, new Map(), "shop");
    const at = pageOf(
      rowsOf(tree.root, new Map(), false),
      both,
      new Set(),
      () => true
    );
    const kept = at.find((p) => p.o.name === "Kept")!;
    expect(kept.items).toEqual([]);
    expect(kept.under.map((o) => o.name)).toEqual(["Paid"]);
  });

  test("what the filter hides of a node is counted, never the node itself", () => {
    const at = page(undefined, [], (path) => path !== "src/pack.ts");
    const packed = at.find((p) => p.o.name === "Packed")!;
    expect([packed.items.length, packed.off]).toEqual([0, 1]);
  });
});

describe("prose: what a node says, the change in it marked in place", () => {
  const read = (name: string) =>
    prose(linesOf(named(name)), () => undefined)
      .map((x) => x.html.trim())
      .join("");

  test("only the words that changed are marked, and the code it points at is left out", () => {
    expect(read("Paid")).toBe("<p>by card<ins> or by phone</ins></p>");
    expect(read("Late")).toBe("<p>a refund<ins>, less the post</ins></p>");
  });

  test("a new node's words are read plain: all of it is new", () => {
    expect(read("Kept")).toBe("<p>for a week</p>");
  });

  /** What each node of a doc says after a change of it, its words marked. */
  const said = (was: string, now: string) => {
    const [a, b] = [treeDoc(was)!, treeDoc(now)!];
    const d = {
      path: "docs/d.md",
      title: b.title,
      status: "modified" as const,
    };
    const r: Review = {
      ...review,
      files: [],
      docs: [{ ...d, attach: [], ...docDiff(a, b) }],
    };
    const views = r.docs.map((x) => docView(r, x));
    const cat = { ...catalog, roots: [], flows: [] };
    const all = oneTree(cat, r, views, units(r, views), new Map(), "d");
    return Object.fromEntries(
      all.walk.map((o) => [
        o.name,
        [
          prose(linesOf(o), () => undefined)
            .map((x) => x.html)
            .join("")
            .replaceAll(/<\/?p>/g, "")
            .replaceAll(/<button[^>]*>|<\/button>/g, "")
            .trim(),
          ...refsOf(o).flatMap((x) =>
            x.op === " " ? [] : [`${x.op}${x.symbol ?? x.path}`]
          ),
          ...(o.turned ? ["moved"] : []),
        ],
      ])
    );
  };
  const D = [
    "Legend: ① must read",
    "D: how it goes",
    "├── a → by post → src/a.ts#a",
    "│     it's kept → src/k.ts",
    "└── ① b → once",
  ].join("\n");

  test("a must-read marker taken off or put on is said, as no word of the node says it", () => {
    expect(said(doc("D", D), doc("D", D.replace("① b", "b")))).toEqual({
      b: ["<del>① must read</del>\nonce"],
    });
    expect(said(doc("D", D), doc("D", D.replace("── a", "── ① a")))).toEqual({
      a: ["<ins>① must read</ins>\nby post\nit's kept".replace("'", "&#39;")],
    });
  });

  test("other code named by a node is said, its line's and a note's", () => {
    const says = "by post\nit&#39;s kept";
    expect(said(doc("D", D), doc("D", D.replace("a.ts#a", "b.ts#b")))).toEqual({
      a: [says, "-a", "+b"],
    });
    expect(said(doc("D", D), doc("D", D.replace("k.ts", "l.ts")))).toEqual({
      a: [says, "-src/k.ts", "+src/l.ts"],
    });
  });

  test("a note the change leaves alone isn't new because its node's line is", () => {
    expect(said(doc("D", D), doc("D", D.replace("post", "mail")))).toEqual({
      a: ["by <del>post</del><ins>mail</ins>\nit&#39;s kept"],
    });
  });

  test("a node moved among the ones beside it says so", () => {
    const lines = D.split("\n");
    const turned = [
      ...lines.slice(0, 2),
      "├── ① b → once",
      "└── a → by post → src/a.ts#a",
      "      it's kept → src/k.ts",
    ].join("\n");
    expect(Object.values(said(doc("D", D), doc("D", turned))).flat()).toContain(
      "moved"
    );
    // With a chip in it too, and a word more
    const chip = turned.replace("① b → once", "① state#b → once or twice");
    expect(said(doc("D", D), doc("D", chip))["state#b"]).toEqual([
      "once<ins> or twice</ins>",
      "moved",
    ]);
  });

  test("a node moved says from where, by any of its ids, for a page that draws it by itself", () => {
    const tree = (a: string, b: string) =>
      doc("D", `D\n├── a\n${a}└── state#b\n${b}`);
    const v = docView(review, {
      ...review.docs[0]!,
      ...docDiff(
        treeDoc(tree("│   └── late → a refund\n", "").replace("state#", "")),
        treeDoc(tree("", "    └── late → a refund"))
      ),
    });
    const ids = v.m.order.filter((id) => v.m.names.get(id) === "late");
    expect(ids).toHaveLength(2);
    expect(ids.map((id) => movedOf(v, id))).toEqual([
      { from: "a" },
      { from: "a" },
    ]);
    expect(movedOf(v, "0")).toEqual({});
  });

  test("both sections under one heading are read, and one no node holds with the first node", () => {
    const more = (a: string, b: string, c: string) =>
      doc("D", D, `\n## a\n\n${a}\n\n## a\n\n${b}\n\n## Else\n\n${c}\n`);
    expect(
      said(
        more("It rains", "It snows", "Off"),
        more("It pours", "It snows", "On")
      )
    ).toEqual({
      D: ["how it goes\n<strong>Else</strong>\n<del>Off</del>\n<ins>On</ins>"],
      a: [
        "by post\nit&#39;s kept\n<del>It rains</del>\n<ins>It pours</ins>\nIt snows",
      ],
    });
  });

  test("a doc's new title and legend are words of its first node, no heading over it", () => {
    expect(
      said(
        doc("Tea time", D),
        doc("Tea times", D.replace("must read", "worth a look"))
      )
    ).toEqual({
      D: [
        "how it goes\nTitle: Tea <del>time</del><ins>times</ins>\nLegend: ① <del>must read</del><ins>worth a look</ins>",
      ],
    });
  });
});

describe("stretches: the rows laid out as they come near the view", () => {
  const flows = (n: number, each: number) =>
    doc(
      "shop",
      [
        "shop",
        ...Array.from({ length: n }, (_, i) => [
          `├── flow ${i}`,
          ...Array.from({ length: each }, (_, k) => `│   ├── step ${i}-${k}`),
        ]).flat(),
        "└── the end",
      ].join("\n")
    );
  const treeOf = (text: string) =>
    oneTree(
      {
        root: "docs/index.md",
        roots: ["docs/index.md"],
        variants: [],
        flows: [flow("docs/index.md", text)],
      },
      { ...review, docs: [], files: [], links: [] },
      [],
      units({ ...review, docs: [], files: [], links: [] }, []),
      new Map(),
      "shop"
    );
  const keys = (rows: ReturnType<typeof rowsOf>) =>
    stretches(rows).map((x) => x.map((r) => r.key).join(","));

  test("each row once and in order, the root by itself, the others from an open node on", () => {
    const rows = rowsOf(treeOf(flows(6, 40)).root, new Map(), true);
    const all = stretches(rows);
    expect(all.flat()).toEqual(rows);
    expect(all.map((x) => x.length)).toEqual([1, 41, 41, 41, 41, 41, 42]);
    // Short flows share one, and a tree with nothing under its root has no other
    expect(
      stretches(rowsOf(treeOf(flows(6, 9)).root, new Map(), true)).map(
        (x) => x.length
      )
    ).toEqual([1, 30, 31]);
    expect(keys(rows.slice(0, 1))).toHaveLength(1);
  });

  test("a flow folded or unfolded leaves the others' as they are, so their rows aren't drawn again", () => {
    const { root } = treeOf(flows(6, 40));
    const before = keys(rowsOf(root, new Map(), true));
    const shut = keys(
      rowsOf(root, new Map([[root.kids[2]!.key, false]]), true)
    );
    expect(before.filter((x) => !shut.includes(x))).toHaveLength(2);
    // A node with nothing under it is never open: its row is the same with all unfolded
    expect(
      rowsOf(root, new Map(), true).filter(
        (r) => "one" in r && r.open && !r.one.kids.length
      )
    ).toEqual([]);
  });
});

describe("an algorithm: its function's node and its cases, one thing to read (ADR-164)", () => {
  const [before, after] = [
    [
      "a coin bent → weighed",
      "a note torn → nothing",
      "a cheque → kept",
      "> unsigned → sent back",
    ],
    [
      "a coin bent → weighed",
      "a note torn → taped",
      "> twice → glued",
      "a button → the cat's",
      "a cheque → kept",
      "> unsigned → signed here",
    ],
  ].map((cases) =>
    doc(
      "Till",
      [
        "Till: counted at noon",
        "├── counted → once → src/till.ts#count",
        ...cases.map((c) =>
          c.replace(/^(> )?/, (under) => (under ? "│   │   └── " : "│   ├── "))
        ),
        "│   └── short → asked → src/people.ts#ask",
        "└── notes → by face",
      ].join("\n")
    )
  ) as [string, string];
  const r: Review = {
    ...review,
    files: [file("src/till.ts"), file("src/people.ts")],
    docs: [
      {
        path: "docs/till.md",
        title: "Till",
        status: "modified",
        attach: [],
        ...docDiff(treeDoc(before), treeDoc(after)),
      },
    ],
    links: ["till.ts#count", "people.ts#ask"].map((ref, i) => ({
      file: `src/${ref.split("#")[0]}`,
      hunk: 0,
      doc: "docs/till.md",
      node: i ? "0.0.5" : "0.0",
      ref: `src/${ref}`,
      by: "symbol" as const,
      lines: { side: "+" as const, first: 1, last: 40 },
    })),
    needless: [],
  };
  const views = r.docs.map((d) => docView(r, d));
  const tree = oneTree(
    { ...catalog, root: undefined, roots: [], flows: [] },
    r,
    views,
    units(r, views),
    new Map(),
    "till"
  );
  const rows = (folds = new Map<string, boolean>()) =>
    pageOf(rowsOf(tree.root, folds, false), r, new Set(), () => true).map(
      (p) => [
        p.o.name,
        p.cases.map((c) => `${c.o.name}${c.o.touched ? "" : " ·"}`).join(", "),
        p.items.map((x) => x.f.path).join(","),
      ]
    );
  const counted = tree.walk.find((o) => o.name === "counted")!;

  test("the cases are read with it, one the change leaves alone too, and none by itself, nor as a heading of what comes after; one that names other code is", () => {
    expect(rows()).toEqual([
      [
        "counted",
        "a coin bent ·, a note torn, twice, a button, a cheque, unsigned",
        "src/till.ts",
      ],
      ["short", "", "src/people.ts"],
    ]);
  });

  test("a check of it is of its cases too, one of a case that case's alone; folded in the tree, it's a node with some folded away", () => {
    expect(covers(counted, false).map((o) => o.name)).toEqual([
      "counted",
      "a note torn",
      "twice",
      "a button",
      "unsigned",
    ]);
    const torn = tree.walk.find((o) => o.name === "a note torn")!;
    expect(covers(torn, false)).toEqual([torn]);
    // A case folded in the tree says what's folded under it
    const [algo] = pageOf(
      rowsOf(tree.root, new Map([[torn.key, false]]), false),
      r,
      new Set(),
      () => true
    );
    expect(algo!.cases.map((c) => [c.o.name, c.away])).toEqual([
      ["a coin bent", undefined],
      ["a note torn", 1],
      ["a button", undefined],
      ["a cheque", undefined],
      ["unsigned", undefined],
    ]);
    expect(rows(new Map([[counted.key, false]]))).toEqual([
      ["counted", "", "src/till.ts"],
    ]);
  });
});

describe("an algorithm among the nodes around it (ADR-164)", () => {
  const lines = (words: string) =>
    doc(
      "Till",
      [
        "Till: counted at noon",
        `├── the drawer → ${words} → src/till.ts#count`,
        "└── counted → once → src/till.ts#count",
        `    ├── a coin → ${words}`,
        `    ├── asked → ${words} → src/people.ts#ask`,
        "    ├── a stamp → no money",
        `    └── a note → ${words}`,
      ].join("\n")
    );
  const [before, after] = [lines("weighed"), lines("measured")];
  const r: Review = {
    ...review,
    files: [
      file("src/people.ts"),
      {
        ...file("src/till.ts"),
        hunks: [1, 50].map((at) => ({
          ...file("src/till.ts", ["-a", `+b${at}`]).hunks[0]!,
          new: at,
        })),
      },
    ],
    docs: [
      {
        path: "docs/till.md",
        title: "Till",
        status: "modified",
        attach: [],
        ...docDiff(treeDoc(before), treeDoc(after)),
      },
    ],
    links: [],
    needless: [],
  };
  const { names: named, byId } = docView(r, r.docs[0]!).m;
  const id = (name: string) =>
    [...named].find(([i, n]) => n === name && byId.get(i)!.diff !== "-")![0];
  r.links = [
    ["the drawer", "src/till.ts", 0] as const,
    ["counted", "src/till.ts", 0] as const,
    ["counted", "src/till.ts", 1] as const,
    ["asked", "src/people.ts", 0] as const,
  ].map(([name, path, hunk]) => ({
    file: path,
    hunk,
    doc: "docs/till.md",
    node: id(name),
    ref: `${path}#${name === "asked" ? "ask" : "count"}`,
    by: "symbol" as const,
    lines: { side: "+" as const, first: 1, last: 60 },
  }));
  const views = r.docs.map((d) => docView(r, d));
  const tree = oneTree(
    { ...catalog, root: undefined, roots: [], flows: [] },
    r,
    views,
    units(r, views),
    new Map(),
    "till"
  );
  const page = pageOf(
    rowsOf(tree.root, new Map(), false),
    r,
    new Set(),
    () => true
  );
  const at = (name: string) => tree.at("docs/till.md", id(name))!;

  test("its code is there whole, a change read under a node before it too, though it's picked and counted there", () => {
    expect(
      page.map((p) => [
        p.o.name,
        p.items.map((x) => x.i),
        p.code.map((x) => x.i),
        p.under.length,
      ])
    ).toEqual([
      ["the drawer", [0], [0], 0],
      ["counted", [1], [0, 1], 0],
      ["asked", [0], [0], 0],
    ]);
  });

  test("S goes through the change as the page reads it, its cases before what else is under its function; so the page never goes back up", () => {
    const names = (list: readonly One[]) => list.map((o) => o.name);
    expect(names(tree.order)).toEqual([
      "the drawer",
      "counted",
      "a coin",
      "a note",
      "asked",
    ]);
    // The tree's own way is the tree's
    expect(names(tree.walk)).toEqual([
      "the drawer",
      "counted",
      "a coin",
      "asked",
      "a note",
    ]);
    // From a case the change leaves alone, too
    const from = (down: boolean) =>
      beside(tree.order, at("a stamp"), down, wayRead)?.name;
    expect([from(false), from(true)]).toEqual(["a coin", "a note"]);
  });
});

describe("since your last check: what's new to you, as the tree and the page have it", () => {
  /** The review of the shop's orders once its doc says `now`, and what your check of all of it remembers. */
  const at = (now: string, files = review.files) => {
    const r: Review = {
      ...review,
      files,
      docs: [
        {
          ...review.docs[0]!,
          ...docDiff(treeDoc(ORDERS[0]), treeDoc(now)),
        },
      ],
      links: [],
    };
    const views = r.docs.map((d) => docView(r, d));
    const id = (name: string) =>
      [...views[0]!.m.names].find(
        ([i, n]) => n === name && views[0]!.m.byId.get(i)!.diff !== "-"
      )![0];
    r.links = [
      { ...link("src/pay.ts", "+Paid"), node: id("Paid") },
      { ...link("src/pack.ts", " Packed"), node: id("Packed") },
    ];
    const all = r.docs.map((d) => docView(r, d));
    return { r, views: all, u: units(r, all) };
  };
  const before = at(ORDERS[1]);
  const marked = Object.fromEntries(
    before.u.all.map((k) => [
      k,
      {
        rev: "r1",
        at: "2026-12-01T10:00:00Z",
        ...remember(before.u, new Set())(k),
      },
    ])
  );
  const old = new Set(before.u.all);
  const since = (now: string, files?: Review["files"]) => {
    const { r, views, u } = at(now, files);
    const news = { old, was: movedIn(u, old, marked) };
    const tree = oneTree(catalog, r, views, u, new Map(), "shop", [], news);
    const mark = (k: string) => u.change.get(k) ?? "";
    return {
      tree,
      rows: rowsOf(tree.root, new Map(), false).map((x) =>
        "same" in x ? `${x.same.length} untouched` : x.one.name
      ),
      page: pageOf(
        rowsOf(tree.root, new Map(), false),
        r,
        new Set(),
        () => true,
        (x) => news.old.has(mark(x.key))
      ).map((p) => `${p.o.name}${p.items.map((x) => ` ${x.f.path}`).join("")}`),
    };
  };
  const says = (o: One) =>
    prose(linesOf(o), () => undefined)
      .map((x) => x.html.trim())
      .join("");

  test("a node whose chips alone changed since says so, as no word of it does; one whose words are the same but not the code it names, that", () => {
    const first = (now: string) => since(now).tree.walk[0]!;
    const chip = first(ORDERS[1].replace("for a week", "for a state#week"));
    expect([chip.name, chip.kind, chip.since]).toEqual([
      "Kept",
      "chg",
      "chips",
    ]);
    expect(says(chip)).not.toMatch(/<(?:ins|del)>/);
    expect(chip.own).toHaveLength(1);
    const code = first(ORDERS[1].replace("pay.ts#pay)", "pay.ts#paid)"));
    expect([code.name, code.since]).toEqual(["Paid", "words"]);
    // A chip of another kind says another thing, and its words say which
    const role = ORDERS[1].replace("for a week", "for two weeks");
    expect(first(role).since).toBeUndefined();
  });

  test("a node reworded since says what moved in its words since you read them, not in all of the change", () => {
    const { tree, page, rows } = since(
      ORDERS[1].replace("for a week", "for two weeks")
    );
    expect(page).toEqual(["Orders", "Kept"]);
    expect(rows).toEqual([
      "shop",
      "Orders",
      "3 untouched",
      "Kept",
      "3 untouched",
    ]);
    const [kept] = tree.walk;
    // New to the change, and read already: changed, to you
    expect([kept!.name, kept!.kind]).toEqual(["Kept", "chg"]);
    expect(says(kept!)).toBe(
      "<p>for <del>a week</del><ins>two weeks</ins></p>"
    );
  });

  test("a node whose code alone moved since has its words as you left them", () => {
    const { tree, page } = since(
      ORDERS[1],
      review.files.map((f) =>
        f.path === "src/pay.ts" ? file(f.path, ["-a", "+b", "+c"]) : f
      )
    );
    expect(page).toEqual(["Orders", "Paid src/pay.ts"]);
    const [paid] = tree.walk;
    expect(paid!.kind).toBe("code");
    expect(says(paid!)).toBe("<p>by card or by phone</p>");
  });

  test("a node that's new since is whole, as is a file; what's old is on the page only where it's asked for", () => {
    const { page } = since(
      ORDERS[1].replace("└── Kept", "├── Lost → paid back\n└── Kept"),
      [...review.files, file("src/new.ts")]
    );
    expect(page).toEqual([
      "Orders",
      "Lost",
      "Everything else",
      "Code no node explains src/new.ts",
    ]);
  });

  test("a node the change took away says so still, though you read that it went", () => {
    const { r, views, u } = at(ORDERS[1].replace("├── Sent → by post\n", ""));
    const tree = oneTree(catalog, r, views, u, new Map(), "shop", [], {
      old: new Set(u.all),
      was: new Map(),
    });
    const { names, byId } = views[0]!.m;
    const [sent] = [...names].find(
      ([i, n]) => n === "Sent" && byId.get(i)!.diff === "-"
    )!;
    expect(tree.at("docs/orders.md", sent)!.kind).toBe("del");
  });

  test("nothing of it moved: nothing to read", () => {
    expect(since(ORDERS[1]).page).toEqual([]);
  });
});

describe("a node that got another name is one node", () => {
  const LEGEND = "Legend: ① must read";
  const SHOP = [
    doc(
      "Orders",
      [
        LEGEND,
        "Orders",
        "├── ① From DELIVERED → refused",
        "├── To the door",
        "│   ├── By van",
        "│   └── Late → a refund",
        "└── Kept a week",
      ].join("\n"),
      "\n## From DELIVERED\n\nIt's done.\n"
    ),
    doc(
      "Orders",
      [
        LEGEND,
        "Orders",
        "├── From state#DELIVERED → refused",
        "├── To the door or the shop",
        "│   ├── By van",
        "│   └── Late → half a refund",
        "└── Thrown away",
      ].join("\n"),
      "\n## From state#DELIVERED\n\nIt's done for good.\n"
    ),
  ] as const;
  const at = (after: string, before: string = SHOP[0]) => {
    const r: Review = {
      ...review,
      files: [],
      links: [],
      needless: [],
      docs: [
        {
          ...review.docs[0]!,
          ...docDiff(treeDoc(before), treeDoc(after)),
        },
      ],
    };
    const views = r.docs.map((d) => docView(r, d));
    return { r, views, u: units(r, views) };
  };
  const { r, views, u } = at(SHOP[1]);
  const v = views[0]!;
  const tree = oneTree(catalog, r, views, u, new Map(), "shop");
  const named = (name: string, t = tree) =>
    t.walk.find((o) => o.name === name)!;
  const idOf = (name: string, x = v) =>
    [...x.m.names].find(([, n]) => n === name)![0];
  const says = (o: One) =>
    prose(linesOf(o), () => undefined)
      .map((x) => x.html.trim())
      .join("");

  test("one row by its new name, changed, with the name it had; one replaced by another is two", () => {
    expect(tree.walk.map((o) => [o.kind, o.name, o.before])).toEqual([
      // Its words are the ones it had: a chip is how one is drawn
      ["chg", "From state#DELIVERED", undefined],
      ["chg", "To the door or the shop", "To the door"],
      ["chg", "Late", undefined],
      ["del", "Kept a week", undefined],
      ["add", "Thrown away", undefined],
    ]);
    // Those under it are where they were: under it
    expect(named("To the door or the shop").kids.map((k) => k.name)).toEqual([
      "By van",
      "Late",
    ]);
    expect(named("Late").from).toBeUndefined();
  });

  test("its title says what changed in its name, and its words the mark that went and its section's lines; under a title of another's, its words say its name too", () => {
    const o = named("To the door or the shop");
    expect(renamed(o.before!, o.name)).toBe(
      "To the door<ins> or the shop</ins>"
    );
    expect(renamed("By van", "Over the sea")).toBe(
      "<del>By van</del><ins>Over the sea</ins>"
    );
    expect(renamed("a <b>", "a <i>")).not.toMatch(/<[bi]>/);
    const said =
      "<p><del>① must read</del></p><p>refused</p><p>It&#39;s done<ins> for good</ins>.</p>";
    const it = named("From state#DELIVERED");
    expect(says(it)).toBe(said);
    expect(says({ ...o, before: undefined })).toBe(
      "<p>To the door<ins> or the shop</ins></p>"
    );
  });

  test("in its line and its section, a word made a chip isn't marked, whatever is beside it; code in a fence is, as written", () => {
    const fence = (code: string) => `\`\`\`sh\n${code}\n\`\`\`\n`;
    const of = (line: string, words: string) =>
      doc(
        "Orders",
        ["Orders", `├── ${line}`, "└── Rest"].join("\n"),
        `\n## Late\n\n${words}`
      );
    const { views: next } = at(
      of(
        "Late → state#ON_HOLD, then http#410",
        `New.\n\nIt was state#ON_HOLD.\n\nThen state#LOST.\n\n${fence("run PAID")}`
      ),
      of(
        "Late → ON_HOLD, then 409",
        `It was ON_HOLD.\n\nThen KEPT.\n\n${fence("run `PAID`")}`
      )
    );
    const now = next[0]!;
    const [was, is] = now.doc.pairs![0]!;
    const html = says({
      kind: "chg",
      pairs: [{ now: { v: now, id: is }, was: { v: now, id: was } }],
    } as unknown as One);
    const marked = [...html.matchAll(/<(ins|del)>(.*?)<\/\1>/g)]
      .map(([, , words]) => words!)
      .filter((w) => !w.endsWith("#"));
    expect(marked).toEqual(["409", "410", "New.", "KEPT", "LOST"]);
    expect(html.match(/data-v="ON_HOLD"/g)).toHaveLength(2);
    expect(html).toContain('<span class="l del">run `PAID`</span>');
  });

  test("one check marks it before and after, must-read where either is; a place, a call or a note by the old name finds it", () => {
    const o = named("From state#DELIVERED");
    expect(o.own).toHaveLength(2);
    expect(o.must).toBe(true);
    expect(o.own.every((k) => u.must.has(k))).toBe(true);
    expect(tree.at("docs/orders.md", idOf("From DELIVERED"))).toBe(o);
    const call: TourStep = {
      call: "✗",
      title: "late",
      text: "",
      at: { doc: "docs/orders.md", node: "To the door" },
    };
    const t = oneTree(catalog, r, views, u, new Map(), "shop", [call]);
    expect(named("To the door or the shop", t).said).toEqual([call]);
  });

  test("the change read again as it gets its name: the node you were at is it", () => {
    const was = at(SHOP[0].replace("To the door", "To the door → by ten"));
    const old = oneTree(catalog, was.r, was.views, was.u, new Map(), "shop");
    expect(sameIn(tree, named("To the door", old).key)).toBe(
      named("To the door or the shop")
    );
  });

  test("since your last check: one that got its name since says what moved in the words you read, and nothing you haven't read is as if you had", () => {
    const LATE = "└── Late → a refund";
    const first = at(SHOP[0].replace(LATE, `${LATE}, by post`));
    const marked = Object.fromEntries(
      first.u.all.map((k) => [
        k,
        {
          rev: "r1",
          at: "2026-12-01T10:00:00Z",
          ...remember(first.u, new Set())(k),
        },
      ])
    );
    const old = new Set(first.u.all);
    const since = (line: string) => {
      const next = at(SHOP[0].replace(LATE, line));
      const news = { old, was: movedIn(next.u, old, marked) };
      return oneTree(
        catalog,
        next.r,
        next.views,
        next.u,
        new Map(),
        "shop",
        [],
        news
      ).walk;
    };
    const [late, ...more] = since(
      "└── state#LATE → a refund, by post or by hand"
    );
    expect(more).toEqual([]);
    expect([late!.kind, late!.name]).toEqual(["chg", "state#LATE"]);
    expect(says(late!)).toBe("<p>a refund, by post<ins> or by hand</ins></p>");
    // Its line before is one you read; the line now is yours to read
    expect(late!.own).toHaveLength(1);
    // Another node in its place is new, all of it
    const [lost] = since("└── Lost → a refund, by post or by hand");
    expect([lost!.kind, says(lost!)]).toEqual([
      "add",
      "<p>a refund, by post or by hand</p>",
    ]);
  });
});

describe("nodes whose chips alone changed: as untouched in the tree, all of them one line of Everything else", () => {
  const WAS = doc(
    "Orders",
    [
      "Orders",
      "├── From PAID → packed (src/pay.ts#pay)",
      "├── Sent → by van",
      "├── Late → a refund",
      "└── Kept",
    ].join("\n"),
    "\n## Late\n\nIt is LATE.\n"
  );
  const NOW = WAS.replace("From PAID", "From state#PAID")
    .replace("Sent → by van", "event#Sent → by van")
    .replace("It is LATE", "It is state#LATE");
  const at = (now: string, links: string[] = []) => {
    const r: Review = {
      ...review,
      files: links.map((x) => file(x)),
      links: [],
      needless: [],
      docs: [{ ...review.docs[0]!, ...docDiff(treeDoc(WAS), treeDoc(now)) }],
    };
    const v = docView(r, r.docs[0]!);
    const id = [...v.m.names].findLast(([, n]) => n === "From state#PAID")?.[0];
    r.links = links.map((x) => ({ ...link(x, " Packed"), node: id! }));
    const views = [docView(r, r.docs[0]!)];
    const u = units(r, views);
    return {
      r,
      u,
      tree: oneTree(catalog, r, views, u, new Map(), "shop"),
    };
  };
  const rows = (t: ReturnType<typeof at>["tree"], all = false) =>
    rowsOf(t.root, new Map(), all).map((x) =>
      "same" in x ? `${x.same.length} untouched` : `${x.one.kind} ${x.one.name}`
    );

  test("no row of theirs is changed, and one line says which, with one check", () => {
    const { r, u, tree } = at(NOW);
    expect(rows(tree)).toEqual([
      " shop",
      "4 untouched",
      " Everything else",
      " Only chips changed",
    ]);
    expect(new Set(rows(tree, true).slice(1, 6))).toEqual(
      new Set([" Orders", " From state#PAID", " event#Sent", " Late", " Kept"])
    );
    const [line, ...more] = tree.walk;
    expect(more).toEqual([]);
    expect(line!.own).toEqual(u.all);
    expect(line!.group!.nodes!.map(({ v, id }) => v.m.names.get(id))).toEqual([
      "From state#PAID",
      "event#Sent",
      "Late",
    ]);
    // Of the page it's a group as the others, and as one file of the header's count
    const page = pageOf(
      rowsOf(tree.root, new Map(), false),
      r,
      new Set(),
      () => true
    );
    expect(page.map((p) => [p.o.name, p.level, p.bare])).toEqual([
      ["Everything else", "flow", true],
      ["Only chips changed", "node", false],
    ]);
    expect([...u.files]).toEqual([["", u.all]]);
  });

  test("one whose code changed is there by its code alone, and one with another word is a changed node, out of the line", () => {
    const { tree, u } = at(NOW.replace("by van", "by bike"), ["src/pay.ts"]);
    expect(tree.walk.map((o) => [o.kind, o.name])).toEqual([
      ["code", "From state#PAID"],
      ["chg", "event#Sent"],
      ["", "Only chips changed"],
    ]);
    expect(tree.walk[0]!.own).toEqual([...u.change.values()]);
    expect(tree.walk[2]!.group!.nodes).toHaveLength(2);
  });

  test("since your last check, the line is there again only once another node is in it", () => {
    const { r, u } = at(NOW);
    const old = new Set(u.all);
    const since = (now: string) => {
      const next = at(now);
      return oneTree(
        catalog,
        next.r,
        next.r.docs.map((d) => docView(next.r, d)),
        next.u,
        new Map(),
        "shop",
        [],
        { old, was: movedIn(next.u, old, {}) }
      ).walk.map((o) => o.name);
    };
    expect(r.docs).toHaveLength(1);
    expect(since(NOW)).toEqual([]);
    expect(since(NOW.replace("── Kept", "── state#Kept"))).toEqual([
      "Only chips changed",
    ]);
  });
});
