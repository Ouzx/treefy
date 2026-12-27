import { describe, expect, test } from "vitest";

import { checksOf, chipsIn, label, parse, review } from "../src";
import { io, branch, commit, git, repo, t } from "./fixture";
import { JOB, doc, NODES, base, SEND, flags } from "./review-helpers";

/** The repo the test is on; wt reviews one of its branches. */
let dir = "";
const wt = (name: string) => review(io, dir, { kind: "branch", name });

describe("flags: what a machine can tell before anyone reads", () => {
  test("tests, snapshots, a submodule's pointer and .gitmodules need no node, wherever the review runs", async () => {
    const lib = repo({ "lib.ts": "export const a = 1\n" });
    dir = repo({
      "src/job.ts": JOB,
      "docs/job.md": doc(...NODES),
      "src/__snapshots__/job.test.ts.snap": "a\n",
    });
    git(dir, "checkout", "-qb", "wt/sub");
    git(dir, "submodule", "add", "-q", lib, "lib");
    commit(dir, {
      "src/__snapshots__/job.test.ts.snap": "b\n",
      "src/job.test.d.ts": "export {}\n",
      "Tests/AppTests/JobTests.swift": "x\n",
      "App.Tests/JobTests.cs": "x\n",
    });
    git(dir, "checkout", "-q", "main");
    expect(flags(await wt("wt/sub"))).toEqual([]);
  });

  test("a change no node explains; tests and Markdown need no node", async () => {
    dir = repo({
      "src/job.ts": JOB,
      "src/other.ts": "a\n",
      "docs/job.md": doc(...NODES),
      "test/job.test.ts": "x\n",
      "README.md": "r\n",
    });
    branch(dir, "wt/misc", {
      "src/other.ts": "b\n",
      "test/job.test.ts": "y\n",
      "src/job.spec.ts": "z\n",
      "README.md": "s\n",
    });
    const r = await wt("wt/misc");
    expect(r.flags).toEqual([
      {
        kind: "unexplained",
        file: "src/other.ts",
        hunks: [0],
        text: "src/other.ts: 1 hunk no node explains",
      },
    ]);
  });

  test("a node change with no code behind it, once for a new branch of nodes", async () => {
    dir = base();
    branch(dir, "wt/log", {
      "src/job.ts": SEND,
      "docs/job.md": doc(
        "├── 1. pick the batch → src/job.ts#pick",
        "├── 2. send it → src/job.ts#send",
        "│   └── counts the files sent",
        "└── 3. log it → src/job.ts#pick",
        "    └── one line per batch"
      ),
    });
    const r = await wt("wt/log");
    expect(r.flags).toEqual([
      {
        kind: "unbacked",
        doc: "docs/job.md",
        node: "0.2",
        text: "docs/job.md › log it: added, with no code change behind it",
      },
    ]);
  });

  test("a node reworded is one change: the removed line goes with the added line that took its place", async () => {
    const words = doc(
      "├── 1. pick the batch → src/job.ts#pick",
      "└── 2. send them → src/job.ts#send"
    );
    dir = base();
    branch(dir, "wt/words", { "docs/job.md": words });
    expect(flags(await wt("wt/words"))).toEqual([
      "docs/job.md › send them: changed, with no code change behind it",
    ]);
    branch(dir, "wt/both", { "docs/job.md": words, "src/job.ts": SEND });
    expect(flags(await wt("wt/both"))).toEqual([]);
  });

  test("a node that got another name is one flag, as is one that only moved; one replaced by another is two", async () => {
    const to = (...kids: string[]) =>
      doc("├── 1. pick the batch → src/job.ts#pick", ...kids);
    dir = repo({
      "src/job.ts": JOB,
      "docs/job.md": to(
        "├── From PAID → refused",
        "│   └── said once",
        "├── Late → a line in the log",
        "└── 2. send it → src/job.ts#send"
      ),
    });
    branch(dir, "wt/names", {
      "docs/job.md": to(
        "├── From PAID or LOST → refused",
        "├── 2. send it → src/job.ts#send",
        "│   └── said once",
        "└── Lost → no one looks for it"
      ),
    });
    expect(flags(await wt("wt/names"))).toEqual([
      "docs/job.md › Late: removed, with no code change behind it",
      "docs/job.md › From PAID or LOST: changed, with no code change behind it",
      "docs/job.md › said once: changed, with no code change behind it",
      "docs/job.md › Lost: added, with no code change behind it",
    ]);
  });

  test("under a reworded parent, a reworded child pairs with its new words too", async () => {
    dir = base();
    const words = t(
      "# Uploads",
      "",
      "```text",
      "Upload jobs (src/job.ts)",
      "├── 1. pick the batch → src/job.ts#pick",
      "└── 2. send it → src/job.ts",
      "```",
      ""
    );
    branch(dir, "wt/retry", {
      "src/job.ts": `${JOB}export function retry() {\n  return 3\n}\n`,
      "docs/job.md": words,
    });
    expect(flags(await wt("wt/retry"))).toEqual([]);
  });

  test("a stale reference: a file, symbol, line, tree doc or node that is not there", async () => {
    dir = base();
    const kids = [
      "├── 1. pick the batch → src/job.ts#pick",
      "├── 2. send it → src/job.ts#send",
      "├── gone → src/gone.ts#x",
      "├── nope → src/job.ts#nope",
      "├── far → src/job.ts:99",
      "├── see [[missing]]",
      "└── see [[job#nowhere]]",
    ];
    branch(dir, "wt/refs", { "docs/job.md": doc(...kids) });
    expect(flags(await wt("wt/refs"), "stale")).toEqual([
      "docs/job.md › gone: src/gone.ts#x: no such file",
      "docs/job.md › nope: src/job.ts#nope: no nope in src/job.ts",
      "docs/job.md › far: src/job.ts:99: src/job.ts has 8 lines",
      "docs/job.md › see [[missing]]: [[missing]]: no tree doc missing",
      "docs/job.md › see [[job#nowhere]]: [[job#nowhere]]: no nowhere in docs/job.md",
    ]);
  });

  test("code that a doc the change left alone still names is checked too", async () => {
    dir = base();
    branch(dir, "wt/rename", {
      "src/job.ts": JOB.replace("function send", "function push"),
    });
    const r = await wt("wt/rename");
    expect(r.links.map((l) => l.node)).toEqual(["0.1"]);
    expect(flags(r)).toEqual([
      "docs/job.md › send it: src/job.ts#send: no send in src/job.ts",
    ]);
  });

  test("a function moved out of the file its node names is stale, though that file still calls it over several lines", async () => {
    dir = base();
    branch(dir, "wt/move", {
      "src/job.ts": JOB.replace(
        t(
          "export function send(batch: string[]) {",
          "  for (const file of batch) upload(file)",
          "  return batch.length",
          "}"
        ),
        t(
          "export function run(batch: string[]) {",
          "  send(",
          "    batch,",
          "  )",
          "}"
        )
      ),
      "src/send.ts": t(
        "export function send(batch: string[]) {",
        "  return batch.length",
        "}",
        ""
      ),
    });
    expect(flags(await wt("wt/move"), "stale")).toEqual([
      "docs/job.md › send it: src/job.ts#send: no send in src/job.ts",
    ]);
  });

  test("an edit to the doc comment above a symbol is that symbol's change", async () => {
    dir = base();
    branch(dir, "wt/doc", {
      "src/job.ts": JOB.replace(
        "export function send",
        t("/** Sends each file. */", "export function send")
      ),
    });
    const r = await wt("wt/doc");
    expect(r.links.map((l) => [l.node, l.by])).toEqual([["0.1", "symbol"]]);
    expect(r.flags).toEqual([]);
  });

  test("a section that names no node", async () => {
    dir = base();
    branch(dir, "wt/sec", {
      "src/job.ts": SEND,
      "docs/job.md": `${doc(...NODES)}\n## send it\n\nUp to 5.\n\n## sending\n\nOld words.\n`,
    });
    expect(flags(await wt("wt/sec"))).toEqual([
      'docs/job.md: the section "sending" names no node',
    ]);
  });

  test("a node that names no code and only attaches other trees is navigation: it needs no code behind it", async () => {
    const index = (...kids: string[]) =>
      t("# Docs", "", "```text", "Docs", ...kids, "```", "");
    dir = repo({
      "src/job.ts": JOB,
      "docs/index.md": index("└── uploads → [[docs/job]]"),
      "docs/job.md": doc(...NODES),
    });
    const retry = t(
      "# Retry",
      "```text",
      "Retry",
      "└── again → src/job.ts#send",
      "```",
      ""
    );
    branch(dir, "wt/nav", {
      "docs/index.md": index(
        "├── uploads → [[docs/job]]",
        "└── retries → [[docs/retry]]"
      ),
      "docs/retry.md": retry,
      "src/job.ts": SEND,
    });
    expect(flags(await wt("wt/nav"))).toEqual([]);
  });
});

