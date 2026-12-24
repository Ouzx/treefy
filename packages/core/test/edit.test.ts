import { describe, expect, test } from "vitest";

import { newDoc, setSection, setTitle, setTree, treeDoc } from "../src";
import { slow } from "./fixture";
import { t } from "./shape";

/** A tree given messy, and as Tidy draws it. */
const MESSY = t(
  "Upload job",
  "├──  1. pick the batch ... fast pool first",
  "\t     the oldest first",
  "└── 2. send it ...... up to 5",
  ""
);
const TIDY = t(
  "Upload job",
  "├── 1. pick the batch ... fast pool first",
  "│     the oldest first",
  "└── 2. send it .......... up to 5"
);

const DOC = t(
  "# Uploads",
  "",
  "```tree Why uploads retry",
  "Upload job",
  "└── 1. send it",
  "```",
  "",
  "The root's words.",
  "",
  "## pick the batch ##",
  "",
  "The fast pool first.",
  "",
  "```md",
  "## not a section",
  "```",
  "",
  "## send it",
  "Up to 5 at once.",
  ""
);

describe("doc edit: a tree doc's tree set from a given tree", () => {
  test("the tree block becomes the given tree as Tidy draws it, inside the doc's own fence lines; everything else stays byte for byte", () => {
    expect(setTree(DOC, MESSY)).toBe(
      DOC.replace(t("Upload job", "└── 1. send it"), TIDY)
    );
  });

  test("the given tree may be fenced or plain", () => {
    expect(setTree(DOC, t("```tree", MESSY, "```"))).toBe(setTree(DOC, MESSY));
    expect(
      setTree(DOC, t("Words around it.", "", "```text", MESSY, "```", "More."))
    ).toBe(setTree(DOC, MESSY));
  });

  test("a CRLF doc keeps its line endings, the new tree's lines written with them", () => {
    const crlf = DOC.replaceAll("\n", "\r\n");
    expect(setTree(crlf, MESSY)).toBe(
      setTree(DOC, MESSY).replaceAll("\n", "\r\n")
    );
  });

  test("inside an indented fence, the tree's lines are indented as its fence is, so they read back the same", () => {
    const doc = t(
      "# Uploads",
      "",
      "  ```tree",
      "  Old",
      "  └── old",
      "  ```",
      ""
    );
    const out = setTree(doc, MESSY);
    expect(out).toBe(
      t(
        "# Uploads",
        "",
        "  ```tree",
        ...TIDY.split("\n").map((l) => `  ${l}`),
        "  ```",
        ""
      )
    );
    expect(treeDoc(out)?.tree).toBe(t("```tree", TIDY, "```"));
  });

  test("it refuses a file that isn't a tree doc, no tree given, more than one, and a diff tree", () => {
    expect(() =>
      setTree(t("# Uploads", "", "Words, no tree.", ""), MESSY)
    ).toThrow(
      'not a tree doc: it starts with a "# <title>" line, then its tree in a fence'
    );
    expect(() => setTree(DOC, "Words, no tree.\n")).toThrow(
      "no tree given: a tree's lines start with ├── or └──, fenced or not"
    );
    expect(() =>
      setTree(DOC, t("```tree", MESSY, "```", "", "```tree", MESSY, "```"))
    ).toThrow("2 trees given: give one");
    expect(() =>
      setTree(
        DOC,
        t("```diff", " Upload job", "-└── 1. send it", "+└── 2. send it", "```")
      )
    ).toThrow("a diff tree given: write the tree as it should read");
  });

  test("it refuses a doc whose tree is a diff tree: its lines say what changed, which a tree written in it would drop", () => {
    const diffDoc = t(
      "# Uploads",
      "",
      "```diff",
      " Upload job",
      "-└── 1. send it",
      "+└── 2. send it",
      "```",
      ""
    );
    expect(() => setTree(diffDoc, MESSY)).toThrow(
      "the tree is a diff tree: edit its lines by hand"
    );
  });
});

