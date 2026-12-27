import type { NeedlessKind } from "@treefy/core";

import { leftOut } from "../../shared/first";
import type { Units } from "../../shared/marks";
import type { Item } from "../review/cards";
import type { Part } from "../review/one";
import type { Step } from "./steps";

/** A group of a closing step, one line until it's opened: what it holds, why it's folded, its files with a reason each where they have one. */
export interface Fold {
  title: string;
  why: string;
  items: Item[];
  keys: string[];
  files: { path: string; why?: string }[];
  /** Nodes in place of changes: those whose chips alone changed. */
  nodes?: Part[];
}

/** The closing step's title, and the step of code that misses its node. */
export const REST = "Everything else";
export const MISSING = "Code no node explains";

/** What needs no node, by kind, in the order the closing step folds it. */
const KINDS: [NeedlessKind, title: string, why: string][] = [
  ["tests", "Tests", "They check the steps before; no node names a test."],
  ["docs", "Plain docs", "Words with no tree in them."],
  ["styles", "Styles", "How it looks: seen on the page, not in the code."],
  ["generated", "Generated files", "A tool wrote them."],
  [
    "versions",
    "Versions",
    "Version numbers alone; a new dependency isn't one.",
  ],
  ["imports", "Imports", "Import lines alone."],
  [
    "submodules",
    "Submodules",
    "Pointers to commits reviewed in their own repo.",
  ],
];

/** Whether a step is read on its own whatever else is folded: a pre-review's ✗ or ?, a doubt, a must-read change. */
export const urgent = (s: Step) =>
  s.call === "✗" || s.call === "?" || !!s.doubt || !!s.must;

/**
 * The Wizard's steps from the walk by weight (`auto`: a step per node, and per file of code no node explains) and the agent's tour
 * (`own`), each change in one step alone. First the tour, else what to look at before the rest; what a tour left out that wants a
 * look; a step per flow, with a tour for the nodes it left out whose words changed, as a fold opens on code alone; the code that misses
 * its node; then one closing step that folds everything else by why it can be: explained and left out of the tour, excused by the agent
 * (`excused`), needing no node by rule (`needless`); and the nodes whose chips alone changed (`chips`).
 */
export function walkOf({
  own,
  auto,
  needless,
  excused,
  chips,
  keyOf,
}: {
  own?: Step[];
  auto: Step[];
  /** Why each change that needs no node by rule needs none, by its key (needlessOf); why each file its agent excused does, by its path. */
  needless: ReadonlyMap<string, NeedlessKind>;
  excused: ReadonlyMap<string, string>;
  chips?: Units["chips"];
  keyOf: (x: Item) => string | undefined;
}): Step[] {
  const rest = leftOut(own ?? [], auto, keyOf);
  const plain = rest.filter((s) => !urgent(s));
  const nodes = plain.filter((s) => s.v);
  const loose = plain.filter((s) => !s.v).flatMap((s) => s.items);
  const keysOf = (items: Item[]) => [
    ...new Set(items.flatMap((x) => keyOf(x) ?? [])),
  ];

  const worded = (s: Step) => {
    const code = new Set(keysOf(s.items));
    return s.keys.some((k) => !code.has(k));
  };
  const [read, folded] = own
    ? [nodes.filter(worded), nodes.filter((s) => !worded(s))]
    : [nodes, []];
  const flows = [...Map.groupBy(read, (s) => s.v!.doc.path).values()].map(
    (all): Step =>
      all.length === 1
        ? all[0]!
        : {
            title: all[0]!.v!.doc.title,
            text: "",
            at: { doc: all[0]!.v!.doc.path },
            v: all[0]!.v,
            parts: all.map((s) => ({
              node: s.node!,
              items: s.items,
              ...(s.cases && { cases: s.cases }),
            })),
            items: all.flatMap((s) => s.items),
            keys: all.flatMap((s) => s.keys),
          }
  );

  const kind = (x: Item) => needless.get(x.key);
  const missing = loose.filter((x) => !kind(x) && !excused.has(x.f.path));
  const fold = (title: string, why: string, items: Item[]): Fold[] =>
    items.length
      ? [
          {
            title,
            why,
            items,
            keys: keysOf(items),
            files: [...new Set(items.map((x) => x.f.path))].map((path) => ({
              path,
              ...(excused.has(path) && { why: excused.get(path)! }),
            })),
          },
        ]
      : [];
  const folds = [
    ...fold(
      "Explained, left out of the tour",
      "Their nodes explain them, and your agent's tour doesn't stop there.",
      folded.flatMap((s) => s.items)
    ),
    ...fold(
      "Needs no node, says your agent",
      "It says why, below.",
      loose.filter((x) => !kind(x) && excused.has(x.f.path))
    ),
    ...KINDS.flatMap(([k, title, why]) =>
      fold(
        title,
        why,
        loose.filter((x) => kind(x) === k)
      )
    ),
    ...(chips
      ? [
          {
            title: "Only chips changed",
            why: "Words drawn as a chip or as code now, or no longer: they say what they said.",
            items: [],
            keys: [chips.mark],
            files: [],
            nodes: chips.nodes,
          },
        ]
      : []),
  ];
  return [
    ...(own ?? []),
    ...rest.filter(urgent),
    ...flows,
    ...(missing.length
      ? [
          {
            title: MISSING,
            text: "No tree doc names this code, and your agent hasn't said why it needs none.",
            at: { file: missing[0]!.f.path },
            items: missing,
            keys: keysOf(missing),
          },
        ]
      : []),
    ...(folds.length
      ? [
          {
            title: REST,
            text: "",
            at: {},
            items: [],
            keys: [...new Set(folds.flatMap((f) => f.keys))],
            folds,
          },
        ]
      : []),
  ];
}