test("a node whose links alone changed needs no code behind it: what they name got another name; one whose words changed too does", async () => {
  const night = (line: string, words: string) =>
    t(
      "# Nights",
      "",
      "```tree",
      "Each night",
      `├── ${line}`,
      "│     once more, no more",
      "└── sleep",
      "```",
      "",
      "## sleep",
      "",
      words,
      ""
    );
  const dir = repo({
    "docs/job.md": doc(...NODES),
    "src/job.ts": JOB,
    "docs/night.md": night(
      "send again ← see [[docs/job#send it]]",
      "As [[docs/job#send it]] has it."
    ),
  });
  const renamed = NODES.map((l) => l.replace("send it", "ship it"));
  const read = async (name: string, line: string, words: string) => {
    branch(dir, name, {
      "docs/job.md": doc(...renamed),
      "docs/night.md": night(line, words),
    });
    const r = await review(io, dir, { kind: "branch", name });
    return flags(r, "unbacked").filter((f) => f.startsWith("docs/night.md"));
  };
  expect(
    await read(
      "wt/links",
      "send again ← see [[docs/job#ship it]]",
      "As [[docs/job#ship it]] has it."
    )
  ).toEqual([]);
  expect(
    await read(
      "wt/words",
      "send again → twice ← see [[docs/job#ship it]]",
      "As [[docs/job#ship it]] says."
    )
  ).toEqual([
    "docs/night.md › send again: changed, with no code change behind it",
    "docs/night.md › sleep: changed, with no code change behind it",
  ]);
});

