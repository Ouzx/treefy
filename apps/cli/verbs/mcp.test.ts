import { spawnSync } from "node:child_process";
import { readFileSync, symlinkSync } from "node:fs";

import * as fx from "@treefy/core/test/fixture";
import { t } from "@treefy/core/test/shape";
import { activate, notes, saveNote, tour } from "@treefy/local/shared/notes";
import { describe, expect, test } from "vitest";

import { CLI } from "../shared/fixture";
import { DOC, ISO, note, run, TOUR, workspace } from "../shared/workspace";

/** A call to one of the tools: which, its words, and its text. */
type Call = ["read" | "write", string[], string?];
/** What treefy mcp answers to these calls on a repo, in order: whether each is an error, and its text. */
const calls = (repo: string, list: Call[]) => {
  const done = spawnSync("bun", [CLI, "mcp"], {
    input: list
      .map(([name, words, text], id) =>
        JSON.stringify({
          jsonrpc: "2.0",
          id,
          method: "tools/call",
          params: { name, arguments: { repo, words, text } },
        })
      )
      .join("\n"),
    encoding: "utf-8",
  });
  expect(done.stderr).toBe("");
  return done.stdout
    .trimEnd()
    .split("\n")
    .map((l) => JSON.parse(l).result)
    .map((r) => [r.isError === true, r.content[0].text as string]);
};

test("a file named by an absolute path through a link to the repo is the repo's own", () => {
  const { wt } = workspace();
  const link = `${fx.scratch()}/link`;
  symlinkSync(wt, link);
  const [through] = calls(link, [["read", ["docs", `${link}/src/job.ts`]]]);
  expect(through![1]).toContain("- send it (src/job.ts#send)");
  expect(calls(wt, [["read", ["docs", "src/job.ts"]]])).toEqual([through]);
});