describe("doc edit --title: a tree doc's title", () => {
  test("the title line becomes # and the title; everything else stays byte for byte, a CRLF doc's line endings too", () => {
    expect(setTitle(DOC, " Retries ")).toBe(
      DOC.replace("# Uploads", "# Retries")
    );
    const closed = DOC.replace("# Uploads", "  # Uploads ##");
    expect(setTitle(closed, "Retries")).toBe(
      DOC.replace("# Uploads", "# Retries")
    );
    // A title that ends in a # keeps it, a closing # after it, so it reads back as itself
    expect(treeDoc(setTitle(DOC, "C #"))?.title).toBe("C #");
    expect(treeDoc(newDoc("C #", "C\n└── a"))?.title).toBe("C #");
    const crlf = DOC.replaceAll("\n", "\r\n");
    expect(setTitle(crlf, "Retries")).toBe(
      DOC.replace("# Uploads", "# Retries").replaceAll("\n", "\r\n")
    );
  });

  test("it refuses a title that isn't one line of words, and a file that isn't a tree doc", () => {
    expect(() => setTitle(DOC, " ")).toThrow("the title is one line of words");
    expect(() => setTitle(DOC, "Re\ntries")).toThrow(
      "the title is one line of words"
    );
    expect(() => setTitle("# Uploads\n\nWords.\n", "Retries")).toThrow(
      "not a tree doc"
    );
  });
});

describe("doc add: a new tree doc", () => {
  test("its title, then the given tree in a tree fence as Tidy draws it", () => {
    const md = newDoc("Uploads", MESSY);
    expect(md).toBe(t("# Uploads", "", "```tree", TIDY, "```", ""));
    expect(treeDoc(md)).toEqual({
      title: "Uploads",
      tree: t("```tree", TIDY, "```"),
      sections: [],
    });
  });

  test("it refuses a title that isn't one line of words, and a tree that isn't one", () => {
    expect(() => newDoc(" ", MESSY)).toThrow("the title is one line of words");
    expect(() => newDoc("Up\nloads", MESSY)).toThrow(
      "the title is one line of words"
    );
    expect(() => newDoc("Uploads", "")).toThrow("no tree given");
  });
});

