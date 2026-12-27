import { describe, expect, test } from "vitest";

import {
  checksOf,
  chipsIn,
  docDiff,
  filesChecked,
  mustNodes,
  mustRead,
  nodes,
  parse,
  textOf,
  treeDoc,
} from "../src";
import type { Review } from "../src";
import { t } from "./shape";

const doc = (lines: string[], sections: Record<string, string> = {}) =>
  treeDoc(
    t(
      "# Orders",
      "",
      "```tree",
      "Legend: ① must read",
      "Orders",
      ...lines,
      "```",
      ...Object.entries(sections).flatMap(([h, words]) => [
        "",
        `## ${h}`,
        "",
        words,
      ])
    )
  )!;
/** The nodes under the root, a line each, the last drawn as it is. */
const kids = (...lines: string[]) =>
  lines.map((l, i) => `${i === lines.length - 1 ? "└──" : "├──"} ${l}`);
/** Each pair of a doc's change, as its line before and its line after. */
const pairs = (
  before: ReturnType<typeof doc>,
  after: ReturnType<typeof doc>
) => {
  const d = docDiff(before, after);
  const byId = new Map(nodes(parse(d.tree)));
  const order = [...byId.keys()];
  const sorted = (d.pairs ?? []).toSorted(
    ([, a], [, b]) => order.indexOf(a) - order.indexOf(b)
  );
  return sorted.map((ids) => {
    const [was, now] = ids.map((id) => byId.get(id)!);
    expect([was!.diff, now!.diff]).toEqual(["-", "+"]);
    return [was!, now!].map((n) => textOf(n.spans));
  });
};
const of = (before: string[], after: string[]) =>
  pairs(doc(kids(...before)), doc(kids(...after)));

describe("the same name, its chips, backticks and capitals aside, is the same node", () => {
  test.each([
    ["From DELIVERED → refused", "From state#DELIVERED → refused"],
    ["`PATCH /orders/{id}` → 409", 'http#"PATCH /orders/{id}" → 409'],
    ["Kept in `orders.state`", "Kept in table#orders.state"],
    ["1. handler → the service", "2. Handler → the service"],
    ["Paid → by card", "Paid → by card or by phone"],
  ])("%s, %s", (was, now) => {
    expect(of([was, "Rest"], [now, "Rest"])).toEqual([[was, now]]);
  });

  test("moved, it is the same one while no other is left by its name", () => {
    const [a, b] = ["├── Sent", "│   └── From PAID"];
    expect(
      pairs(
        doc([a, b, "└── Late"]),
        doc([a, "└── Late", "    └── From state#PAID"])
      )
    ).toEqual([["From PAID", "From state#PAID"]]);
    expect(
      pairs(
        doc([a, b, "└── Late", "    └── Kept"]),
        doc([
          a,
          "├── Late",
          "│   ├── Kept",
          "│   └── From state#PAID",
          "└── Lost",
          "    └── From state#PAID",
        ])
      )
    ).toEqual([]);
  });

  test("under a node that got another name, those under it are found by theirs, though others left in the doc have it too", () => {
    const flow = (more = "", late = "Late → a refund") => [
      `├── To the door${more}`,
      `│   └── ${late}`,
      `└── To the shop${more}`,
      `    └── ${late}`,
    ];
    expect(
      pairs(doc(flow()), doc(flow(", by van", "Late → half a refund")))
    ).toEqual([
      ["To the door", "To the door, by van"],
      ["Late → a refund", "Late → half a refund"],
      ["To the shop", "To the shop, by van"],
      ["Late → a refund", "Late → half a refund"],
    ]);
  });
});

describe("a name that changed in its words is the same node where what it says shows it", () => {
  test("words only added, or only taken away", () => {
    const [short, long] = [
      "Code, asides, quotes, markers and links",
      "Code, a case's part of it, asides, quotes, markers and links",
    ];
    expect(of([short, "Rest"], [long, "Rest"])).toEqual([[short, long]]);
    expect(of([long, "Rest"], [short, "Rest"])).toEqual([[long, short]]);
  });

  test("half its words and the code it names, which none beside it does", () => {
    const [was, now] = ["send it → src/a.ts#send", "send them → src/a.ts#send"];
    expect(of([was, "Rest"], [now, "Rest"])).toEqual([[was, now]]);
    // Another step of the same function names it as well
    expect(
      of([was, "Rest → src/a.ts#send"], [now, "Rest → src/a.ts#send"])
    ).toEqual([]);
  });

  test("the nodes under it, or its section, whatever it's called now", () => {
    const under = (name: string) => [
      `├── ${name}`,
      "│   ├── In the shop",
      "│   └── At the door",
      "└── Rest",
    ];
    expect(pairs(doc(under("Storage")), doc(under("Where it waits")))).toEqual([
      ["Storage", "Where it waits"],
    ]);
    const words =
      "A till prints it as the card is taken, and once more by hand where the paper ran out.";
    const said = (name: string, more = "") =>
      doc(kids(name, "Rest"), { [name]: words + more });
    expect(
      pairs(said("Receipt"), said("What the buyer keeps", " Never by mail."))
    ).toEqual([["Receipt", "What the buyer keeps"]]);
  });
});

