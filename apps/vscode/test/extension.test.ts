import { changeMark, review, targetOf } from "@treefy/core";
import { io, repo, scratch, t, write } from "@treefy/core/test/fixture";
import {
  activate as show,
  notes,
  saveNote,
  saveReviewed,
} from "@treefy/local/notes";
import { expect, test, vi } from "vitest";

import { activate } from "../src/extension";
import * as vscode from "./vscode";

const JOB = t(
  "export function pick(slots: number[]) {",
  "  return slots[0]",
  "}",
  ""
);
/** A repo with a root tree, the upload flow naming the job's symbol, and a session open in the app with a note on its lines. */
function shop() {
  const dir = repo({
    "docs/index.md": t(
      "# Shop",
      "",
      "```text",
      "Shop",
      "└── uploads → [[docs/upload]]",
      "```",
      ""
    ),
    "docs/upload.md": t(
      "# Uploads",
      "",
      "```text",
      "Upload job",
      "└── 1. pick the batch → src/job.ts#pick",
      "```",
      ""
    ),
    "src/job.ts": JOB,
  });
  const store = `${dir}/.git/treefy`;
  saveNote(store, {
    id: "n-1",
    session: "s1",
    kind: "must-fix",
    at: { file: "src/job.ts", lines: [1, 3] },
    text: "Pick the oldest.",
    created: "2026-11-25T10:00:00.000Z",
  });
  show(store, "s1");
  return { dir, store };
}

test("in a repo: a lens and a hover over named code, the file's flows beside it, the session's threads, the status bar, the tools, the MCP server and the app", async () => {
  const { dir, store } = shop();
  vscode.seen.folders.push({ uri: vscode.Uri.file(dir) });
  const api = await activate({
    subscriptions: [],
    extensionPath: "/ext/apps/vscode",
  } as never);
  expect(api.extendMarkdownIt).toBeTypeOf("function");
  const run = (name: string, ...args: unknown[]) =>
    vscode.seen.commands.get(name)!(...args);
  await run("treefy.refresh");

  // The status bar: one note open, no flags on a clean main; a press opens the desktop app at the change here
  expect(vscode.seen.status[0]).toMatchObject({
    text: "$(comment-discussion) 1",
    command: "treefy.open",
    shown: true,
  });
  await run("treefy.open");
  expect(vscode.seen.opened).toEqual([
    `treefy://review?repo=${encodeURIComponent(dir)}&entry=${encodeURIComponent(`worktree:${dir}`)}`,
  ]);

  // E1: the lens over pick, its path from the root on hover, the flows tree, a press going to the node
  const doc = {
    uri: vscode.Uri.file(`${dir}/src/job.ts`),
    version: 1,
    getText: () => JOB,
  };
  const [lens] = (await vscode.seen.lenses[0]!.provideCodeLenses(
    doc
  )) as vscode.CodeLens[];
  expect([lens!.range.start.line, lens!.command]).toEqual([
    0,
    {
      title: "treefy: Uploads › pick the batch",
      command: "treefy.goto",
      arguments: [`${dir}/docs/upload.md`, 4],
    },
  ]);
  const hover = (await vscode.seen.hovers[0]!.provideHover(
    doc,
    new vscode.Position(1, 2)
  )) as vscode.Hover;
  expect(hover.contents.value).toBe(
    "**treefy** · Shop › uploads › Uploads › pick the batch (docs/upload.md)"
  );
  expect(
    await vscode.seen.hovers[0]!.provideHover(doc, new vscode.Position(3, 0))
  ).toBeUndefined();
  vscode.window.activeTextEditor = { document: doc };
  const flows = vscode.seen.trees.get("treefy.flows")!;
  const [group] = (await flows.getChildren()) as { doc: string }[];
  expect(group!.doc).toBe("docs/upload.md");
  expect(
    ((await flows.getChildren(group)) as { label: string }[]).map(
      (n) => n.label
    )
  ).toEqual(["pick the batch"]);
  await run("treefy.goto", `${dir}/docs/upload.md`, 4);
  expect(vscode.seen.shown).toEqual([
    { path: `${dir}/docs/upload.md`, line: 4 },
  ]);

  // E2: the note is a thread on its lines; resolved there, the store says so, and the thread is drawn again
  const [thread] = vscode.seen.threads;
  expect(thread).toMatchObject({
    range: { start: { line: 0 }, end: { line: 2 } },
    label: "must-fix",
    state: vscode.CommentThreadState.Unresolved,
    contextValue: "treefy-open",
    canReply: false,
  });
  expect(thread!.uri.fsPath).toBe(`${dir}/src/job.ts`);
  expect(thread!.comments.map((c) => [c.author.name, c.body.value])).toEqual([
    ["you", "Pick the oldest."],
  ]);
  await run("treefy.resolve", thread);
  expect(notes(store, "s1")[0]!.resolved).toMatch(/^2\d{3}-/);
  expect(thread!.disposed).toBe(true);
  expect(vscode.seen.threads.at(-1)).toMatchObject({
    state: vscode.CommentThreadState.Resolved,
    contextValue: "treefy-resolved",
  });
  expect(vscode.seen.status[0]!.text).toBe("$(comment-discussion) 0");
  await run("treefy.reopen", vscode.seen.threads.at(-1));
  expect(notes(store, "s1")[0]!.resolved).toBeUndefined();

  // E3: the tools, as the CLI runs them; treefy mcp under Bun, from the CLI beside the extension
  expect([...vscode.seen.tools.keys()]).toEqual([
    "treefy_notes",
    "treefy_resolve",
    "treefy_tour",
    "treefy_review",
    "treefy_docs",
  ]);
  const listed = (await vscode.seen.tools
    .get("treefy_notes")!
    .invoke({ input: { repo: dir } })) as vscode.LanguageModelToolResult;
  expect(listed.content[0]!.value).toMatch(
    /^Review session s1, open in treefy web: 1 open of 1/
  );
  const refused = (await vscode.seen.tools
    .get("treefy_notes")!
    .invoke({ input: {} })) as vscode.LanguageModelToolResult;
  expect(refused.content[0]!.value).toBe(
    "repo: the absolute path of a folder in a repo"
  );
  expect(vscode.seen.mcp.get("treefy")!.provideMcpServerDefinitions()).toEqual([
    new vscode.McpStdioServerDefinition("treefy", "bun", [
      "/ext/apps/cli/treefy.ts",
      "mcp",
    ]),
  ]);

  // E7: with treefy web up, the panel frames its app, with the run's key from the file only you can read
  const config = write(scratch(), { "treefy/keys/8733": "k1" });
  vi.stubEnv("XDG_CONFIG_HOME", config);
  const fetch = vi
    .spyOn(globalThis, "fetch")
    .mockResolvedValue(new Response("[]"));
  await run("treefy.web");
  expect(fetch).toHaveBeenCalledWith("http://127.0.0.1:8733/api/projects", {
    headers: { authorization: "Bearer k1" },
  });
  expect(vscode.seen.panels[0]!.webview.html).toContain(
    '<iframe src="http://127.0.0.1:8733/?key=k1" title="treefy">'
  );
  expect(vscode.seen.panels[0]!.webview.html).toContain(
    "frame-src http://127.0.0.1:8733;"
  );
  fetch.mockRestore();
  vi.unstubAllEnvs();
});

