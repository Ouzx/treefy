import { describe, expect, test } from "vitest";

import {
  bare,
  bareLines,
  checksOf,
  docDiff,
  label,
  nodes,
  onlyChips,
  parse,
  treeDoc,
} from "../src";
import type { Node, Review, TreeDoc } from "../src";
import { t } from "./shape";

// A node that got a chip or another name says nothing new, so all else the change did to it has to be shown by itself (ADR-169):
// where it is, what is under it and whose its section is

const doc = (lines: string[], sections: [string, string][] = []): TreeDoc =>
  treeDoc(
    t(
      "# Orders",
      "",
      "```tree",
      "Orders",
      ...lines,
      "```",
      ...sections.flatMap(([h, words]) => ["", `## ${h}`, "", words])
    )
  )!;
const review = (before: TreeDoc, after: TreeDoc) =>
  ({
    docs: [
      {
        path: "a.md",
        title: "Orders",
        status: "modified",
        attach: [],
        ...docDiff(before, after),
      },
    ],
    files: [],
    links: [],
  }) as unknown as Review;
/** What is to check in a change: the nodes whose chips alone changed, and each that is a change of its own, as the diff tree has it. */
const read = (before: TreeDoc, after: TreeDoc) => {
  const checks = checksOf(review(before, after));
  const names = (chips: boolean) => [
    ...new Set(
      checks
        .filter((c) => !!c.chips === chips)
        .flatMap((c) => c.nodes.map((n) => n.slice("a.md#".length)))
    ),
  ];
  return { chips: names(true), changed: names(false) };
};

describe("what moved is said, though all it moved with only got chips", () => {
  test("a node that went from one case to the one beside it", () => {
    for (const [late, chips] of [
      ["state#LATE", ["state#LATE"]],
      ["LATE", []],
    ] as const) {
      expect(
        read(
          doc(["├── PAID", "└── LATE", "    ├── Refund it", "    └── Say so"]),
          doc([
            "├── PAID",
            "│   ├── Refund it",
            "│   └── Say so",
            `└── ${late}`,
          ])
        )
      ).toEqual({
        chips,
        // Without a chip its line went past them, which says it moved: one mark too many, never one too few
        changed: ["Refund it", "Say so", ...(chips.length ? [] : ["LATE"])],
      });
    }
    // Both lines say it: the one that's gone there, the one that's new here
    const d = docDiff(
      doc(["├── PAID", "│   └── Refund it", "└── LATE"]),
      doc(["├── state#PAID", "└── state#LATE", "    └── Refund it"])
    );
    expect(d.tree).toBe(
      t(
        "```diff",
        " Orders",
        "-├── PAID",
        "-│   └── Refund it",
        "-└── LATE",
        "+├── state#PAID",
        "+└── state#LATE",
        "+    └── Refund it",
        "```",
        ""
      )
    );
    expect(d.pairs).toContainEqual(["0.0.0", "0.3.0"]);
    expect(d.moved).toEqual(["0.3.0"]);
  });

  test("a node under a new one that took the one before's place stays, as both of them are read", () => {
    const d = docDiff(
      doc(["├── Kept a week", "│   └── Refund it", "└── Rest"]),
      doc(["├── Thrown away", "│   └── Refund it", "└── Rest"])
    );
    expect(d.tree).toContain(" │   └── Refund it\n");
    expect(d.pairs).toBeUndefined();
    // But one that left a node still there is new under the other
    expect(
      read(
        doc(["└── Paid", "    ├── By card", "    └── By phone"]),
        doc(["├── Paid", "│   └── By card", "└── Later", "    └── By phone"])
      ).changed
    ).toEqual(["By phone", "Later"]);
  });

  test("a note that went to another node", () => {
    expect(
      read(
        doc(["├── PAID", "│     never twice", "└── LATE"]),
        doc(["├── state#PAID", "└── state#LATE", "      never twice"])
      )
    ).toEqual({ chips: [], changed: ["state#PAID", "state#LATE"] });
  });

  test("the order of cases, in a node of the same name, of another, and past one with no chip", () => {
    const [paid, late] = ["PAID → ship", "LATE → refund"];
    const under = (name: string, a: string, b: string) =>
      doc([`└── ${name}`, `    ├── ${a}`, `    └── ${b}`]);
    for (const name of ["From", "`From`"]) {
      expect(
        read(
          under("From", paid, late),
          under(name, `state#${late}`, `state#${paid}`)
        ).changed
      ).toEqual(["state#PAID", "state#LATE"]);
      expect(
        read(under("From", paid, late), under(name, late, `state#${paid}`))
          .changed
      ).toEqual(["state#PAID"]);
    }
  });

  test("a section that is another node's now, or none's, as its name was another's too", () => {
    const LINES = ["├── mail", "└── Night", "    └── mail"];
    const words: [string, string][] = [["mail", "Once a night."]];
    expect(
      read(doc(LINES, words), doc(["├── event#mail", ...LINES.slice(1)], words))
    ).toEqual({ chips: [], changed: ["event#mail", "mail"] });
    const alone = ["├── mail", "└── Night"];
    expect(
      read(doc(alone, words), doc(["├── event#mail", "└── Night"], words))
    ).toEqual({ chips: [], changed: ["event#mail"] });
  });
});

