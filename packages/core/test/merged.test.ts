import { describe, expect, test } from "vitest";

import { mergeDocs, treeDoc } from "../src";
import { mergeLines } from "../src/merged";

const doc = (tree: string[], ...rest: string[]) =>
  `${["# Tea", "", "```tree", ...tree, "```", ...rest].join("\n")}\n`;
const BASE = doc(
  [
    "Tea",
    "├── 1. Boil → src/boil.ts",
    "│     to 100 °C",
    "└── 2. Steep → src/steep.ts",
  ],
  "",
  "## Steep",
  "",
  "Three minutes."
);

describe("two changes of a tree doc made one, by its nodes (ADR-175)", () => {
  test("each side's new node, both last in the tree, are both kept, the steps counted on, each section with its own", () => {
    const ours = doc(
      [
        "Tea",
        "├── 1. Boil → src/boil.ts",
        "│     to 100 °C",
        "├── 2. Steep → src/steep.ts",
        "└── 3. Pour → src/pour.ts",
      ],
      "",
      "## Steep",
      "",
      "Three minutes.",
      "",
      "## Pour",
      "",
      "Slowly."
    );
    const theirs = doc(
      [
        "Tea",
        "├── 1. Boil → src/boil.ts",
        "│     to 100 °C",
        "├── 2. Steep → src/steep.ts",
        "└── 3. Drink → src/drink.ts",
      ],
      "",
      "## Steep",
      "",
      "Three minutes.",
      "",
      "## Drink",
      "",
      "Hot."
    );
    const { text, both } = mergeDocs(BASE, ours, theirs)!;
    expect(both).toEqual([]);
    expect(text).toBe(
      doc(
        [
          "Tea",
          "├── 1. Boil → src/boil.ts",
          "│     to 100 °C",
          "├── 2. Steep → src/steep.ts",
          "├── 3. Drink → src/drink.ts",
          "└── 4. Pour → src/pour.ts",
        ],
        "",
        "## Steep",
        "",
        "Three minutes.",
        "",
        "## Drink",
        "",
        "Hot.",
        "",
        "## Pour",
        "",
        "Slowly."
      )
    );
  });

  test("one side's node changed, the other's taken out or moved, stand together", () => {
    const ours = BASE.replace("to 100 °C", "to 95 °C");
    const theirs = doc(["Tea", "└── 1. Boil → src/boil.ts", "      to 100 °C"]);
    const { text, both } = mergeDocs(BASE, ours, theirs)!;
    expect(both).toEqual([]);
    expect(text).toBe(
      doc(["Tea", "└── 1. Boil → src/boil.ts", "      to 95 °C"])
    );
    const turned = doc(
      [
        "Tea",
        "├── 1. Steep → src/steep.ts",
        "└── 2. Boil → src/boil.ts",
        "      to 100 °C",
      ],
      "",
      "## Steep",
      "",
      "Three minutes."
    );
    expect(treeDoc(mergeDocs(BASE, ours, turned)!.text!)!.tree).toContain(
      "├── 1. Steep → src/steep.ts\n└── 2. Boil → src/boil.ts\n      to 95 °C"
    );
  });

  test("a node both change in two ways, or one changes and the other takes out, is named, with no text", () => {
    const ours = BASE.replace("to 100 °C", "to 95 °C");
    expect(
      mergeDocs(BASE, ours, BASE.replace("to 100 °C", "to 90 °C"))
    ).toEqual({ both: ["Boil"] });
    expect(
      mergeDocs(
        BASE,
        ours,
        doc(
          ["Tea", "└── 1. Steep → src/steep.ts"],
          "",
          "## Steep",
          "",
          "Three minutes."
        )
      )
    ).toEqual({ both: ["Boil"] });
    // The same change on both sides is one
    expect(mergeDocs(BASE, ours, ours)).toEqual({ both: [], text: ours });
  });

  test("a node one side renames is met by what the other makes of it, its section with it; two new names for one are said", () => {
    const base = BASE.replaceAll("Steep", "Steep the tea");
    const named = BASE.replaceAll("Steep", "Steep the green tea");
    const { text } = mergeDocs(
      base,
      named,
      base.replace("Three minutes.", "Four minutes.")
    )!;
    expect(text).toBe(named.replace("Three minutes.", "Four minutes."));
    expect(
      mergeDocs(base, named, BASE.replaceAll("Steep", "Steep the black tea"))
    ).toEqual({ both: ["Steep the green tea"] });
  });

  test("two records of one number are for someone to number", () => {
    const log = (...more: string[]) =>
      doc(["Log", "├── ADR-1 · Tea → a.ts", ...more]);
    const base = doc(["Log", "└── ADR-1 · Tea → a.ts"]);
    expect(
      mergeDocs(
        base,
        log("└── ADR-2 · Milk → b.ts"),
        log("└── ADR-2 · Sugar → c.ts")
      )
    ).toEqual({ both: ["ADR-2, a number both gave"] });
  });

  test("a section's words: what each adds in one place is kept, ours first; a line both change isn't told", () => {
    const base = "- one\n- two";
    expect(mergeLines(base, `${base}\n- ours`, `${base}\n- theirs`)).toBe(
      "- one\n- two\n- ours\n- theirs"
    );
    expect(mergeLines(base, "- one!\n- two", "- one\n- two!")).toBe(
      "- one!\n- two!"
    );
    expect(mergeLines(base, "- one!\n- two", "- one?\n- two")).toBeUndefined();
    expect(mergeLines(base, "- two", "- one!\n- two")).toBeUndefined();
  });

  test("none for a text that is no tree doc", () => {
    expect(mergeDocs(BASE, "words", "other words")).toBeUndefined();
  });
});
