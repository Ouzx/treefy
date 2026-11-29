import type { On } from "claude-code";
import { expect, mock, test } from "claude-code/testing";
import type { Engine } from "claude-code/testing";

import { ROOT, STORE, shop, t } from "./test/shop";

/** A note of the session s1, written at a minute past ten. */
const note = (id: string, minute: number, more: object = {}) => ({
  id,
  session: "s1",
  entry: "branch:fix",
  at: {},
  text: `${id}.`,
  created: `2026-11-25T10:${String(minute).padStart(2, "0")}:00.000Z`,
  ...more,
});

/** A store with the session s1 open in the app, holding these notes. */
const stored = (...notes: object[]) =>
  new Map([
    [`${STORE}/sessions/s1.json`, JSON.stringify(notes)],
    [`${STORE}/sessions/active`, "s1\n"],
  ]);

/** The engine's answers to what a session's start asks: its folder, the commands and the tools it registers, kept. */
function started(on: On, tools: unknown[] = []) {
  on("session.start", (_, e) => ({ cwd: e.cwd }));
  on("command.register", (_, e) => ({ value: { command: e.name } }));
  on("tool.register", (_, e) => {
    tools.push(e);
    return { value: { tool: `mcp__treefy__${e.name}` } };
  });
  on("agent.register", (_, e) => ({ value: { agent: `treefy:${e.name}` } }));
}
const start = ($: Engine) =>
  $.session.start({ cwd: ROOT, surface: "terminal", isInteractive: true });

/** A call of one of treefy's tools, as the model makes it: its text, or why it failed. */
const call = async ($: Engine, name: string, input: object) => {
  // The engine runs a tool once its call is allowed: tool.run, which the plugin serves
  const done = await $.tool.run({
    tool: `mcp__treefy__${name}`,
    tool_use_id: "toolu_1",
    ...input,
  } as Parameters<Engine["tool"]["run"]>[0]);
  return done.deny === undefined ? String(done.result) : `failed: ${done.deny}`;
};

test("the session registers treefy's tools, each in the prompt from the start", async ($, on) => {
  const tools: { name: string; isDeferred?: boolean }[] = [];
  started(on, tools);
  shop(on);
  await start($);
  expect(tools.map((x) => [x.name, x.isDeferred])).toEqual([
    ["notes", false],
    ["resolve", false],
    ["tour", false],
    ["review", false],
    ["docs", false],
  ]);
});

test("notes lists the open notes of the session open in the app, and resolve answers one, as treefy notes does", async ($, on) => {
  const store = stored(
    note("n-1", 1, {
      kind: "must-fix",
      at: { file: "src/upload.ts", lines: [4, 6] },
    }),
    note("n-2", 2, { resolved: "2026-11-25T11:00:00.000Z", reply: "Done." })
  );
  started(on);
  shop(on, { store });
  await start($);
  expect(await call($, "notes", { repo: ROOT })).toBe(
    t(
      `Review session s1, open in treefy web: 1 open of 2 (${STORE}/sessions/s1.json)`,
      "",
      "- n-1 (must-fix) on branch:fix, at src/upload.ts:4-6",
      "  n-1.",
      "",
      "Resolve each once it's done: treefy's resolve tool, with the note's id and what you did",
      ""
    )
  );
  expect(
    await call($, "resolve", {
      repo: `${ROOT}/src`,
      id: "n-1",
      reply: "Sorted.",
    })
  ).toBe("Resolved n-1.");
  // Replaced whole at the end, as the server saves a note
  expect(JSON.parse(store.get(`${STORE}/sessions/s1.json`)!)).toEqual([
    note("n-2", 2, { resolved: "2026-11-25T11:00:00.000Z", reply: "Done." }),
    {
      ...note("n-1", 1, {
        kind: "must-fix",
        at: { file: "src/upload.ts", lines: [4, 6] },
      }),
      resolved: expect.stringMatching(/^2\d{3}-/),
      reply: "Sorted.",
    },
  ]);
  expect(await call($, "resolve", { repo: ROOT, id: "n-9", reply: "?" })).toBe(
    "failed: no note n-9"
  );
  expect(await call($, "notes", { repo: "shop" })).toBe(
    "failed: repo: the absolute path of a folder in a repo"
  );
});