test("whatever a change does at random, no line that stays is under another node unsaid, and one whose chips alone changed is as it was but for them", () => {
  let seed = 11;
  const random = () => {
    seed = (seed + 0x6d_2b_79_f5) | 0;
    let x = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    x ^= x + Math.imul(x ^ (x >>> 7), 61 | x);
    return ((x ^ (x >>> 14)) >>> 0) / 2 ** 32;
  };
  const pick = <T>(list: readonly T[]) =>
    list[Math.floor(random() * list.length)]!;
  interface Made {
    words: string[];
    said: string;
    note: string;
    section: string;
    kids: Made[];
  }
  const WORDS = ["PAID", "LATE", "order", "card", "shop", "mail"];
  const SAID = ["", " → stops", " ... said so", " → src/a.ts#pay"];
  const make = (depth: number): Made => ({
    words: Array.from({ length: pick([1, 2, 3]) }, () => pick(WORDS)),
    said: pick(SAID),
    note: pick(["", "", "never twice", "kept"]),
    section: pick(["", "", "It waits for PAID.", "Once a night."]),
    kids:
      depth < 3
        ? Array.from({ length: pick([0, 1, 3]) }, () => make(depth + 1))
        : [],
  });
  const under = (n: Made): Made[] => [n, ...n.kids.flatMap(under)];
  const change = (root: Made) => {
    const n = pick(under(root).slice(1));
    const from = under(root).find((x) => x.kids.includes(n));
    if (!from) {
      return;
    }
    const at = from.kids.indexOf(n);
    const word = Math.floor(random() * n.words.length);
    switch (pick(["chip", "chip", "chip", "move", "turn", "note", "name"])) {
      case "chip": {
        n.words[word] = /\W/.test(n.words[word]!)
          ? n.words[word]!.replaceAll(/`|state#/g, "")
          : pick([`\`${n.words[word]}\``, `state#${n.words[word]}`]);
        break;
      }
      case "move": {
        const to = pick(under(root).filter((x) => !under(n).includes(x)));
        from.kids.splice(at, 1);
        to.kids.splice(pick([0, 1, 2]), 0, n);
        break;
      }
      case "turn": {
        from.kids.splice(at, 1);
        from.kids.splice(pick([0, 1, 2]), 0, n);
        break;
      }
      case "note": {
        const other = pick(under(root).slice(1));
        [n.note, other.note] = [other.note, n.note];
        break;
      }
      default: {
        n.words[word] = pick(WORDS);
      }
    }
  };
  const drawn = (root: Made) => {
    const lines: string[] = [];
    const sections = new Map<string, string>();
    const draw = (kids: Made[], rails: string) => {
      for (const [i, n] of kids.entries()) {
        const last = i === kids.length - 1;
        const name = n.words.join(" ");
        lines.push(`${rails}${last ? "└──" : "├──"} ${name}${n.said}`);
        if (n.note) {
          lines.push(`${rails}${last ? " " : "│"}     ${n.note}`);
        }
        if (n.section && !sections.has(name)) {
          sections.set(name, n.section);
        }
        draw(n.kids, `${rails}${last ? "    " : "│   "}`);
      }
    };
    draw(root.kids, "");
    return doc(lines, [...sections]);
  };
  /** Each node of a version in its lines' order: the node above it, its place there, and all it says, by its words alone. */
  const placed = (d: TreeDoc) => {
    const made: Node[] = [];
    const all = nodes(parse(d.tree, made));
    const sections = new Map(d.sections.map((s) => [s.heading, s.body]));
    const above = new Map(
      all.flatMap(([, n]) => n.children.map((c): [Node, Node] => [c, n]))
    );
    return made.map((n) => {
      const first = all.find(([, x]) => label(x) === label(n))?.[1] === n;
      const own = first ? (sections.get(label(n)) ?? "") : "";
      return {
        above: made.indexOf(above.get(n)!),
        place: above.get(n)?.children.indexOf(n) ?? 0,
        says: [bare(n.spans), ...n.notes.map((x) => bare(x.spans))]
          .concat(bareLines(own.split("\n")))
          .join("\n"),
      };
    });
  };
  let [chipped, stayed] = [0, 0];
  for (let i = 0; i < 1500; i++) {
    const root = { ...make(0), kids: [make(1), make(1), make(1)] };
    const next = structuredClone(root);
    for (let n = pick([1, 2, 3, 4]); n; n--) {
      change(next);
    }
    const [before, after] = [drawn(root), drawn(next)];
    const d = docDiff(before, after);
    const made: Node[] = [];
    const idOf = new Map(nodes(parse(d.tree, made)).map(([id, n]) => [n, id]));
    const [was, now] = (["+", "-"] as const).map((other) =>
      made.filter((n) => n.diff !== other).map((n) => idOf.get(n)!)
    ) as [string[], string[]];
    const [old, is] = [placed(before), placed(after)];
    const to = new Map(d.pairs);
    const chips = onlyChips(d);
    const why = `${d.tree}${JSON.stringify([d.pairs, before.sections, after.sections])}`;
    const one = (id: string) => to.get(id) ?? id;
    for (const [at, id] of was.entries()) {
      const then = now.indexOf(one(id));
      const [p, q] = [was[old[at]!.above], now[is[then]?.above ?? -1]];
      if (then === -1 || p === undefined || q === undefined) {
        continue;
      }
      if (now.includes(id) && one(p) !== q) {
        stayed++;
        // Under another node: that one is new, and the one it was under is gone
        expect([to.has(p), [...to.values()].includes(q)], why).toEqual([
          false,
          false,
        ]);
        expect([now.includes(p), was.includes(q)], why).toEqual([false, false]);
      }
      if (chips.has(id)) {
        chipped++;
        expect(is[then]!.says, why).toBe(old[at]!.says);
        expect(one(p), why).toBe(q);
        // Every node beside it then and now is on the same side of it, but one that says itself it moved
        for (const [k, other] of was.entries()) {
          const beside = now.indexOf(one(other));
          if (
            beside !== -1 &&
            !(d.moved?.includes(one(other)) && !chips.has(other)) &&
            old[k]!.above === old[at]!.above &&
            is[beside]!.above === is[then]!.above
          ) {
            expect(Math.sign(is[beside]!.place - is[then]!.place), why).toBe(
              Math.sign(old[k]!.place - old[at]!.place)
            );
          }
        }
      }
    }
  }
  expect(chipped).toBeGreaterThan(500);
  expect(stayed).toBeGreaterThan(0);
});
