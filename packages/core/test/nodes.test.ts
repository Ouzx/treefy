import { describe, expect, test } from "vitest";

import {
  addNode,
  deleteNode,
  moveNode,
  namesOf,
  nodeIn,
  parse,
  readNode,
  readNodes,
  sectionIn,
  sectionLabel,
  setLegend,
  setNode,
  setSection,
  treeDoc,
} from "../src";
import { t } from "./shape";

const DOC = t(
  "# Uploads",
  "",
  "```tree",
  "Legend: ① must read",
  "Upload job (src/upload.ts)",
  "├── 1. Pick the batch → nextBatch",
  "│   ├── Fast pool ... the default",
  "│   └── Slow tier ... when the fast pool is full",
  "│",
  "├── 2. ① Send it → `send()` (src/upload.ts#send)",
  "│     up to five at once",
  "│   ├── Failed → alert",
  "│   └── Failed → try again",
  "└── 3. Nightly retry",
  "    └── Send it ← see [[docs/retry]]",
  "```",
  "",
  "The root's words.",
  "",
  "## Slow tier",
  "",
  "It costs more.",
  "",
  "## Send it",
  "",
  "Never an empty batch: src/upload.ts#guard.",
  ""
);
/** The doc's tree lines, without its fence. */
const tree = (md: string) => treeDoc(md)!.tree.split("\n").slice(1, -1);
const heads = (md: string) => treeDoc(md)!.sections.map((s) => s.heading);

describe("a node's name", () => {
  test("its label; the ones above it too where another has that; a number where nothing tells them apart", () => {
    expect([...namesOf(parse(treeDoc(DOC)!.tree)).values()]).toEqual([
      "Upload job",
      "Pick the batch",
      "Fast pool",
      "Slow tier",
      "Upload job › Send it",
      "Upload job › Send it › Failed:1",
      "Upload job › Send it › Failed:2",
      "Nightly retry",
      "Nightly retry › Send it",
    ]);
  });

  test("a doc and its node in one word, as every command takes it or as treefy prints it", () => {
    const at = { doc: "docs/a.md", node: "Retry › Send it" };
    expect(nodeIn("docs/a.md#Retry › Send it")).toEqual(at);
    expect(nodeIn("docs/a.md › Retry › Send it")).toEqual(at);
    expect(nodeIn("docs/a.md")).toEqual({ doc: "docs/a.md", node: "" });
  });

  test("one that means several says each; one that means none says so", () => {
    expect(() => readNode("a.md", DOC, "Send it")).toThrow(
      '2 nodes are named "Send it", so say which: "Upload job › Send it", "Nightly retry › Send it"'
    );
    expect(() => readNode("a.md", DOC, "Nope")).toThrow(
      'no node "Nope" in its tree'
    );
    expect(readNode("a.md", DOC, "Failed:2").tree).toBe("Failed → try again\n");
  });
});

describe("a node read alone", () => {
  test("its line, notes, section, the code each names, what it's under and what's under it", () => {
    const all = readNodes("docs/up.md", DOC);
    expect(all.find((n) => n.label === "Send it")).toEqual({
      at: "docs/up.md#Upload job › Send it",
      label: "Send it",
      line: "2. ① Send it → `send()` (src/upload.ts#send)",
      notes: ["up to five at once"],
      must: true,
      section: "Never an empty batch: src/upload.ts#guard.",
      code: ["src/upload.ts#send", "src/upload.ts#guard"],
      attach: [],
      under: "docs/up.md#Upload job",
      kids: [
        "docs/up.md#Upload job › Send it › Failed:1",
        "docs/up.md#Upload job › Send it › Failed:2",
      ],
    });
    expect(all[0]!.section).toBe("The root's words.");
    expect(sectionIn(DOC, "")).toBe("The root's words.");
    expect(sectionIn(DOC, "Slow tier")).toBe("It costs more.");
    expect(sectionIn(DOC, "Fast pool")).toBe("");
  });

  test("as a tree of its own, which setting it takes back unchanged", () => {
    const one = readNode("a.md", DOC, "Upload job › Send it");
    expect(one.notes).toEqual(["up to five at once"]);
    expect(one.tree).toBe(
      t(
        "2. ① Send it → `send()` (src/upload.ts#send)",
        "│     up to five at once",
        "├── Failed → alert",
        "└── Failed → try again",
        ""
      )
    );
    expect(setNode(DOC, "Upload job › Send it", { text: one.tree }).md).toBe(
      DOC
    );
  });
});