test("tour saves a tour checked against the change, and gives it back; review and docs print what treefy review and docs print", async ($, on) => {
  const store = new Map<string, string>();
  started(on);
  shop(on, { store });
  await start($);
  const tour = t(
    "# The oldest batch first",
    "",
    "## Picking",
    "at: docs/upload.md › pick the oldest batch",
    "code: src/upload.ts#nextBatch",
    "",
    "Sorted by size, so the oldest goes first.",
    ""
  );
  expect(
    await call($, "tour", { repo: ROOT, target: "fix", markdown: tour })
  ).toBe("Saved the tour for branch:fix.");
  expect(
    JSON.parse(store.get(`${STORE}/tours/branch%3Afix.json`)!)
  ).toMatchObject({
    entry: "branch:fix",
    title: "The oldest batch first",
    steps: [
      {
        title: "Picking",
        at: {
          doc: "docs/upload.md",
          node: "pick the oldest batch",
          file: "src/upload.ts",
          symbol: "nextBatch",
        },
      },
    ],
  });
  expect(await call($, "tour", { repo: ROOT, target: "fix" })).toBe(tour);
  expect(
    await call($, "tour", {
      repo: ROOT,
      target: "fix",
      markdown: "## No title\n",
    })
  ).toBe(
    'failed: the tour has problems, so it isn\'t saved:\n- it starts with no "# <title>" line'
  );
  expect(await call($, "tour", { repo: ROOT, target: "topic" })).toBe(
    "failed: no tour for branch:topic: write one with treefy's tour tool"
  );
  const reviewed = await call($, "review", { repo: ROOT, target: "fix" });
  expect(reviewed.split("\n").slice(0, 3)).toEqual([
    "Review of the branch fix, since c0",
    "",
    "## docs/upload.md: Uploads (modified)",
  ]);
  expect(reviewed).toContain(
    "## Flags\n\nNone.\n\n## Code\n\n- src/log.ts (modified)\n  - @@ -1,3 +1,3 @@ → docs/upload.md › log the outcome (src/log.ts)"
  );
  expect(
    await call($, "docs", { repo: ROOT, paths: [`${ROOT}/src/log.ts`] })
  ).toBe("docs/upload.md: Uploads\n- log the outcome (src/log.ts)\n");
});

test("under an edit's row, the nodes of the flows that name its file: a line, and a card on the phone", async ($, on) => {
  started(on);
  shop(on);
  on("tool.call", () => ({ result: {} }));
  await start($);
  await $.tool.call({
    tool: "Edit",
    tool_use_id: "toolu_edit",
    file_path: `${ROOT}/src/upload.ts`,
    old_string: "a",
    new_string: "b",
  });
  await $.tool.call({
    tool: "Write",
    tool_use_id: "toolu_write",
    file_path: `${ROOT}/notes.txt`,
    content: "",
  });
  const row = (tool_use_id: string, tool: string) =>
    ({
      plugin: "treefy",
      component: "ToolUse",
      requestId: tool_use_id,
      props: {
        tool_use_id,
        tool,
        input: {},
        isRunning: false,
        isErrored: false,
        isInterrupted: false,
      },
    }) as const;
  for (const surface of ["terminal", "desktop", "vscode", "mobile"] as const) {
    const ui = await $.ui.mount({ ...row("toolu_edit", "Edit"), surface });
    expect(
      (await ui.find({ type: "Text", text: /docs\/upload\.md/ }))?.text
    ).toBe("↳ docs/upload.md › pick the batch, send it");
    const boxes = await ui.findAll({ type: "Box" });
    expect(boxes.some((x) => x.props.borderStyle === "round")).toBe(
      surface === "mobile"
    );
    await ui.unmount();
    // A file no node names gets the row as the engine draws it
    const plain = await $.ui.mount({ ...row("toolu_write", "Write"), surface });
    expect(await plain.find({ type: "Text", text: /↳/ })).toBeUndefined();
    await plain.unmount();
  }
});

/** The band above the prompt, as a surface seats it. */
const BAND = {
  plugin: "treefy",
  component: "AbovePrompt",
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 6,
    bodyColumns: 100,
    scroll: { offset: 0, bodyRows: 6 },
    view: {},
  },
} as const;

