import { describe, expect, test } from "vitest";

import {
  flagIds,
  label,
  parse,
  partLines,
  review,
  textOf,
  unplaced,
} from "../src";
import { spans } from "../src/spans";
import { branch, io, repo, t } from "./fixture";
import { doc, flags } from "./review-helpers";

/** A case of an algorithm names its part of the function by the code's own words: `#` and them in backticks (ADR-163). */
const JOB = t(
  "const LIMIT = 3;",
  "",
  "/** Sends a batch. */",
  "export function send(batch: string[], tries = 0) {",
  "  if (!batch.length) {",
  "    return;",
  "  }",
  "  // The slots are few",
  "  if (tries > LIMIT) {",
  "    alert(batch);",
  "    release(batch);",
  "  } else if (batch.length > 10) {",
  "    split(batch).forEach((b) => send(b));",
  "  } else {",
  "    upload(batch).catch(() =>",
  "      send(batch, tries + 1)",
  "    );",
  "  }",
  "  return;",
  "}",
  "",
  "export function drop(batch: string[]) {",
  "  if (!batch.length) {",
  "    return;",
  "  }",
  "}",
  ""
);

describe("a part's words, on a line of a tree or in a section", () => {
  test("# and code in backticks is a part, its text whole; code after a word or a path keeps its #", () => {
    expect(spans("nothing to send #`if (!batch.length)` → done")).toEqual([
      { kind: "text", text: "nothing to send " },
      {
        kind: "part",
        text: "#`if (!batch.length)`",
        words: "if (!batch.length)",
      },
      { kind: "arrow", text: " → " },
      { kind: "outcome", spans: [{ kind: "text", text: "done" }] },
    ]);
    expect(spans("C#`x`").map((s) => s.kind)).toEqual(["text", "code"]);
    for (const line of ["a #`b` c", "#`b`", "(#`b`)", "`a`#`b`"]) {
      expect(textOf(spans(line))).toBe(line);
    }
  });

  test("it is no word of the node's name", () => {
    const [root] = parse("job\n└── An empty batch #`if (!batch.length)`").roots;
    expect(label(root!.children[0]!)).toBe("An empty batch");
  });
});

describe("the lines a part's words start: a statement, or a block to where its next branch begins", () => {
  const send: [number, number] = [3, 20];
  const at = (words: string, within = send) => partLines(JOB, words, within);

  test("a block, its closer in it; an else is its own; a comment above isn't", () => {
    expect(at("if (!batch.length)")).toEqual([[5, 7]]);
    expect(at("if (tries > LIMIT)")).toEqual([[9, 11]]);
    expect(at("else if (batch.length > 10)")).toEqual([[12, 13]]);
    expect(at("else {")).toEqual([[14, 18]]);
  });

  test("a statement over several lines is whole; its words read whatever the line breaks and spaces", () => {
    expect(at("upload(batch)")).toEqual([[15, 17]]);
    expect(at("upload( batch ).catch(() => send(")).toEqual([[15, 17]]);
  });

  test("words at a line's start win over the same ones inside another line", () => {
    expect(at("send(batch")).toEqual([[16, 16]]);
    expect(at("split(batch)")).toEqual([[13, 13]]);
    // Not at the start of any: the line that holds them
    expect(at("send(b)")).toEqual([[13, 13]]);
  });

  test("words that start two lines are both, words nowhere in it none, and a name isn't found in a longer one", () => {
    expect(at("return")).toEqual([
      [6, 6],
      [19, 19],
    ]);
    expect(at("if (!batch.length)", [1, 27])).toHaveLength(2);
    expect(at("if (tries > LIM")).toEqual([]);
    expect(at("wait()")).toEqual([]);
    expect(at("")).toEqual([]);
  });

  test("a comment that says the words is no place of theirs, unless they are the comment's own", () => {
    const text = t(
      "// then release(batch) frees the slots",
      "await release(batch);",
      "# if (a) stop"
    );
    expect(partLines(text, "release(batch)", [1, 3])).toEqual([[2, 2]]);
    expect(partLines(text, "if (a)", [1, 3])).toEqual([]);
    expect(partLines(text, "// then release", [1, 3])).toEqual([[1, 1]]);
  });

  test("a do's end is its own while, an object's its own closer, whatever follows it there, and Python's elif another block", () => {
    expect(
      partLines(
        "const MOST = {\n  a: 1,\n} as const;\nc();",
        "const MOST",
        [1, 4]
      )
    ).toEqual([[1, 3]]);
    expect(
      partLines("do {\n  a();\n} while (b);\nc();", "do {", [1, 4])
    ).toEqual([[1, 3]]);
    expect(
      partLines(
        "def f():\n    if a:\n        b()\n    elif c:\n        d()",
        "if a",
        [1, 5]
      )
    ).toEqual([[2, 3]]);
  });
});