describe("a node added", () => {
  test("last under one, or beside one; with what's under it, or several, a line each", () => {
    const under = addNode(DOC, { under: "Nightly retry" }, "Give up → alert");
    expect(under.names).toEqual(["Give up"]);
    expect(tree(under.md).slice(-3)).toEqual([
      "└── 3. Nightly retry",
      "    ├── Send it ← see [[docs/retry]]",
      "    └── Give up → alert",
    ]);
    const beside = addNode(
      DOC,
      { after: "Fast pool" },
      t("```tree", "Warm pool ... at night", "└── Cools down", "```")
    );
    expect(tree(beside.md).slice(3, 7)).toEqual([
      "│   ├── Fast pool ... the default",
      "│   ├── Warm pool ... at night",
      "│   │   └── Cools down",
      "│   └── Slow tier ... when the fast pool is full",
    ]);
    expect(
      addNode(DOC, { before: "Pick the batch" }, "Wake up\nLook around").names
    ).toEqual(["Wake up", "Look around"]);
  });

  test("before the first of a group, it starts the group; the sections stay byte for byte", () => {
    const { md } = addNode(DOC, { before: "Upload job › Send it" }, "Weigh it");
    expect(tree(md).slice(5, 8)).toEqual([
      "│",
      "├── Weigh it",
      "├── 2. ① Send it → `send()` (src/upload.ts#send)",
    ]);
    expect(md.split("```\n")[1]).toBe(DOC.split("```\n")[1]);
  });

  test("one named as another whose section it would take, by coming before it: refused; after it, fine", () => {
    expect(() => addNode(DOC, { before: "Slow tier" }, "Slow tier")).toThrow(
      'another node is named "Slow tier" and has a section'
    );
    expect(
      addNode(DOC, { after: "Slow tier" }, "Slow tier → later").names
    ).toEqual(["Upload job › Pick the batch › Slow tier:2"]);
    expect(() =>
      moveNode(DOC, "Nightly retry › Send it", { before: "Pick the batch" })
    ).toThrow('another node is named "Send it"');
  });

  test("no words, a diff tree, a legend, or beside the root: refused", () => {
    const at = { under: "" };
    expect(() => addNode(DOC, at, " \n")).toThrow("no node given");
    expect(() => addNode(DOC, at, "```diff\n+a\n+└── b\n```")).toThrow(
      "a diff tree given"
    );
    expect(() => addNode(DOC, at, "Legend: ① x\na\n└── b")).toThrow("--legend");
    expect(() => addNode(DOC, { after: "" }, "a")).toThrow(
      "put the node under it"
    );
  });
});

