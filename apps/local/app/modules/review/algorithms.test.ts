import type { Link, Part } from "@treefy/core";
import { describe, expect, test } from "vitest";

import { docView } from "../../shared/derive";
import { algosOf } from "./algorithms";
import type { Joined } from "./one";

/** The algorithms of a doc's tree, each as its first node's name with its function, and its cases, a dash a level. */
function read(
  lines: string[],
  { links = [], parts = [] }: { links?: Link[]; parts?: Part[] } = {}
) {
  const v = docView(
    { links, parts },
    {
      path: "docs/till.md",
      title: "The till",
      status: "modified",
      tree: lines.join("\n"),
      sections: [],
      attach: [],
    }
  );
  const joined = (id: string): Joined => {
    const n = v.m.byId.get(id)!;
    return { id, n, kids: n.children.map((_, i) => joined(`${id}.${i}`)) };
  };
  return [...algosOf(v, [joined("0")])].map(([id, { fns, cases }]) => [
    `${v.m.names.get(id)}: ${fns.map((f) => f.symbol).join(", ")}`,
    ...cases.map((c) => `${"-".repeat(c.depth)}${v.m.names.get(c.id)}`),
  ]);
}

describe("algosOf: a function's node and the nodes under it that are its cases", () => {
  test("those that name no code, or the function itself, at any depth; one that names other code is a node by itself, with what's under it", () => {
    expect(
      read([
        "The till: counted at noon",
        "├── counted → every coin once → src/count.ts#count",
        "│   ├── a coin bent → weighed",
        "│   ├── a note torn → taped (src/count.ts#count)",
        "│   │   └── twice → never",
        "│   ├── short → the rider is asked → src/people.ts#ask",
        "│   │   └── still short → the baker pays",
        "│   └── a button → the cat's",
        "└── notes → by their face",
      ])
    ).toEqual([
      ["counted: count", "a coin bent", "a note torn", "-twice", "a button"],
      ["short: ask", "still short"],
    ]);
  });

  test("a flow whose steps name code each is none, though a step or two names none; nor is a node that names a file, or has nothing under it", () => {
    const steps = [
      "Orders: to the door → src/order.ts#Order",
      "├── placed → src/place.ts#place",
      "├── changed → src/change.ts#change",
      "├── called off → its money back",
      "└── sent → [[docs/round]]",
    ];
    expect(read(steps)).toEqual([]);
    expect(
      read(["Orders → src/order.ts", "└── called off → its money back"])
    ).toEqual([]);
    // Unless a case names its part: then the agent says so
    const part: Part = {
      doc: "docs/till.md",
      node: "0.2",
      ref: "#`if (off)`",
      file: "src/order.ts",
      side: "+",
      first: 4,
      last: 6,
      changed: false,
    };
    expect(read(steps, { parts: [part] })).toEqual([
      ["Orders: to the door: Order", "called off"],
    ]);
  });

  test("half of them its cases, it's one; and a case that only says where more is, after ←, is a case still", () => {
    const paid = [
      "paid: at the door → src/pay.ts#pay",
      "├── the price → by weight → src/price.ts#price",
      "└── short → the rider lends it",
    ];
    expect(read(paid)).toEqual([["paid: at the door: pay", "short"]]);
    expect(
      read([
        ...paid.slice(0, 2),
        "├── by card → waits for the bank ← see [[docs/bank]]",
        "├── short → the rider lends it",
        "└── a cake → [[docs/cake]]",
      ])
    ).toEqual([["paid: at the door: pay", "by card", "short"]]);
  });

  test("more cases than anyone reads as one: each a node by itself", () => {
    const many = (n: number) => [
      "Codes → src/codes.ts#codes",
      ...Array.from({ length: n }, (_, i) => `├── code ${i} → said`),
    ];
    expect(read(many(60))[0]).toHaveLength(61);
    expect(read(many(61))).toEqual([]);
  });

  test("a symbol of one line is no algorithm: its name says all there is", () => {
    const lines = ["Routes → src/route.ts#routes", "└── all → said in one"];
    const link = {
      file: "src/route.ts",
      hunk: 0,
      doc: "docs/till.md",
      node: "0",
      ref: "src/route.ts#routes",
      by: "symbol" as const,
    };
    const at = (last: number) => ({
      links: [{ ...link, lines: { side: "+" as const, first: 4, last } }],
    });
    expect(read(lines, at(4))).toEqual([]);
    expect(read(lines, at(20))).toEqual([["Routes: routes", "all"]]);
  });
});