describe("section set: a node's section", () => {
  const TREE = t(
    "```tree",
    "Upload job",
    "├── 1. pick the batch ... fast first",
    "├── 2. send it → done",
    "└── 3. retry ← see [[retry]]",
    "```"
  );
  const doc = (...sections: string[]) =>
    t("# Uploads", "", TREE, "", "The root's words.", "", ...sections);

  test("a new section goes before the first section of a node that comes after its node", () => {
    expect(
      setSection(
        doc(
          "## pick the batch",
          "",
          "Fast.",
          "",
          "## retry",
          "",
          "Thrice.",
          ""
        ),
        "send it",
        "Up to 5.\n"
      )
    ).toBe(
      doc(
        "## pick the batch",
        "",
        "Fast.",
        "",
        "## send it",
        "",
        "Up to 5.",
        "",
        "## retry",
        "",
        "Thrice.",
        ""
      )
    );
  });

  test("with no section of a later node, at the end; a section that names no node doesn't count", () => {
    expect(
      setSection(
        doc(
          "## pick the batch",
          "",
          "Fast.",
          "",
          "## old",
          "",
          "Gone.",
          "",
          ""
        ),
        "retry",
        "\nThrice.\n\n"
      )
    ).toBe(
      doc(
        "## pick the batch",
        "",
        "Fast.",
        "",
        "## old",
        "",
        "Gone.",
        "",
        "## retry",
        "",
        "Thrice.",
        ""
      )
    );
    expect(setSection(doc(), "retry", "Thrice.")).toBe(
      doc("## retry", "", "Thrice.", "")
    );
  });

  test("a node's section is replaced: its heading as written, the words given, the rest byte for byte", () => {
    expect(
      setSection(
        doc(
          "## pick the batch ##",
          "Fast.",
          "",
          "```md",
          "## not a section",
          "```",
          "## retry",
          "Thrice."
        ),
        "pick   the batch",
        "The oldest first.\n\n### Why\nSlots run out."
      )
    ).toBe(
      doc(
        "## pick the batch ##",
        "",
        "The oldest first.",
        "",
        "### Why",
        "Slots run out.",
        "",
        "## retry",
        "Thrice."
      )
    );
  });

  test("nothing given removes it, where it is or at the end, and a section whose heading names no node goes the same way", () => {
    const three = doc(
      "## pick the batch",
      "",
      "Fast.",
      "",
      "## old",
      "",
      "Gone.",
      "",
      "## retry",
      "",
      "Thrice.",
      ""
    );
    expect(setSection(three, "old", "")).toBe(
      doc("## pick the batch", "", "Fast.", "", "## retry", "", "Thrice.", "")
    );
    expect(setSection(three, "retry", " \n")).toBe(
      doc("## pick the batch", "", "Fast.", "", "## old", "", "Gone.", "")
    );
    expect(setSection(three, "send it", "")).toBe(three);
  });

  test("a CRLF doc keeps its line endings", () => {
    const crlf = doc("## retry", "", "Thrice.", "").replaceAll("\n", "\r\n");
    expect(setSection(crlf, "send it", "Up to 5.\n")).toBe(
      doc(
        "## send it",
        "",
        "Up to 5.",
        "",
        "## retry",
        "",
        "Thrice.",
        ""
      ).replaceAll("\n", "\r\n")
    );
  });

  test("a CRLF doc with many blank lines in a row is written as fast as any", () => {
    const crlf = (md: string) => md.replaceAll("\n", "\r\n");
    const gap = "\n".repeat(28);
    const md = crlf(doc("## pick the batch", "", `One.${gap}Two.`, ""));
    const started = performance.now();
    expect(setSection(md, "retry", "Thrice.")).toBe(
      `${md}${crlf("\n## retry\n\nThrice.\n")}`
    );
    expect(performance.now() - started).toBeLessThan(1000 * slow);
  });

  test("no label sets the root's words, the ones between the tree and the first section, the rest byte for byte", () => {
    const words = (...root: string[]) =>
      t("# Uploads", "", TREE, ...root, "## retry", "", "Thrice.", "");
    expect(
      setSection(words("", "The root's words.", ""), "", "\nNew words.\n\n")
    ).toBe(words("", "New words.", ""));
    expect(setSection(words(""), " ", "New words.")).toBe(
      words("", "New words.", "")
    );
    expect(setSection(t("# Uploads", "", TREE, ""), "", "New words.")).toBe(
      t("# Uploads", "", TREE, "", "New words.", "")
    );
    expect(setSection(t("# Uploads", "", TREE), "", "New words.")).toBe(
      t("# Uploads", "", TREE, "", "New words.", "")
    );
    const crlf = (md: string) => md.replaceAll("\n", "\r\n");
    expect(setSection(crlf(words("")), "", "New words.")).toBe(
      crlf(words("", "New words.", ""))
    );
  });

  test("no label and no words remove the root's words; a doc with none stays as it is", () => {
    expect(setSection(doc("## retry", "", "Thrice.", ""), "", " \n")).toBe(
      t("# Uploads", "", TREE, "", "## retry", "", "Thrice.", "")
    );
    expect(setSection(doc(), "", "")).toBe(t("# Uploads", "", TREE, ""));
    const none = t("# Uploads", "", TREE, "", "", "## retry", "Thrice.");
    expect(setSection(none, "", "")).toBe(none);
  });

  test("a label ending in # is written so its heading reads back as the label: set again, it replaces its section", () => {
    const md = t(
      "# Uploads",
      "",
      "```tree",
      "Upload job",
      "└── 1. send it #",
      "```",
      ""
    );
    const once = setSection(md, "send it #", "Words.");
    expect(treeDoc(once)?.sections).toEqual([
      { heading: "send it #", body: "Words." },
    ]);
    expect(setSection(once, "send it #", "More.")).toBe(
      once.replace("Words.", "More.")
    );
  });

  test("it refuses words that would take in or split the doc's sections: a fence never closed, a ## heading outside one", () => {
    const md = doc("## retry", "", "```sh", "again", "```", "");
    for (const label of ["send it", ""]) {
      expect(() => setSection(md, label, "How:\n\n```sh\nsend")).toThrow(
        "a code fence in the words is never closed, so it would take in the sections after it"
      );
      expect(() =>
        setSection(md, label, "Once.\n\n## Rules\n\nTwice.")
      ).toThrow(
        'the words hold the heading "## Rules", which starts a section of its own: write it as ### here, or set that section by its node\'s label'
      );
    }
    // What a closed fence holds is no heading, nor is a deeper one a section
    const kept = "### Rules\n\n~~~md\n## Rules\n```\n~~~";
    expect(treeDoc(setSection(md, "send it", kept))?.sections).toEqual([
      { heading: "", body: "The root's words." },
      { heading: "send it", body: kept },
      { heading: "retry", body: "```sh\nagain\n```" },
    ]);
  });

  test("it refuses words for a label no node has, and a file that isn't a tree doc", () => {
    expect(() => setSection(doc(), "nope", "Words.")).toThrow(
      'no node "nope" in its tree'
    );
    expect(() =>
      setSection("# Uploads\n\nWords.\n", "send it", "Words.")
    ).toThrow("not a tree doc");
  });
});