describe("a node changed", () => {
  test("a new label takes its section along; its number, markers, notes and all after its words stay", () => {
    const out = setNode(DOC, "Upload job › Send it", { label: "Ship it" });
    expect(tree(out.md)[6]).toBe(
      "├── 2. ① Ship it → `send()` (src/upload.ts#send)"
    );
    expect(tree(out.md)[7]).toBe("│     up to five at once");
    expect(out).toMatchObject({
      names: ["Ship it"],
      was: "Send it",
      now: "Ship it",
    });
    expect(sectionIn(out.md, "Ship it")).toContain("Never an empty batch");
    expect(tree(setNode(DOC, "Slow tier", { label: "Cold tier" }).md)[4]).toBe(
      "│   └── Cold tier ... when the fast pool is full"
    );
  });

  test("new words keep what's under it, unless they come with some of their own", () => {
    const line = setNode(DOC, "Nightly retry", { text: "3. Retry at night" });
    expect(tree(line.md).slice(-2)).toEqual([
      "└── 3. Retry at night",
      "    └── Send it ← see [[docs/retry]]",
    ]);
    const whole = setNode(DOC, "Nightly retry", {
      text: "3. Nightly retry\n└── All of them",
    });
    expect(tree(whole.md).at(-1)).toBe("    └── All of them");
  });

  test("a line given with no number keeps the node's; markers and notes it leaves out are said", () => {
    const out = setNode(DOC, "Upload job › Send it", {
      text: "Send it → gone",
    });
    expect(tree(out.md)[6]).toBe("├── 2. Send it → gone");
    expect(out.lost).toEqual(["①", "1 note line"]);
    expect(
      tree(setNode(DOC, "Nightly retry", { text: "4. Nightly retry" }).md).at(
        -2
      )
    ).toBe("└── 4. Nightly retry");
    expect(setNode(DOC, "Nightly retry", { label: "Nights" }).lost).toEqual([]);
    // Its words right after the number, one piece of the line with the space between
    const plain = setNode(DOC, "Nightly retry", { text: "At night → later" });
    expect(tree(plain.md).at(-2)).toBe("└── 3. At night → later");
    expect(plain).toMatchObject({ was: "Nightly retry", now: "At night" });
  });

  test("a label that isn't words alone, two nodes for one, or a name whose section is another's: refused", () => {
    expect(() => setNode(DOC, "Nightly retry", { label: "a → b" })).toThrow(
      '"a → b" reads as "a"'
    );
    expect(() => setNode(DOC, "Fast pool", { text: "a\nb" })).toThrow(
      "2 nodes given"
    );
    expect(() => setNode(DOC, "Fast pool", { label: "Slow tier" })).toThrow(
      'another node is named "Slow tier"'
    );
  });

  test("one that would come before the node whose name it takes, and be read with its section: refused", () => {
    // The second Failed, which no section and no link means
    expect(() =>
      setNode(
        DOC.replace("Nightly retry", "Later").replace("## Send it", "## Later"),
        "Failed:2",
        { label: "Later" }
      )
    ).toThrow('another node is named "Later"');
  });

  test("the second of two with a label has no section and no links to take along", () => {
    const out = setNode(DOC, "Nightly retry › Send it", { label: "Go again" });
    expect(out.was).toBeUndefined();
    expect(heads(out.md)).toEqual(heads(DOC));
  });
});