test("a band above the prompt says the open notes, the flags and whether a tour is saved; it follows the session, and a press opens the pane", async ($, on) => {
  const store = stored(note("n-1", 1), note("n-2", 2));
  const opened: unknown[] = [];
  const clock = mock.clock(on);
  started(on);
  shop(on, { store, opened });
  await start($);
  for (const surface of ["terminal", "desktop", "vscode", "mobile"] as const) {
    const before = await $.ui.mount({ ...BAND, surface });
    expect(await before.find({ key: "band" })).toBeUndefined();
    await before.unmount();
  }
  await clock.advance(5000);
  for (const surface of ["terminal", "desktop", "vscode", "mobile"] as const) {
    const ui = await $.ui.mount({ ...BAND, surface });
    expect((await ui.find({ key: "band" }))?.text).toBe(
      "treefy · 2 open notes · no flags"
    );
    await ui.unmount();
  }
  // A note written in the app shows within a few seconds
  store.set(
    `${STORE}/sessions/s1.json`,
    JSON.stringify([note("n-1", 1), note("n-2", 2), note("n-3", 3)])
  );
  await clock.advance(5000);
  const ui = await $.ui.mount({ ...BAND, surface: "desktop" });
  expect((await ui.find({ key: "band" }))?.text).toBe(
    "treefy · 3 open notes · no flags"
  );
  await ui.press({ key: "band" });
  expect(opened).toHaveLength(1);
  await ui.unmount();
  // With nothing open, the band says nothing
  store.set(
    `${STORE}/sessions/s1.json`,
    JSON.stringify([note("n-1", 1, { resolved: "2026-11-25T11:00:00.000Z" })])
  );
  await clock.advance(5000);
  const quiet = await $.ui.mount({ ...BAND, surface: "terminal" });
  expect(await quiet.find({ key: "band" })).toBeUndefined();
  await quiet.unmount();
});

/** The desktop app's right-click menu, opened on a reply with words selected. */
const MENU = {
  plugin: "treefy",
  surface: "desktop",
  component: "ContextMenu",
} as const;

test("in the desktop app's right-click menu, Add to the review session makes the words picked a note of the session the app shows", async ($, on) => {
  const store = stored(note("n-1", 1));
  const toasts: string[] = [];
  started(on);
  shop(on, { store });
  on("ui.toast", (_, e) => (toasts.push(e.text), { value: undefined }));
  await start($);
  const ui = await $.ui.mount({
    ...MENU,
    props: {
      row: { component: "AssistantMessage", requestId: "msg_1" },
      selection: { text: "The batch is sent oldest first." },
    },
  });
  await ui.press({ key: "note" });
  const saved = JSON.parse(store.get(`${STORE}/sessions/s1.json`)!);
  expect(saved).toHaveLength(2);
  expect(saved[1]).toEqual({
    id: expect.stringMatching(/^[A-Za-z0-9_-]{1,64}$/),
    session: "s1",
    at: { quote: "The batch is sent oldest first." },
    text: "> The batch is sent oldest first.",
    created: expect.stringMatching(/^2\d{3}-/),
  });
  expect(toasts).toEqual(["Added to the review session s1"]);
  await ui.unmount();
  // Nothing picked: no row
  const none = await $.ui.mount({
    ...MENU,
    props: { row: { component: "AssistantMessage", requestId: "msg_1" } },
  });
  expect(await none.find({ key: "note" })).toBeUndefined();
  await none.unmount();
});

test("with no session yet, the first note picked starts one, and the app shows it", async ($, on) => {
  const store = new Map<string, string>();
  started(on);
  shop(on, { store });
  on("ui.toast", () => ({ value: undefined }));
  await start($);
  const ui = await $.ui.mount({
    ...MENU,
    props: { code: { text: "send(batch)", isBlock: false } },
  });
  await ui.press({ key: "note" });
  const id = store.get(`${STORE}/sessions/active`)!.trim();
  expect(id).toMatch(/^[A-Za-z0-9_-]{1,64}$/);
  expect(
    JSON.parse(store.get(`${STORE}/sessions/${id}.json`)!)[0]
  ).toMatchObject({
    session: id,
    at: { quote: "send(batch)" },
    text: "> send(batch)",
  });
  await ui.unmount();
});
