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

  describe("what can't be told is asked, by name, never guessed", () => {
    const of = (rows: string[], ...rest: string[]) =>
      doc(["Tea", ...rows], ...rest);
    const both = (b: string, o: string, t: string) => mergeDocs(b, o, t)!.both;

    test("two new sections of one name, whose paragraphs would run into each other", () => {
      const base = of(["└── Steep"]);
      const says = (...words: string[]) =>
        of(["└── Steep"], "", "## Steep", "", ...words);
      expect(
        both(base, says("One.", "", "Two."), says("Three.", "", "Four."))
      ).toEqual(["Steep"]);
      // And two paragraphs each, put in one place among others
      expect(
        mergeLines("A\n\nB", "A\n\nX\n\nY\n\nB", "A\n\nP\n\nQ\n\nB")
      ).toBeUndefined();
      expect(mergeLines("A\n\nB", "A!\n\nB", "A\n\nB!")).toBe("A!\n\nB!");
    });

    test("an order of each side's own", () => {
      const rows = (...names: string[]) =>
        of(names.map((n, i) => `${i === names.length - 1 ? "└" : "├"}── ${n}`));
      expect(
        both(rows("a", "b", "c"), rows("b", "a", "c"), rows("a", "c", "b"))[0]
      ).toMatch(/^the order of /);
    });

    test("one added after a node the other side reworded past knowing", () => {
      const rows = (...names: string[]) =>
        of(names.map((n, i) => `${i === names.length - 1 ? "└" : "├"}── ${n}`));
      expect(
        both(
          rows("boil", "pour", "drink"),
          rows("heat the water", "pour", "drink"),
          rows("boil", "steep", "pour", "drink")
        )[0]
      ).toMatch(/^the order of /);
    });

    test("a node moved to two places, or moved here and taken out there", () => {
      const base = of(["├── a", "├── b", "└── c"]);
      const under = of(["├── a", "│   └── c", "└── b"]);
      expect(both(base, under, of(["├── a", "└── b", "    └── c"]))).toContain(
        "c"
      );
      expect(both(base, under, of(["├── a", "└── b"]))).toContain("c");
      expect(mergeDocs(base, under, base)!.text).toBe(under);
    });

    test("each side taking out what the other left: no tree is left", () => {
      const base = of(["├── a", "└── b"]);
      expect(both(base, of(["└── a"]), of(["└── b"]))).toEqual([
        "all of the tree",
      ]);
    });
  });

  test("steps: numbers that start again stay so; one taken out by each side counts on from the first", () => {
    const rows = ["├── 1. a", "├── 2. b", "├── 1. c", "└── 2. d"];
    const base = doc(["Tea", ...rows]);
    const ours = base.replace("2. d", "2. d → src/d.ts");
    const theirs = base.replace("1. a", "1. a → src/a.ts");
    const { text } = mergeDocs(base, ours, theirs)!;
    expect(text!.match(/\d(?=\. )/g)).toEqual(["1", "2", "1", "2"]);
    const few = (...names: string[]) =>
      doc([
        "Tea",
        ...names.map(
          (n, i) => `${i === names.length - 1 ? "└" : "├"}── ${i + 1}. ${n}`
        ),
      ]);
    expect(
      mergeDocs(
        few("a", "b", "c", "d"),
        few("b", "c", "d"),
        few("a", "b", "c", "d", "e")
      )!.text
    ).toBe(few("b", "c", "d", "e"));
  });

  test("a section added for a node by the name it had goes by the one the other side gave it", () => {
    const base = doc(["Tea", "├── Heat the water → src/boil.ts", "└── Pour"]);
    const { text, both } = mergeDocs(
      base,
      base.replace("Heat the water", "Heat the fresh water"),
      `${base}\n## Heat the water\n\nTo 100.\n`
    )!;
    expect(both).toEqual([]);
    expect(text).toContain("## Heat the fresh water\n\nTo 100.");
  });

  test("a doc whose fence is of tildes is closed by them", () => {
    const wavy = (x: string) => x.replaceAll("```", "~~~");
    const { text } = mergeDocs(
      wavy(BASE),
      wavy(BASE.replace("to 100", "to 95")),
      wavy(BASE.replace("Three", "Four"))
    )!;
    expect(text).toBe(
      wavy(BASE.replace("to 100", "to 95").replace("Three", "Four"))
    );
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