const CASES = (...kids: string[]) =>
  doc(
    "└── send it → src/job.ts#send",
    ...kids.map((k, i) => `    ${i === kids.length - 1 ? "└──" : "├──"} ${k}`)
  );
const wt = (dir: string) => review(io, dir, { kind: "branch", name: "wt/x" });

describe("cases that don't say where they are: once a function, for their agent to settle", () => {
  test("each changed one with no code and no part under a node that names a function; what the change left, what opens a doc and a whole file's none", async () => {
    const dir = repo({
      "src/job.ts": JOB,
      "docs/wait.md": "# Wait\n\n```tree\nwait\n└── a while\n```\n",
      "docs/job.md": CASES("As it was"),
    });
    branch(dir, "wt/x", {
      "src/job.ts": JOB.replace("LIMIT = 3", "LIMIT = 4"),
      "docs/job.md": `${doc(
        "├── send it → src/job.ts#send",
        "│   ├── As it was",
        "│   ├── Nothing to send",
        "│   ├── Tried too often #`if (tries > LIMIT)`",
        "│   ├── In parts",
        "│   │   └── Each ... on its own",
        "│   └── Waits → [[docs/wait]]",
        "└── by the file"
      )}\n## As it was\n\nMore words now.\n`,
    });
    expect(unplaced(await wt(dir))).toEqual([
      {
        doc: "docs/job.md",
        node: "send it",
        code: ["src/job.ts#send"],
        cases: ["As it was", "Nothing to send", "In parts", "Each"],
      },
    ]);
  });
});