describe("treefy mcp", () => {
  test("two tools, read and write, that run treefy's own commands on the repo each call names, their answers a shell's", () => {
    const { wt, store } = workspace();
    saveNote(store, note("n-1", "s1", 1, { text: "Say why." }));
    activate(store, "s1");
    const answers = calls(wt, [
      ["read", ["notes"]],
      ["write", ["note", "set", "n-1", "--resolve", "--reply", "Said why."]],
      ["write", ["tour", "set"], TOUR],
      ["read", ["tour"]],
      ["write", ["tour", "set"], "No title.\n"],
      ["read", ["review"]],
      ["read", ["ready"]],
      ["write", ["doubt", "add", "src/job.ts:2", "-"], "A batch of one?"],
      ["read", ["doubts", "--json"]],
      ["read", ["task", "--json"]],
    ]);
    expect(answers.map(([failed]) => failed)).toEqual(
      answers.map((_, i) => i === 4)
    );
    const text = (i: number) => answers[i]![1] as string;
    expect(text(0)).toContain("- n-1 on branch:wt/send\n  Say why.\n");
    expect(notes(store, "s1")[0]).toMatchObject({
      reply: "Said why.",
      resolved: expect.stringMatching(ISO),
    });
    expect(tour(store, "branch:wt/send")?.title).toBe("Send only full batches");
    expect(text(3)).toBe(run(["tour"], wt)[1]);
    expect(text(4)).toMatch(
      /^the tour has problems, so it isn't saved:\n- it starts with no "# <title>" line/
    );
    expect(text(5)).toBe(run(["review"], wt)[1]);
    // What's left is an answer, not a failure
    expect(text(6)).toMatch(/^Left in branch:wt\/send:\n/);
    expect(JSON.parse(text(8))).toEqual([
      expect.objectContaining({ why: "A batch of one?", lines: [2, 2] }),
    ]);
    expect(JSON.parse(text(9))).toMatchObject({ branch: "wt/send" });
  });

  test("tree docs written by it, each path from the repo's top, wherever in the repo the call is; a refusal is the answer's error", () => {
    const { wt } = workspace();
    expect(
      calls(`${wt}/src`, [
        [
          "write",
          ["doc", "add", "docs/retry.md", "Retries"],
          "Retry job\n└── try again → src/job.ts#send\n",
        ],
        ["write", ["section", "set", "docs/job.md#send it"], "Only full."],
        ["write", ["section", "set", "docs/job.md#nope"], "Words."],
        ["write", ["section", "delete", "docs/job.md#send it"]],
        ["write", ["doc", "set", "docs/job.md", "--title", "Batches"]],
      ])
    ).toEqual([
      [
        false,
        t(
          "Wrote docs/retry.md; the review flags it, each with its fix:",
          "- docs/retry.md: the root tree, docs/index.md, can't reach it → link it from a node of a doc the root reaches",
          ""
        ),
      ],
      [false, "Wrote docs/job.md.\n"],
      [
        true,
        'docs/job.md: no node "nope" in its tree: treefy nodes lists them',
      ],
      [false, "Wrote docs/job.md.\n"],
      [false, "Wrote docs/job.md.\n"],
    ]);
    expect(readFileSync(`${wt}/docs/job.md`, "utf-8")).toBe(
      DOC.replace("# Uploads", "# Batches")
    );
  });

  test("read refuses what changes something; words with no text for a command that wants some, a shell's own command, no words and no repo are each said", () => {
    const { wt } = workspace();
    const refused = calls(wt, [
      ["read", ["section", "set", "docs/job.md#send it"], "Words."],
      ["read", ["tour", "--write", "-"], TOUR],
      ["write", ["section", "set", "docs/job.md#send it"]],
      ["write", ["remove", "--yes"]],
      ["read", ["node", "get"]],
      ["read", ["nope"]],
    ]);
    expect(refused.every(([failed]) => failed)).toBe(true);
    const said = refused.map(([, text]) => text as string);
    expect(said[0]).toContain("call it with the write tool");
    expect(said[1]).toContain("call it with the write tool");
    expect(said[2]).toContain("no text");
    expect(said[3]).toContain("a shell's");
    // How to call it is the answer
    expect(said[4]).toContain("usage: treefy node get <doc>#<label>");
    expect(said[5]).toContain("no command nope");
    expect(readFileSync(`${wt}/docs/job.md`, "utf-8")).toBe(DOC);
    const [[none, noRepo], [help, all]] = [
      calls("src", [["read", ["docs"]]])[0]!,
      calls(wt, [["read", ["help"]]])[0]!,
    ];
    expect([none, noRepo]).toEqual([
      true,
      "repo: the absolute path of a folder in a repo",
    ]);
    expect(help).toBe(false);
    expect(all).toContain("  node ");
    expect(all).not.toContain("  remove ");
  });

  test("the tools it lists are few and short: an agent pays for each on every turn", () => {
    const [first, listed, last] = spawnSync("bun", [CLI, "mcp"], {
      input: ["initialize", "tools/list", "resources/list"]
        .map((method, id) =>
          JSON.stringify({ jsonrpc: "2.0", id, method, params: {} })
        )
        .join("\n"),
      encoding: "utf-8",
    })
      .stdout.trimEnd()
      .split("\n")
      .map((l) => JSON.parse(l));
    expect(first.result).toMatchObject({
      capabilities: { tools: {} },
      serverInfo: { name: "treefy", version: expect.any(String) },
    });
    expect(listed.result.tools.map((x: { name: string }) => x.name)).toEqual([
      "read",
      "write",
    ]);
    expect(JSON.stringify(listed.result.tools).length).toBeLessThan(2500);
    expect(last.error.code).toBe(-32_601);
  });

  test("a line that is no request says so and the server goes on; a client is answered the version it asks for when treefy speaks it, else treefy's own", () => {
    const request = (id: number, method: string, params?: object) =>
      JSON.stringify({ jsonrpc: "2.0", id, method, params });
    const done = spawnSync("bun", [CLI, "mcp"], {
      input: [
        "null",
        "7",
        `[${request(1, "ping")}]`,
        request(2, "ping"),
        ...["2024-11-05", "2025-11-25", "1999-01-01"].map((v, i) =>
          request(3 + i, "initialize", { protocolVersion: v })
        ),
      ].join("\n"),
      encoding: "utf-8",
    });
    expect([done.status, done.stderr]).toEqual([0, ""]);
    const out = done.stdout
      .trimEnd()
      .split("\n")
      .map((l) => JSON.parse(l));
    const refused = {
      jsonrpc: "2.0",
      id: null,
      error: {
        code: -32_600,
        message: "not a request: a JSON object a line, never a batch of them",
      },
    };
    expect(out.slice(0, 4)).toEqual([
      refused,
      refused,
      refused,
      { jsonrpc: "2.0", id: 2, result: {} },
    ]);
    expect(out.slice(4).map((r) => r.result.protocolVersion)).toEqual([
      "2024-11-05",
      "2025-11-25",
      "2025-11-25",
    ]);
  });
});