/** A file of sixty lines, committed, then changed at two places far enough apart to be two hunks. */
const LONG = Array.from({ length: 60 }, (_, i) => `line ${i + 1}`);
const CHANGED = LONG.map((l, i) =>
  i === 4 ? "line five" : i === 50 ? "line fifty-one" : l
);

test("E4: the changes you marked in the review show in the gutter of the open file, reviewed or changed since, read from .git/treefy with no server, and again when the file changes", async () => {
  const dir = repo({ "src/long.ts": t(...LONG, "") });
  write(dir, { "src/long.ts": t(...CHANGED, "") });
  const store = `${dir}/.git/treefy`;
  vscode.seen.folders.length = 0;
  vscode.seen.folders.push({ uri: vscode.Uri.file(dir) });
  const open = vscode.editor(`${dir}/src/long.ts`);
  const other = vscode.editor(`${dir}/src/other.ts`);
  await activate({
    subscriptions: [],
    extensionPath: "/ext/apps/vscode",
  } as never);
  const run = (name: string) => vscode.seen.commands.get(name)!();
  const kinds = (e: vscode.TextEditor) =>
    [...e.decorated].map(([id, list]) => [
      decodeURIComponent(
        String(vscode.seen.types[id]!.gutterIconPath)
      ).includes("#3fb950")
        ? "reviewed"
        : "since",
      list.map((d) => [d.range.start.line, d.range.end.line]),
    ]);

  // A repo with no review: nothing drawn, nothing set on any editor
  await run("treefy.refresh");
  expect(open.decorated.size + other.decorated.size).toBe(0);

  // The first change marked, the second marked as it read before it changed
  const r = await review(io, dir, await targetOf(io, dir));
  const [first] = r.files[0]!.hunks;
  const old = "c:src/long.ts:was";
  saveReviewed(store, "", () => ({
    [`worktree:${dir}`]: {
      marks: [changeMark(r.files[0]!, 0), old],
      marked: {
        [old]: {
          rev: "",
          at: "2026-11-25T10:00:00.000Z",
          file: "src/long.ts",
          lines: [
            " line 48",
            " line 49",
            " line 50",
            "-line 51",
            "+line fifty",
            " line 52",
            " line 53",
            " line 54",
          ],
        },
      },
      answers: {},
    },
  }));
  await run("treefy.refresh");
  expect(kinds(open)).toEqual([
    ["reviewed", [[first!.new - 1, first!.new + first!.newLines - 2]]],
    ["since", [[47, 53]]],
  ]);
  expect(other.decorated.size).toBe(2);
  expect([...other.decorated.values()].flat()).toEqual([]);

  // Taken back in the app: the file changes, and the gutter follows
  saveReviewed(store, "", (all) => ({
    [`worktree:${dir}`]: { ...all[`worktree:${dir}`]!, marks: [old] },
  }));
  await run("treefy.refresh");
  expect(kinds(open)).toEqual([
    ["reviewed", []],
    ["since", [[47, 53]]],
  ]);
});
