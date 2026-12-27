import { describe, expect, test } from "vitest";

import {
  changeMark,
  checksOf,
  docsNaming,
  mustNodes,
  mustReads,
  review,
} from "../src";
import { branch, io, repo, t } from "./fixture";

/** The repo the test is on; wt reviews one of its branches. */
let dir = "";
const wt = (name: string) => review(io, dir, { kind: "branch", name });

describe("must read: the changes a must-read node explains", () => {
  test("a hunk a link ties to a must-read node, or one under it, is must-read, by its change's mark; the rest aren't", async () => {
    const fn = (name: string) =>
      t(`export function ${name}() {`, "  return 1", "}", "");
    dir = repo({
      "src/pay.ts": fn("charge"),
      "src/log.ts": fn("log"),
      "docs/pay.md": t(
        "# Pay",
        "",
        "```tree",
        "Legend: ① must read",
        "Pay",
        "├── charge the card ① → src/pay.ts#charge",
        "└── log it → src/log.ts#log",
        "```",
        ""
      ),
    });
    const two = (name: string) => fn(name).replace("1", "2");
    branch(dir, "wt/two", {
      "src/pay.ts": two("charge"),
      "src/log.ts": two("log"),
    });
    const r = await wt("wt/two");
    const pay = r.files.find((f) => f.path === "src/pay.ts")!;
    expect(r.files).toHaveLength(2);
    expect([...mustReads(r)]).toEqual([changeMark(pay, 0)]);
    // The nodes that name a file say they're must-read, so an agent about to change it knows
    expect(
      (await docsNaming(io, dir, ["src/pay.ts", "src/log.ts"]))[0]!.nodes
    ).toEqual([
      {
        id: "0.0",
        at: "docs/pay.md#charge the card",
        label: "charge the card",
        refs: ["src/pay.ts#charge"],
        must: true,
      },
      {
        id: "0.1",
        at: "docs/pay.md#log it",
        label: "log it",
        refs: ["src/log.ts#log"],
      },
    ]);
    // What there is to check, each with the nodes that explain it, and what the reviewer checked
    const [charge, log] = checksOf(r, new Set([changeMark(pay, 0)]));
    expect([charge, log]).toEqual([
      expect.objectContaining({
        file: "src/log.ts",
        done: false,
        lines: [1, 3],
        nodes: ["docs/pay.md#log it"],
      }),
      {
        mark: changeMark(pay, 0),
        done: true,
        must: true,
        file: "src/pay.ts",
        lines: [1, 3],
        nodes: ["docs/pay.md#charge the card"],
      },
    ]);
    expect(mustNodes(r)).toEqual(["docs/pay.md#charge the card"]);
  });

  test("a node whose change is in its doc alone is a check of its own, named as the doc reads after it", async () => {
    const doc = (step: string, words: string) =>
      t(
        "# Pay",
        "",
        "```tree",
        "Legend: ① must read",
        "Pay",
        "├── ① charge the card",
        `└── ${step}`,
        "```",
        "",
        "## charge the card",
        "",
        words,
        ""
      );
    dir = repo({ "docs/pay.md": doc("log it → a line", "Once.") });
    branch(dir, "wt/words", {
      "docs/pay.md": doc("log it → a line a day", "Twice at most."),
    });
    const r = await wt("wt/words");
    expect(checksOf(r)).toEqual([
      {
        mark: expect.stringMatching(/^n:docs\/pay\.md#charge the card:/),
        done: false,
        must: true,
        nodes: ["docs/pay.md#charge the card"],
      },
      {
        mark: expect.stringMatching(/^n:docs\/pay\.md#log it:/),
        done: false,
        nodes: ["docs/pay.md#log it"],
      },
      {
        mark: expect.stringMatching(/^n:docs\/pay\.md#log it:/),
        done: false,
        nodes: ["docs/pay.md#log it"],
      },
    ]);
  });

  test("a node that lost its mark with its name is must-read still, its words before and after and its code, each named as it is now", async () => {
    const doc = (step: string) =>
      t(
        "# Pay",
        "",
        "```tree",
        "Legend: ① must read",
        "Pay",
        `├── ${step} → src/pay.ts#charge`,
        "└── ① log it",
        "```",
        ""
      );
    const pay = (n: number) => `export function charge() {\n  return ${n}\n}\n`;
    dir = repo({ "docs/pay.md": doc("① Charged"), "src/pay.ts": pay(1) });
    branch(dir, "wt/chip", {
      "docs/pay.md": doc("event#charged"),
      "src/pay.ts": pay(2),
    });
    const r = await wt("wt/chip");
    const checks = checksOf(r);
    expect(checks.map((c) => [c.file, c.must, c.gone])).toEqual([
      ["src/pay.ts", true, undefined],
      [undefined, true, undefined],
      [undefined, true, undefined],
    ]);
    expect(new Set(checks.flatMap((c) => c.nodes))).toEqual(
      new Set(["docs/pay.md#event#charged"])
    );
    expect(mustReads(r).size).toBe(1);
    expect(mustNodes(r)).toEqual(["docs/pay.md#event#charged"]);
  });

  test("a doc's new title, or a legend that takes must-read away, is a check on its root, shown with its words; no flag is, nor hides one under it", async () => {
    const doc = (title: string, legend: string[], log = "log it") =>
      t(
        `# ${title}`,
        "",
        "```tree",
        ...legend,
        "Pay",
        "├── charge the card ①",
        `└── ${log}`,
        "```",
        ""
      );
    const LEGEND = ["Legend: ① must read"];
    dir = repo({ "docs/pay.md": doc("Pay", LEGEND) });
    branch(dir, "wt/title", { "docs/pay.md": doc("Pay, never", LEGEND) });
    branch(dir, "wt/legend", { "docs/pay.md": doc("Pay", []) });
    branch(dir, "wt/both", { "docs/pay.md": doc("Pay", [], "log it all") });
    const read = async (name: string) => {
      const r = await wt(name);
      return [
        checksOf(r).map((c) => c.nodes[0]),
        r.docs[0]!.sections.flatMap((s) => s.lines),
        r.flags.map((f) => f.text),
      ];
    };
    const root = "docs/pay.md#Pay";
    expect(await read("wt/title")).toEqual([
      [root],
      ["-# Pay", "+# Pay, never"],
      [],
    ]);
    expect(await read("wt/legend")).toEqual([
      [root],
      ["-Legend: ① must read"],
      [],
    ]);
    expect(await read("wt/both")).toEqual([
      // The one it renames is one thing to check, in one place, though its line before and after are two marks
      [root, "docs/pay.md#log it all", "docs/pay.md#log it all"],
      ["-Legend: ① must read"],
      ["docs/pay.md › log it all: changed, with no code change behind it"],
    ]);
  });

  test("a node with two sections under its label is a check when either changed", async () => {
    const doc = (first: string) =>
      t(
        "# Pay",
        "",
        "```tree",
        "Pay",
        "├── charge",
        "└── log",
        "```",
        "",
        "## charge",
        "",
        first,
        "",
        "## log",
        "",
        "A line.",
        "",
        "## charge",
        "",
        "In cents.",
        ""
      );
    dir = repo({ "docs/pay.md": doc("Once.") });
    branch(dir, "wt/twice", { "docs/pay.md": doc("Twice at most.") });
    expect(checksOf(await wt("wt/twice")).map((c) => c.nodes)).toEqual([
      ["docs/pay.md#charge"],
    ]);
  });
});