test("a node whose words only became chips or code, or stopped being so, needs no code behind it; one that says another thing, or says it elsewhere, does", async () => {
  const LAST = "Never twice:\n\n```sh\nrun `PAID`\n```";
  const orders = (line: string, words = "Then it is LATE.", more = LAST) =>
    t(
      "# Orders",
      "",
      "```tree",
      "Legend: ① must read",
      "Orders",
      "├── By van",
      `├── ${line}`,
      "│     as `LOST` is",
      "└── By post",
      "```",
      "",
      `## ${label(parse(`Orders\n└── ${line}`).roots[0]!.children[0]!)}`,
      "",
      words,
      "",
      more,
      ""
    );
  const LINE = "From PAID → PATCH /orders/{id}, `409`";
  const CHIPS = 'From state#PAID → http#"PATCH /orders/{id}", http#409';
  const dir = repo({
    "docs/plain.md": orders(LINE),
    "docs/chips.md": orders(CHIPS, "Then it is state#LATE."),
  });
  const read = async (doc: "plain" | "chips", text: string) => {
    const name = `wt/${++n}`;
    branch(dir, name, { [`docs/${doc}.md`]: text });
    const r = await review(io, dir, { kind: "branch", name });
    return {
      asks: flags(r, "unbacked").length,
      // The same test says what is one thing to check with every other whose chips alone changed
      words: checksOf(r).some((c) => !c.chips),
      chips: !!chipsIn(r),
    };
  };
  let n = 0;
  const chips = orders(CHIPS, "Then it is state#LATE.");
  for (const [doc, text] of [
    ["plain", chips],
    ["chips", orders(LINE)],
    ["plain", orders(LINE).replace("`LOST`", "state#LOST")],
  ] as const) {
    expect(await read(doc, text)).toEqual({
      asks: 0,
      words: false,
      chips: true,
    });
  }
  for (const [line, words, more] of [
    ["From state#PAID or later → PATCH /orders/{id}, `409`"],
    ["① From state#PAID → PATCH /orders/{id}, `409`"],
    ["From state#PAID → PATCH /orders/{id}, http#410"],
    ["From PAID state#PAID → PATCH /orders/{id}, `409`"],
    ["From state#PAID → PATCH /orders/{id}, `409` #`if (paid)`"],
    [LINE, "Then it is state#LATE, twice."],
    // Code in a fence is as written: a backtick there is its own
    [LINE, undefined, LAST.replace("`PAID`", "PAID")],
  ] as const) {
    expect(await read("plain", orders(line, words, more))).toEqual({
      asks: 1,
      words: true,
      chips: false,
    });
  }
  expect(
    await read(
      "plain",
      chips
        .replace("├── By van\n", "")
        .replace("└── By post", "├── By van\n└── By post")
    )
  ).toMatchObject({ asks: 1, words: true });
});