describe("a node moved or taken out", () => {
  test("moved in its doc, with all under it and its sections, which stay in the tree's order", () => {
    const out = moveNode(DOC, "Pick the batch", { after: "Nightly retry" });
    expect(tree(out.md).slice(2)).toEqual([
      "├── 2. ① Send it → `send()` (src/upload.ts#send)",
      "│     up to five at once",
      "│   ├── Failed → alert",
      "│   └── Failed → try again",
      "├── 3. Nightly retry",
      "│   └── Send it ← see [[docs/retry]]",
      "└── 1. Pick the batch → nextBatch",
      "    ├── Fast pool ... the default",
      "    └── Slow tier ... when the fast pool is full",
    ]);
    expect(heads(out.md)).toEqual(["", "Send it", "Slow tier"]);
    expect(() =>
      moveNode(DOC, "Pick the batch", { under: "Fast pool" })
    ).toThrow("under itself");
    expect(() => moveNode(DOC, "", { under: "Fast pool" })).toThrow(
      "the root is the whole tree"
    );
  });

  test("moved to another doc, its sections leave the one and come to the other", () => {
    const other = t("# Tiers", "", "```tree", "Tiers", "└── Cheap", "```", "");
    const out = moveNode(DOC, "Slow tier", { under: "" }, other);
    expect(out.labels).toEqual(["Slow tier"]);
    expect(heads(out.md)).toEqual(["", "Send it"]);
    expect(out.to).toBe(
      t(
        "# Tiers",
        "",
        "```tree",
        "Tiers",
        "├── Cheap",
        "└── Slow tier ... when the fast pool is full",
        "```",
        "",
        "## Slow tier",
        "",
        "It costs more.",
        ""
      )
    );
    expect(() =>
      moveNode(
        DOC,
        "Slow tier",
        { under: "" },
        other.replace("Cheap", "Slow tier")
      )
    ).toThrow('a node named "Slow tier" already');
  });

  test("moved to another doc, a marker keeps its name there; one named another way there is refused", () => {
    const other = t("# Tiers", "", "```tree", "Tiers", "└── Cheap", "```", "");
    const at = "Upload job › Send it";
    const { to, lost } = moveNode(DOC, at, { under: "" }, other);
    expect(tree(to!)[0]).toBe("Legend: ① must read");
    expect(readNode("b.md", to!, "Send it").must).toBe(true);
    expect(lost).toEqual([]);
    const later = other.replace("Tiers\n└", "Legend: ① later\nTiers\n└");
    expect(() => moveNode(DOC, at, { under: "" }, later)).toThrow(
      '① is "must read" where it is and "later" where it goes'
    );
  });

  test("moved out from under a must-read node, it's said to be must-read no more", () => {
    const out = moveNode(DOC, "Failed:2", { under: "Nightly retry" });
    expect(out.lost).toEqual(["must-read, from a node above it"]);
    expect(moveNode(DOC, "Failed:2", { before: "Failed:1" }).lost).toEqual([]);
  });

  test("taken out with all under it and their sections; the last under a root stays", () => {
    const out = deleteNode(DOC, "Pick the batch");
    expect(out.sections).toEqual(["Slow tier"]);
    expect(tree(out.md)[2]).toBe(
      "├── 2. ① Send it → `send()` (src/upload.ts#send)"
    );
    expect(heads(out.md)).toEqual(["", "Send it"]);
    const one = t("# A", "", "```tree", "a", "└── b", "```", "");
    expect(() => deleteNode(one, "b")).toThrow("delete the doc instead");
  });
});

test("two sections under one heading are one: read, set, renamed, moved and taken out together", () => {
  const twice = `${DOC}\n## Slow tier\n\nAt night too.\n`;
  const said = sectionIn(twice, "Slow tier");
  expect(said).toBe("It costs more.\n\nAt night too.");
  const set = setSection(twice, "Slow tier", said);
  expect(sectionIn(set, "Slow tier")).toBe(said);
  expect(heads(set)).toEqual(["", "Slow tier", "Send it"]);
  expect(heads(setSection(twice, "Slow tier", ""))).toEqual(["", "Send it"]);
  const named = setNode(twice, "Slow tier", { label: "Cold tier" }).md;
  expect(sectionIn(named, "Cold tier")).toBe(said);
  expect(heads(deleteNode(twice, "Slow tier").md)).toEqual(["", "Send it"]);
  const moved = moveNode(twice, "Slow tier", { under: "Nightly retry" }).md;
  expect(sectionIn(moved, "Slow tier")).toBe(said);
  expect(heads(moved)).toEqual(["", "Send it", "Slow tier"]);
});

test("a section's node by a name that says where it is, when a heading can name it", () => {
  expect(sectionLabel(DOC, "Upload job › Send it")).toBe("Send it");
  expect(sectionLabel(DOC, "Pick the batch › Slow tier")).toBe("Slow tier");
  expect(sectionLabel(DOC, "an old heading")).toBe("an old heading");
  expect(() => sectionLabel(DOC, "Nightly retry › Send it")).toThrow(
    "another node's first"
  );
});

test("a legend set, changed and taken away, the tree as it was", () => {
  const none = setLegend(DOC, "");
  expect(tree(none)[0]).toBe("Upload job (src/upload.ts)");
  expect(setLegend(none, "① must read")).toBe(DOC);
  expect(tree(setLegend(DOC, "Legend: ① must read · ② later"))[0]).toBe(
    "Legend: ① must read · ② later"
  );
  expect(() => setLegend(DOC, "must read")).toThrow("a legend names markers");
});