describe("two nodes that aren't surely one stay one removed and one new", () => {
  test.each([
    ["another case", "From PAID → refused", "From RETURNED → refused"],
    [
      "another case, all its other words the same",
      "From state#PAID → refused, as the till has closed its day and prints no second receipt for it",
      "From state#LOST → refused, as the till has closed its day and prints no second receipt for it",
    ],
    ["another route", 'http#"GET /orders"', 'http#"GET /stock"'],
    ["one word for another", "Paid by card", "Paid by phone"],
    [
      "one word for another in more of them",
      "When it is paid by card",
      "When it is paid by phone",
    ],
    [
      "the same code, nothing else",
      "Checks the token → src/a.ts#login",
      "Writes a cookie → src/a.ts#login",
    ],
    [
      "a longer name on other code",
      "Send it by post → src/post.ts#send",
      "Send it by post again → src/retry.ts#again",
    ],
    ["too short to say", "Sent", "Sent late"],
    ["nothing the same", "Kept a week", "Thrown away"],
  ])("%s", (_, was, now) => {
    expect(of([was, "Rest"], [now, "Rest"])).toEqual([]);
  });

  test("one that became two, as either would do", () => {
    expect(
      of(
        ["Paid by card or by phone", "Rest"],
        ["Paid by card", "Paid by phone", "Rest"]
      )
    ).toEqual([]);
  });

  test("a case among others that read alike, though it alone changed", () => {
    const others = ["When it is paid by bank", "When it is paid by post"];
    expect(
      of(
        ["When it is paid by card", ...others],
        ["When it is paid by phone", ...others]
      )
    ).toEqual([]);
  });

  test("one under another node, whose name changed too", () => {
    expect(
      pairs(
        doc([
          "├── Card",
          "│   ├── Paid at the till",
          "│   └── Kept",
          "└── Phone",
        ]),
        doc([
          "├── Card",
          "│   └── Kept",
          "└── Phone",
          "    └── Paid at the till or later",
        ])
      )
    ).toEqual([]);
  });
});

describe("what a pair changes", () => {
  const LONG = "Once a night, before the shop opens.";
  const was = doc(kids("From PAID → refused", "Rest"), {
    "From PAID": `${LONG}\nThen a line.`,
  });
  const now = doc(kids("From state#PAID → refused", "Rest"), {
    "From state#PAID": `${LONG}\nThen two lines.`,
  });

  test("its section goes on under the new name, its lines compared; the diff tree says both lines still", () => {
    const d = docDiff(was, now);
    expect(d.tree).toContain(
      "-├── From PAID → refused\n+├── From state#PAID → refused\n"
    );
    expect(d.pairs).toEqual([["0.0", "0.1"]]);
    expect(d.sections).toEqual([
      {
        heading: "From state#PAID",
        node: "0.1",
        change: "~",
        lines: [` ${LONG}`, "-Then a line.", "+Then two lines."],
      },
    ]);
  });

  test("a heading left with the old name stays that section, which names no node any more", () => {
    const left = doc(kids("From state#PAID → refused", "Rest"), {
      "From PAID": LONG,
    });
    expect(docDiff(was, left).sections).toMatchObject([
      { heading: "From PAID", change: "~" },
    ]);
    expect(docDiff(was, left).sections[0]!.node).toBeUndefined();
  });

  test("must-read before the change or after it is must-read on both, and on all under the node", () => {
    const at = (mark: string, name: string) =>
      doc([`├── ${mark}${name}`, "│   └── Fails", "└── Rest"]);
    for (const [a, b] of [
      ["① ", ""],
      ["", "① "],
    ]) {
      const d = docDiff(
        at(a!, "Charged by card"),
        at(b!, "Charged by card or phone")
      );
      expect(d.pairs).toEqual([["0.0", "0.1"]]);
      expect([...mustRead(parse(d.tree), d.pairs)].sort()).toEqual([
        "0.0",
        "0.1",
        "0.1.0",
      ]);
    }
  });

  test("a tree whose first line is a branch pairs what's under its bare root", () => {
    const bare = (l: string) =>
      treeDoc(t("# Orders", "```tree", ...kids(l, "Rest"), "```"))!;
    expect(docDiff(bare("From PAID"), bare("From state#PAID")).pairs).toEqual([
      ["0.0", "0.1"],
    ]);
  });
});