test("the same words with a chip of another kind, or with a marker or a link that is one no more, say another thing", async () => {
  const doc = (line: string) =>
    t(
      "# Orders",
      "",
      "```tree",
      "Legend: ① must read",
      "Orders",
      `├── ${line}`,
      "└── Late",
      "```",
      ""
    );
  for (const [was, now, asks] of [
    ["Writes table#orders", "Writes event#orders", 1],
    ["Pay → ① charged once", "Pay → `①` charged once", 1],
    // On either side it's navigation, which needs no code: a change to read all the same
    ["Pay → as [[docs/a]] says", "Pay → as `[[docs/a]]` says", 0],
    [
      "Writes table#orders, reads event#orders",
      "Writes event#orders, reads table#orders",
      1,
    ],
  ] as const) {
    for (const [a, b] of [
      [was, now],
      [now, was],
    ] as const) {
      const dir = repo({ "docs/a.md": doc(a) });
      branch(dir, "wt/kind", { "docs/a.md": doc(b) });
      const r = await review(io, dir, { kind: "branch", name: "wt/kind" });
      expect(flags(r, "unbacked"), b).toHaveLength(asks);
      expect(chipsIn(r), b).toBeUndefined();
      expect(checksOf(r).map((c) => !!c.must)).toEqual(
        [a, b].map(() => a.includes("①"))
      );
    }
  }
});

test("a leader's dots line a name up and say nothing: beside a longer one, a word made a chip changes how many there are", async () => {
  const doc = (name: string) =>
    t(
      "# Orders",
      "",
      "```tree",
      "Orders",
      `├── ${name} ... goods go out`,
      "└── Something longer beside it ... kept",
      "```",
      ""
    );
  const dir = repo({ "docs/a.md": doc("From PAID") });
  branch(dir, "wt/dots", { "docs/a.md": doc("From state#PAID") });
  const r = await review(io, dir, { kind: "branch", name: "wt/dots" });
  expect(r.docs[0]!.tree).toMatch(/-├── From PAID \.{20,} goods/);
  expect(flags(r, "unbacked")).toEqual([]);
  expect(checksOf(r).map((c) => c.chips)).toEqual([true]);
});

test("one of two that share a name went, and the other came under another node: what's behind the new one isn't behind the one that went", async () => {
  const doc = (paid: string[], ship: string[]) =>
    t(
      "# Orders",
      "",
      "```tree",
      "Orders",
      "├── Pay → src/pay.ts#pay",
      ...paid.map((l) => `│   ${l}`),
      "└── Ship → src/ship.ts#ship",
      ...ship.map((l) => `    ${l}`),
      "```",
      ""
    );
  const dir = repo({
    "docs/a.md": doc(["├── Not found → made again", "└── Late"], ["└── Late"]),
    "src/pay.ts": "export const pay = () => 1;\n",
    "src/ship.ts": "export const ship = () => 1;\n",
  });
  const read = async (name: string, line: string) => {
    branch(dir, name, {
      "docs/a.md": doc(["└── Late"], [`├── ${line}`, "└── Late"]),
      "src/ship.ts": "export const ship = () => 2;\n",
    });
    return flags(await review(io, dir, { kind: "branch", name }), "unbacked");
  };
  expect(await read("wt/other", "Not found → http#410")).toEqual([
    "docs/a.md › Not found: removed, with no code change behind it",
  ]);
  // The same words, a chip apart, are the same node, which the code it went to is behind
  expect(await read("wt/moved", "`Not found` → made again")).toEqual([]);
});
