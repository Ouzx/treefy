import { OPTION_HUES, parse, STEP_HUES } from "@treefy/core";
import type { Span } from "@treefy/core";
import { describe, expect, test } from "vitest";

import {
  filtered,
  groups,
  model,
  nodeLinks,
  parts,
  rootOf,
  titled,
  unmarked,
} from "./tree";

const node = (line: string) =>
  parse(`root\n└── ${line}`).roots[0]!.children[0]!.spans;
const words = (list: Span[]): string =>
  list.map((s) => ("spans" in s ? words(s.spans) : s.text)).join("");
const refs = (line: string) => parts(node(line)).refs.map((r) => r.text);

describe("parts: a node read as its name, what it says about it, and the code it names", () => {
  test("the name before the first arrow, what follows it, its code apart", () => {
    const p = parts(
      node("1. treefy app [--port N] → the outermost repo here → cli/treefy.ts")
    );
    expect(words(p.name)).toBe("1. treefy app [--port N]");
    expect(words(p.desc)).toBe("the outermost repo here");
    expect(p.refs.map((r) => r.text)).toEqual(["cli/treefy.ts"]);
  });

  test("the name before leader dots", () => {
    const p = parts(
      node("/api/project ... where HEAD is, the catalog → web/data.ts#project")
    );
    expect(words(p.name)).toBe("/api/project");
    expect(words(p.desc)).toBe("where HEAD is, the catalog");
    expect(p.refs.map((r) => r.text)).toEqual(["web/data.ts#project"]);
  });

  test("code in parentheses leaves its words behind", () => {
    const p = parts(
      node("a request → refused: 127.0.0.1 only (web/data.ts#safe)")
    );
    expect(words(p.desc)).toBe("refused: 127.0.0.1 only");
    expect(p.refs.map((r) => r.text)).toEqual(["web/data.ts#safe"]);
  });

  test("a list of code is only code: no description is left of it", () => {
    const p = parts(
      node("the look → web/app/styles.css, web/app/ui/icons.tsx")
    );
    expect(words(p.name)).toBe("the look");
    expect(p.desc).toEqual([]);
    expect(p.refs.map((r) => r.text)).toEqual([
      "web/app/styles.css",
      "web/app/ui/icons.tsx",
    ]);
  });

  test("a name alone, its code in parentheses", () => {
    const p = parts(node("just a name (src/a.ts)"));
    expect(words(p.name)).toBe("just a name");
    expect(p.desc).toEqual([]);
    expect(refs("just a name (src/a.ts)")).toEqual(["src/a.ts"]);
  });

  test("code between two outcomes leaves no arrow hanging", () => {
    const p = parts(node("a job → src/job.ts → runs it again"));
    expect(words(p.desc)).toBe("runs it again");
    expect(p.refs.map((r) => r.text)).toEqual(["src/job.ts"]);
  });

  test("a node named by its code keeps that code as its name", () => {
    const p = parts(
      node("src/job.ts#retry → tries a failed job again (src/queue.ts)")
    );
    expect(words(p.name)).toBe("src/job.ts#retry");
    expect(words(p.desc)).toBe("tries a failed job again");
    expect(p.refs.map((r) => r.text)).toEqual(["src/queue.ts"]);
  });

  test("arrows between outcomes stay; a cross-link stays in the description", () => {
    const p = parts(node("a note → saved → listed ← see [[docs/notes]]"));
    expect(words(p.name)).toBe("a note");
    expect(words(p.desc)).toBe("saved → listed ← see [[docs/notes]]");
    expect(p.refs).toEqual([]);
  });
});

describe("markers: drawn as pills before a line's words, and a legend's filters", () => {
  test("a line's markers come out of its name and what it says, in order, wherever they were written", () => {
    const p = parts(node("① Timeout → retry the batch ② (3 tries)"));
    expect(p.marks).toEqual(["①", "②"]);
    expect(words(p.name)).toBe("Timeout");
    expect(words(p.desc)).toBe("retry the batch (3 tries)");
    expect(parts(node("plain → words")).marks).toEqual([]);
  });

  test("a note's markers come out too", () => {
    const n = parse("root\n└── a\n      ② its note").roots[0]!.children[0]!;
    const out = unmarked(n.notes[0]!.spans);
    expect(out.marks).toEqual(["②"]);
    expect(words(out.spans).trim()).toBe("its note");
  });

  test("the legend's filters are the markers some line uses, in order; a marker picked keeps its lines and the lines above them", () => {
    const m = model(
      [
        "Legend: ② second · ① first · ③ unused",
        "Root",
        "├── a",
        "│   └── ② b",
        "├── c",
        "│     ① its note",
        "└── d",
      ].join("\n")
    );
    expect(filtered(m).legend).toEqual([
      ["①", "first"],
      ["②", "second"],
    ]);
    expect(filtered(m).shown).toBeUndefined();
    expect([...filtered(m, "②").shown!].sort()).toEqual(["0", "0.0", "0.0.0"]);
    expect([...filtered(m, "①").shown!].sort()).toEqual(["0", "0.1"]);
  });
});

describe("the root and the rest", () => {
  const links = [
    { node: "0", file: "a.ts" },
    { node: "0.1", file: "b.ts" },
    { node: "0.1.2", file: "c.ts" },
  ];

  test("a lone root stands for its whole flow", () => {
    expect(rootOf(["0", "0.1", "0.1.2"])).toBe("0");
    expect(nodeLinks(links, ["0", "0.1", "0.1.2"], "0")).toEqual(links);
  });

  test("any other node, for what its own line explains, none under it", () => {
    expect(nodeLinks(links, ["0", "0.1", "0.1.2"], "0.1")).toEqual([links[1]]);
  });

  test("a tree with several roots has none that stands for it", () => {
    expect(rootOf(["0", "1", "1.0"])).toBeUndefined();
    expect(nodeLinks(links, ["0", "1"], "0")).toEqual([links[0]]);
  });
});

describe("titled: a root's title, to its first colon, apart from what it says after it", () => {
  const root = (line: string) =>
    parts(parse(`${line}\n└── a`).roots[0]!.spans).name;

  test("splits at the first colon and space, the colon kept with the title", () => {
    const [title, said] = titled(
      root(
        "Brewing a cup: the tea picked, the leaves steeped on time (src/brew.ts#brew)"
      )
    )!;
    expect(words(title)).toBe("Brewing a cup:");
    expect(words(said)).toBe("the tea picked, the leaves steeped on time");
  });

  test("no colon and space, or nothing after it, leaves it whole", () => {
    expect(titled(root("Brewing a cup"))).toBeUndefined();
    expect(titled(root("see http://example.com for it"))).toBeUndefined();
    expect(titled(root("Brewing:"))).toBeUndefined();
  });
});

test("a node's hue is the nearest step's or option's at or above it, the plugin's; none outside one", () => {
  const tree = parse(
    [
      "Upload",
      "├── 1. pick",
      "│   ├── fast pool",
      "│   └── B. slow tier",
      "│       └── at night",
      "├── 2. send",
      "└── the rest",
    ].join("\n")
  );
  expect(groups(tree).map((g) => g.hue)).toEqual([
    undefined,
    STEP_HUES[0],
    STEP_HUES[0],
    OPTION_HUES[1],
    OPTION_HUES[1],
    STEP_HUES[1],
    undefined,
  ]);
  // Folded, what shows keeps its own
  expect(groups(tree, new Set(["0.0"])).map((g) => g.hue)).toEqual([
    undefined,
    STEP_HUES[0],
    STEP_HUES[1],
    undefined,
  ]);
});
