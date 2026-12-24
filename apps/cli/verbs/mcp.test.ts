import { spawnSync } from "node:child_process";
import { readFileSync, symlinkSync } from "node:fs";

import * as fx from "@treefy/core/test/fixture";
import { t } from "@treefy/core/test/shape";
import { activate, notes, saveNote, tour } from "@treefy/local/shared/notes";
import { describe, expect, test } from "vitest";

import { CLI } from "../shared/fixture";
import { DOC, ISO, run, workspace, note, TOUR, PRE } from "../shared/workspace";

/** What treefy mcp answers to these tool calls, in order: each one's text, and whether it is an error. */
const calls = (list: [string, Record<string, unknown>][]) => {
  const done = spawnSync("bun", [`${CLI}`, "mcp"], {
    input: list
      .map(([name, args], id) =>
        JSON.stringify({
          jsonrpc: "2.0",
          id,
          method: "tools/call",
          params: { name, arguments: args },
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
  const [through, own] = calls([
    ["docs", { repo: link, paths: [`${link}/src/job.ts`] }],
    ["docs", { repo: wt, paths: ["src/job.ts"] }],
  ]);
  expect(through![1]).toContain("- send it (src/job.ts#send)");
  expect(through).toEqual(own);
});

describe("treefy notes and treefy tour", () => {
  test("treefy mcp serves the same verbs over stdio, each on the repo it names: notes, resolve, tour, review, docs and message", () => {
    const { ws, wt, store } = workspace();
    saveNote(store, note("n-1", "s1", 1, { text: "Say why." }));
    activate(store, "s1");
    const calls: [string, Record<string, unknown>][] = [
      ["notes", { repo: wt }],
      ["resolve", { repo: wt, id: "n-1", reply: "Said why." }],
      ["notes", { repo: ws }],
      ["tour", { repo: wt, markdown: TOUR }],
      ["tour", { repo: wt }],
      ["tour", { repo: wt, markdown: "No title.\n" }],
      ["review", { repo: wt }],
      ["docs", { repo: wt, paths: ["src/job.ts"] }],
      ["docs", { repo: `${wt}/src` }],
      ["nope", { repo: wt }],
      ["notes", {}],
      ["doubt", { repo: wt }],
      ["prereview", { repo: wt, markdown: PRE }],
      ["link", { repo: wt, name: "lib", path: `${ws}/lib` }],
      ["link", { repo: wt }],
      ["message", { repo: wt, markdown: "Read **the guard** first.\n" }],
      ["message", { repo: wt }],
      ["task", { repo: wt, says: "An empty batch is no longer sent." }],
      ["task", { repo: wt, says: "One.\nTwo." }],
    ];
    const lines = [
      {
        jsonrpc: "2.0",
        id: 0,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "t", version: "1" },
        },
      },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 1, method: "tools/list" },
      ...calls.map(([name, args], i) => ({
        jsonrpc: "2.0",
        id: i + 2,
        method: "tools/call",
        params: { name, arguments: args },
      })),
      { jsonrpc: "2.0", id: 99, method: "resources/list" },
    ];
    const done = spawnSync("bun", [`${CLI}`, "mcp"], {
      input: lines.map((l) => JSON.stringify(l)).join("\n"),
      encoding: "utf-8",
    });
    expect(done.stderr).toBe("");
    const out = done.stdout
      .trimEnd()
      .split("\n")
      .map((l) => JSON.parse(l));
    expect(out.map((r) => r.id)).toEqual([
      0,
      1,
      ...calls.map((_, i) => i + 2),
      99,
    ]);
    expect(out[0].result).toEqual({
      protocolVersion: "2025-06-18",
      capabilities: { tools: {} },
      serverInfo: { name: "treefy", version: expect.any(String) },
    });
    expect(out[1].result.tools.map((x: { name: string }) => x.name)).toEqual([
      "notes",
      "resolve",
      "tour",
      "review",
      "docs",
      "doubt",
      "prereview",
      "message",
      "task",
      "order",
      "link",
      "doc",
      "section",
      "next",
    ]);
    const text = (i: number) => out[i + 2].result.content[0].text as string;
    const failed = (i: number) => out[i + 2].result.isError === true;
    expect(text(0)).toBe(
      t(
        `Review session s1, open in the app: 1 open of 1 (${store}/sessions/s1.json)`,
        "",
        "- n-1 on branch:wt/send",
        "  Say why.",
        "",
        `Resolve each once it's done: treefy's resolve tool, with the note's id and what you did`,
        ""
      )
    );
    expect(text(1)).toBe("Resolved n-1.");
    expect(notes(store, "s1")[0]).toMatchObject({
      reply: "Said why.",
      resolved: expect.stringMatching(ISO),
    });
    expect(text(2)).toBe(
      `Review session s1, open in the app: 0 open of 1 (${store}/sessions/s1.json)\n\nNo open notes.\n`
    );
    expect(text(3)).toBe("Saved the tour for branch:wt/send.");
    expect(tour(store, "branch:wt/send")?.title).toBe("Send only full batches");
    expect(text(4)).toBe(run(["tour"], wt)[1]);
    expect([failed(5), text(5)]).toEqual([
      true,
      expect.stringMatching(
        /^the tour has problems, so it isn't saved:\n- it starts with no "# <title>" line/
      ),
    ]);
    expect([failed(6), text(6)]).toEqual([false, run(["review"], wt)[1]]);
    expect(text(7)).toBe(run(["docs", "src/job.ts"], wt)[1]);
    expect(text(8)).toBe(run(["docs"], wt)[1]);
    expect([failed(9), text(9)]).toEqual([true, "no tool nope"]);
    expect([failed(10), text(10)]).toEqual([
      true,
      "repo: the absolute path of a folder in a repo",
    ]);
    expect(text(11)).toBe("No doubts in branch:wt/send.\n");
    expect(text(12)).toBe("Saved the pre-review for branch:wt/send.");
    expect(text(13)).toBe(
      `Linked lib → ${ws}/lib: a link whose first folder is lib opens a tree doc there.\n`
    );
    expect(text(14)).toBe(`lib → ${ws}/lib\n`);
    expect(text(15)).toBe("Saved the review message for branch:wt/send.");
    expect(text(16)).toBe("Read **the guard** first.\n");
    expect(text(17)).toContain("It says: An empty batch is no longer sent.\n");
    expect([failed(18), text(18)]).toEqual([
      true,
      expect.stringMatching(/^--says is 9 characters over several lines/),
    ]);
    expect(out.at(-1).error.code).toBe(-32_601);
  });

  test("treefy mcp's doc and section tools write tree docs as treefy doc and treefy section do, each path from the repo's top; a refusal is the answer's error", () => {
    const { wt } = workspace();
    expect(
      calls([
        [
          "doc",
          {
            repo: wt,
            path: "docs/retry.md",
            title: "Retries",
            tree: "Retry job\n└── try again → src/job.ts#send\n",
          },
        ],
        [
          "doc",
          {
            repo: `${wt}/src`,
            path: "docs/job.md",
            tree: "```tree\nUpload job (src/job.ts)\n└── send it → src/job.ts#send\n```",
          },
        ],
        [
          "section",
          {
            repo: wt,
            path: "docs/job.md",
            label: "send it",
            words: "Only full batches.",
          },
        ],
        [
          "section",
          { repo: wt, path: "docs/job.md", label: "nope", words: "Words." },
        ],
        ["section", { repo: wt, path: "docs/job.md", label: "send it" }],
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
      [false, "Wrote docs/job.md.\n"],
      [true, 'docs/job.md: no node "nope" in its tree'],
      [false, "Wrote docs/job.md.\n"],
    ]);
    expect(readFileSync(`${wt}/docs/retry.md`, "utf-8")).toBe(
      t(
        "# Retries",
        "",
        "```tree",
        "Retry job",
        "└── try again → src/job.ts#send",
        "```",
        ""
      )
    );
    expect(readFileSync(`${wt}/docs/job.md`, "utf-8")).toBe(DOC);
  });

  test("treefy mcp's doc tool sets the title of a doc that's there, with its tree when one is given; its section tool takes no label for the root's words", () => {
    const { wt } = workspace();
    const tree = "Upload job (src/job.ts)\n└── send them → src/job.ts#send\n";
    expect(
      calls([
        ["doc", { repo: wt, path: "docs/job.md", title: "Sends", tree }],
        ["doc", { repo: wt, path: "docs/job.md", title: "Batches" }],
        ["section", { repo: wt, path: "docs/job.md", label: "", words: "Up." }],
      ])
    ).toEqual([
      [false, "Wrote docs/job.md.\n"],
      [false, "Wrote docs/job.md.\n"],
      [false, "Wrote docs/job.md.\n"],
    ]);
    expect(readFileSync(`${wt}/docs/job.md`, "utf-8")).toBe(
      DOC.replace("# Uploads", "# Batches")
        .replace("send it →", "send them →")
        .concat("\nUp.\n")
    );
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