test("2,000 nodes that all got another name at once, each with a section, are paired at once", () => {
  const n = 2000;
  const many = (name: (i: number) => string) => {
    const all = Array.from({ length: n }, (_, i) => name(i));
    return doc(
      kids(...all.map((x, i) => `${x} → src/${i}.ts#f${i}`)),
      Object.fromEntries(all.map((x, i) => [x, `What ${i} does, in words.`]))
    );
  };
  const was = many((i) => `Part ${i} of it`);
  for (const [after, count] of [
    [many((i) => `Part state#S${i} of it, once more`), n],
    [many((i) => `Part ${i} of it, once more`), n],
    [many((i) => `Part \`${i}\` of it`), n],
    [many((i) => `Another ${i} altogether`), 0],
  ] as const) {
    const from = performance.now();
    const d = docDiff(was, after);
    expect(d.pairs ?? []).toHaveLength(count);
    // With nothing alike, nearly all of it is the lines' own table (merge.ts), as long however the nodes are paired
    const most = process.env.CI || !count ? 6000 : 1500;
    expect(performance.now() - from).toBeLessThan(most);
  }
});

describe("a node whose chips alone changed says what it said", () => {
  const LINES = ["① Paid → by card", "From LATE → a refund"];
  const plain = doc(kids(...LINES, "Kept `a week`"), {
    "From LATE": "It is LATE.\n\nThen no more.",
  });
  const review = (after: ReturnType<typeof doc>) =>
    ({
      docs: [
        {
          path: "docs/a.md",
          title: "Orders",
          status: "modified",
          attach: [],
          ...docDiff(plain, after),
        },
      ],
      files: [],
      links: [],
    }) as unknown as Review;
  const chips = doc(
    kids("① event#Paid → by card", "From state#LATE → a refund", "Kept a week"),
    { "From state#LATE": "It is state#LATE.\n\nThen no more." }
  );

  test("all of them are one check, of no file but its own, never must-read, and none is a change of words", () => {
    const r = review(chips);
    const [one, ...more] = checksOf(r);
    expect(more).toEqual([]);
    expect(one).toEqual({
      mark: chipsIn(r)!.mark,
      done: false,
      chips: true,
      nodes: [
        "docs/a.md#event#Paid",
        "docs/a.md#From state#LATE",
        "docs/a.md#Kept a week",
      ],
    });
    expect(filesChecked([one!])).toEqual({ done: 0, all: 1 });
    expect(mustNodes(r)).toEqual([]);
  });

  test("one more of them is another thing to check; one that says another thing too is a change of its own, beside them", () => {
    const less = doc(
      kids("① event#Paid → by card", LINES[1]!, "Kept `a week`"),
      {
        "From LATE": "It is LATE.\n\nThen no more.",
      }
    );
    expect(chipsIn(review(less))!.nodes).toHaveLength(1);
    expect(chipsIn(review(less))!.mark).not.toBe(chipsIn(review(chips))!.mark);
    const said = doc(
      kids(
        "① event#Paid → by card",
        "From state#LATE → no refund",
        "Kept a week"
      ),
      { "From state#LATE": "It is LATE.\n\nThen no more." }
    );
    expect(checksOf(review(said)).map((c) => [c.chips, c.nodes])).toEqual([
      [undefined, ["docs/a.md#From state#LATE"]],
      [undefined, ["docs/a.md#From state#LATE"]],
      [true, ["docs/a.md#event#Paid", "docs/a.md#Kept a week"]],
    ]);
  });

  test("a mark that went, a paragraph in another place, a new title and another place in the tree are no chips", () => {
    for (const after of [
      doc(kids("event#Paid → by card", LINES[1]!, "Kept `a week`"), {
        "From LATE": "It is LATE.\n\nThen no more.",
      }),
      doc(kids(...LINES, "Kept `a week`"), {
        "From LATE": "Then no more.\n\nIt is state#LATE.",
      }),
      {
        ...doc(kids(...LINES, "Kept `a week`"), {
          "From LATE": "It is LATE.\n\nThen no more.",
        }),
        title: "Orders, all of them",
      },
      doc(kids(LINES[1]!, "Kept `a week`", "① event#Paid → by card"), {
        "From LATE": "It is LATE.\n\nThen no more.",
      }),
    ]) {
      expect(chipsIn(review(after))).toBeUndefined();
      expect(checksOf(review(after)).length).toBeGreaterThan(0);
    }
  });
});