describe("a review's parts: each case's own lines in the function it's of", () => {
  test("by the node above that names the code, in the file after the change, and whether the change touched them", async () => {
    const dir = repo({
      "src/job.ts": JOB,
      "docs/job.md": CASES(
        "Nothing to send #`if (!batch.length)`",
        "Tried too often → alert #`if (tries > LIMIT)`",
        "No part named"
      ),
    });
    branch(dir, "wt/x", {
      "src/job.ts": JOB.replace("    alert(batch);\n", ""),
    });
    const r = await wt(dir);
    expect(r.parts).toEqual([
      {
        doc: "docs/job.md",
        node: "0.0.0",
        ref: "#`if (!batch.length)`",
        file: "src/job.ts",
        side: "+",
        first: 5,
        last: 7,
        changed: false,
      },
      {
        doc: "docs/job.md",
        node: "0.0.1",
        ref: "#`if (tries > LIMIT)`",
        file: "src/job.ts",
        side: "+",
        first: 9,
        last: 10,
        changed: true,
      },
    ]);
    expect(r.flags).toEqual([]);
    // The hunk is still the function's: a part points, it explains nothing by itself
    expect(r.links.map((l) => l.node)).toEqual(["0.0"]);
  });

  test("a case whose own section names other code still has its lines in the function above, unless they're in what it names", async () => {
    const dir = repo({
      "src/job.ts": JOB,
      "src/slots.ts": "export const release = (batch: string[]) => batch;\n",
      "docs/job.md": CASES("Kept"),
    });
    branch(dir, "wt/x", {
      "src/job.ts": JOB.replace("    alert(batch);\n", ""),
      "docs/job.md": `${CASES(
        "Nothing to send #`if (!batch.length)`",
        "Tried too often #`if (tries > LIMIT)`",
        "Nowhere #`wait()`"
      )}\n## Nothing to send\n\n\`src/job.ts#drop\` has the same.\n\n## Tried too often\n\n\`src/slots.ts#release\` gives them back.\n\n## Nowhere\n\n\`src/slots.ts\`\n`,
    });
    const r = await wt(dir);
    expect(r.parts?.map((p) => [p.node, p.file, p.first, p.last])).toEqual([
      ["0.0.1", "src/job.ts", 22, 24],
      ["0.0.2", "src/job.ts", 9, 10],
    ]);
    expect(flags(r, "stale")).toEqual([
      "docs/job.md › Nowhere: #`wait()`: not in src/slots.ts or send of src/job.ts",
    ]);
  });

  test("a case under a case is found in the function named on the line above both, whatever their sections name, and never past it", async () => {
    const dir = repo({
      "src/job.ts": JOB,
      "src/slots.ts": "export const release = (batch: string[]) => batch;\n",
      "docs/job.md": CASES("Kept"),
    });
    branch(dir, "wt/x", {
      "src/job.ts": JOB.replace("    alert(batch);\n", ""),
      "docs/job.md": `${doc(
        "└── send it → src/job.ts#send",
        "    ├── Tried too often #`if (tries > LIMIT)`",
        "    │   ├── The slots go back #`release(batch)`",
        "    │   └── Ends with a slot kept #`if (!batch.length)`",
        "    └── The limit #`const LIMIT`"
      )}\n## Tried too often\n\n\`src/job.ts#LIMIT\` times, and \`src/slots.ts\`.\n\n## Ends with a slot kept\n\nAs \`src/job.ts\` has it.\n`,
    });
    const r = await wt(dir);
    // The whole file has two places for the last one's words, its function one
    expect(r.parts?.map((p) => [p.node, p.first])).toEqual([
      ["0.0.1", 9],
      ["0.0.1.0", 10],
      ["0.0.1.1", 5],
    ]);
    // In the file, but not in the function: no guess
    expect(flags(r, "stale")).toEqual([
      "docs/job.md › The limit: #`const LIMIT`: not in send of src/job.ts",
    ]);
  });

  test("a removed case has its lines in the file before it; one in a section counts as one on a line", async () => {
    const dir = repo({
      "src/job.ts": JOB,
      "docs/job.md": CASES("Tried too often #`if (tries > LIMIT)`", "Else"),
    });
    branch(dir, "wt/x", {
      "src/job.ts": JOB.replace(/if \(tries > LIMIT\)[^]*?\} else if/, "if"),
      "docs/job.md": `${CASES("Else")}\n## Else\n\nIn small ones: #\`if (batch.length > 10)\`.\n`,
    });
    const r = await wt(dir);
    expect(
      r.parts?.map((p) => [p.side, p.first, p.last, p.changed]).toSorted()
    ).toEqual([
      ["+", 9, 10, true],
      ["-", 9, 11, true],
    ]);
    expect(r.flags).toEqual([]);
  });

  test("words that are gone, that fit two places, or that no code is named for: a flag each, none guessed", async () => {
    const dir = repo({ "src/job.ts": JOB, "docs/job.md": CASES("Kept") });
    branch(dir, "wt/x", {
      "src/job.ts": JOB.replace("LIMIT = 3", "LIMIT = 4"),
      "docs/job.md": `${doc(
        "├── send it → src/job.ts#send",
        "│   ├── Waits #`wait()`",
        "│   └── Ends #`return`",
        "└── a note"
      ).replace(" (src/job.ts)", "")}\n## a note\n\n#\`if (x)\`\n`,
    });
    const r = await wt(dir);
    expect(r.parts).toBeUndefined();
    expect(flags(r, "stale")).toEqual([
      "docs/job.md › Waits: #`wait()`: not in send of src/job.ts",
      "docs/job.md › Ends: #`return`: starts 2 places in send of src/job.ts, lines 6 and 19",
      "docs/job.md › a note: #`if (x)`: no code named here or above it to find it in",
    ]);
    expect(new Set(flagIds(r).values()).size).toBe(r.flags.length);
  });

  test("a function that's gone is its own flag, its cases none of theirs", async () => {
    const dir = repo({
      "src/job.ts": JOB,
      "docs/job.md": CASES("Nothing to send #`if (!batch.length)`"),
    });
    branch(dir, "wt/x", {
      "src/job.ts": JOB.replace("function send", "function post"),
    });
    expect(flags(await wt(dir), "stale")).toEqual([
      "docs/job.md › send it: src/job.ts#send: no send in src/job.ts",
    ]);
  });

  test("a change to the code that takes a part's words away flags the doc it left alone", async () => {
    const dir = repo({
      "src/job.ts": JOB,
      "docs/job.md": CASES("Nothing to send #`if (!batch.length)`"),
    });
    branch(dir, "wt/x", {
      "src/job.ts": JOB.replace("if (!batch.length)", "if (batch.length < 1)"),
    });
    expect(flags(await wt(dir))).toEqual([
      "docs/job.md › Nothing to send: #`if (!batch.length)`: not in send of src/job.ts",
    ]);
  });

  test("a node that names a whole file has its cases in that file", async () => {
    const dir = repo({
      "src/job.ts": JOB,
      "docs/job.md": doc("└── The limit #`const LIMIT`"),
    });
    branch(dir, "wt/x", { "src/job.ts": JOB.replace("= 3", "= 4") });
    expect((await wt(dir)).parts).toMatchObject([
      { node: "0.0", first: 1, last: 1, changed: true },
    ]);
  });
});
