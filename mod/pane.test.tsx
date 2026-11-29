import { expect, mock, test } from "claude-code/testing";
import type { Engine, Mounted } from "claude-code/testing";

import { hash } from "../packages/core/src";
import { START } from "./prs";
import { ROOT, shop, start, started, STORE } from "./test/shop";

const SURFACES = ["terminal", "desktop", "vscode", "mobile"] as const;
type Surface = (typeof SURFACES)[number];

const PANE = "treefy-review";
/** The review pane as a surface seats it: so many columns across its body, so many rows down. */
const seat = (bodyColumns: number, bodyRows = 8) =>
  ({
    plugin: "treefy",
    component: "Pane",
    requestId: PANE,
    props: {
      title: "Review",
      isFocused: false,
      bodyColumns,
      placement: "dock",
      scroll: { offset: 0, bodyRows },
      view: {},
    },
  }) as const;
/** Narrow: the flows are a picker above the tree. Wide: they are the root tree, a column of their own. */
const NARROW = 100;
const WIDE = 160;

/** Runs /treefy-review as the person typing it at the prompt does. */
const run = ($: Engine, args: string) =>
  $.command.run({
    command: "treefy-review",
    args,
    origin: { kind: "composer" },
    presentation: { isFullscreen: true, columns: 200 },
  });

type Desc = {
  type: string;
  props: Record<string, unknown>;
  children?: unknown[];
};
/** What a drawn element shows: its strings, a Code's source. */
const shown = (d: unknown): string =>
  typeof d === "string"
    ? d
    : !d || typeof d !== "object"
      ? ""
      : (d as Desc).type === "Code"
        ? String((d as Desc).props.source)
        : ((d as Desc).children ?? []).map(shown).join("");
/** The key of the first Button in a drawn element. */
const button = (d: unknown): string | undefined =>
  !d || typeof d !== "object"
    ? undefined
    : (d as Desc).type === "Button"
      ? String((d as Desc).props.key)
      : ((d as Desc).children ?? []).map(button).find(Boolean);

type Pane = Mounted<Surface, "Pane">;
/** A column's first row: the key of its Button, else what it shows. */
const top = async (ui: Pane, column: "nav" | "tree" | "code") => {
  const row = (await ui.find({ key: column }))?.children[0];
  return button(row) ?? shown(row);
};
/** The keys of the Buttons drawn now that start with a prefix, in order. */
const keys = async (ui: Pane, prefix: string) =>
  (await ui.findAll({ type: "Button" })).flatMap((b) =>
    b.key?.startsWith(prefix) ? [b.key] : []
  );

test("the session registers /treefy-review, which takes a branch, a worktree or a commit", async ($, on) => {
  const registered: unknown[] = [];
  on(
    "command.register",
    (_, e) => (registered.push(e), { value: { command: e.name } })
  );
  on("session.start", (_, e) => ({ cwd: e.cwd }));
  await $.session.start({
    cwd: ROOT,
    surface: "terminal",
    isInteractive: true,
  });
  expect(registered).toEqual([
    {
      name: "treefy-review",
      description:
        "Review a change beside the flows that explain it: a branch, a worktree or a commit",
      argumentHint: "[branch | worktree | commit]",
    },
  ]);
});

test("/treefy-review opens the pane on a change: the flow it touches as a tree diff, beside its code", async ($, on) => {
  const opened: unknown[] = [];
  shop(on, { opened });
  const done = await run($, "fix");
  expect(done.text).toBe(
    "Reviewing the branch fix: 2 flows, 3 files, no flags."
  );
  expect(opened).toEqual([{ id: PANE, title: "Review" }]);
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...seat(NARROW, 30), surface });
    expect((await ui.find({ key: "n:0" }))?.text).toContain("Upload job");
    expect(
      (await ui.find({ type: "Text", text: /^1\. pick the batch/ }))?.props
    ).toMatchObject({ color: "error", strikethrough: true });
    expect(
      (await ui.find({ type: "Text", text: /^1\. pick the oldest batch/ }))
        ?.props
    ).toMatchObject({ color: "success" });
    expect(await keys(ui, "h:")).toEqual([
      "h:src/log.ts:0",
      "h:src/retry.ts:0",
      "h:src/upload.ts:0",
      "h:src/upload.ts:1",
    ]);
    // Each hunk names the nodes that explain it, in the flow shown
    expect((await ui.find({ key: "h:src/upload.ts:1" }))?.text).toContain(
      "send it"
    );
    expect(
      (await ui.find({ type: "Code", text: /queue\.sort/ }))?.props
    ).toMatchObject({ format: "diff", path: "src/upload.ts" });
    await ui.unmount();
  }
});

test("a word that names nothing to review says so, in the pane and in the command", async ($, on) => {
  shop(on);
  expect((await run($, "nosuch")).text).toBe(
    "treefy: no branch, worktree or commit named nosuch"
  );
  const ui = await $.ui.mount({ ...seat(NARROW), surface: "terminal" });
  expect((await ui.find({ type: "Text", text: /nosuch/ }))?.text).toBe(
    "treefy: no branch, worktree or commit named nosuch"
  );
  await ui.unmount();
});

test("git output cut short fails the review: the pane says why, and shows no part of the change", async ($, on) => {
  shop(on, { cut: "--no-color" });
  expect((await run($, "fix")).text).toBe(
    "treefy: git printed more than the mod can read (4 MiB)"
  );
  const ui = await $.ui.mount({ ...seat(NARROW), surface: "terminal" });
  expect((await ui.find({ type: "Text" }))?.text).toBe(
    "treefy: git printed more than the mod can read (4 MiB)"
  );
  expect(await ui.find({ key: "tree" })).toBeUndefined();
  await ui.unmount();
});

for (const [what, word] of [
  ["the diff", "--no-color"],
  ['a search for tree docs, whose exit 1 is its "no"', "*.md"],
] as const) {
  test(`git ended by a signal fails the review, though the session reads that as exit 1: ${what}`, async ($, on) => {
    shop(on, { kill: word });
    expect((await run($, "fix")).text).toBe("treefy: git exited with 1");
    const ui = await $.ui.mount({ ...seat(NARROW), surface: "terminal" });
    expect((await ui.find({ type: "Text" }))?.text).toBe(
      "treefy: git exited with 1"
    );
    expect(await ui.find({ key: "tree" })).toBeUndefined();
    await ui.unmount();
  });
}

test("control characters the repo holds draw as a mark, so the pane draws on every surface", async ($, on) => {
  // An escape or a C1 control in flows' titles and a path, a node's words, a changed line, a branch's name, and a file's name
  // (which a bare reference can't hold, so the review flags its hunks)
  const swap = {
    "docs/retry": "docs/re\u001Btry",
    "# Uploads": "# Up\u001Bloads",
    "# Retries": "# Re\u001Btries",
    "log the outcome": "log the \u001Boutcome",
  };
  shop(on, {
    swap: {
      ...swap,
      "src/upload.ts": "src/up\u0085load.ts",
      "2 ** attempt": "2 ** \u009Battempt",
      topic: "to\u0085pic",
    },
  });
  for (const surface of SURFACES) {
    for (const columns of [NARROW, WIDE]) {
      await run($, "fix");
      const ui = await $.ui.mount({ ...seat(columns, 40), surface });
      expect((await ui.find({ key: "h:src/log.ts:0" }))?.text).toBe(
        "@@ -1,3 +1,3 @@ → log the �outcome"
      );
      expect((await ui.find({ key: "h:src/retry.ts:0" }))?.text).toBe(
        "@@ -6,5 +6,5 @@ → Re�tries"
      );
      expect(
        (await ui.find({ type: "Code", text: /2 \*\* �attempt/ }))?.props.path
      ).toBe("src/retry.ts");
      expect(
        (await ui.find({ type: "Code", text: /queue\.sort/ }))?.props.path
      ).toBe("src/up�load.ts");
      // The pickers' values are their places in the list
      expect((await ui.find({ key: "variant" }))?.props.options).toEqual([
        { value: "0", label: "fix" },
        { value: "1", label: "to�pic" },
      ]);
      if (columns === WIDE) {
        expect((await ui.find({ type: "Text", text: /^Shop › / }))?.text).toBe(
          "Shop › uploads › Up�loads"
        );
      } else {
        expect((await ui.find({ key: "flow" }))?.props.options).toEqual([
          { value: "0", label: "Shop › uploads › Up�loads" },
          { value: "1", label: "Shop › uploads › failed › Re�tries" },
        ]);
      }
      await ui.unmount();
    }
  }
  // A word with one in it fails, and says so beside the review; a review in a widget names its branch
  await run($, "no\u001Bsuch");
  const ui = await $.ui.mount({ ...seat(NARROW, 30), surface: "desktop" });
  expect((await ui.find({ type: "Text", text: /^treefy: / }))?.text).toBe(
    "treefy: no branch, worktree or commit named no�such"
  );
  await ui.unmount();
  await run($, "to\u0085pic");
  const widget = await $.ui.mount({
    ...seat(NARROW),
    props: { ...seat(NARROW).props, placement: "widget" },
    surface: "desktop",
  });
  expect((await widget.find({ type: "Text" }))?.text).toBe(
    "Reviewing the branch to�pic: 1 flow, 1 file, no flags."
  );
  await widget.unmount();
});

test("in a narrow pane the flows are a picker above the tree: pick a flow, or another variant", async ($, on) => {
  shop(on);
  await run($, "fix");
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...seat(NARROW, 30), surface });
    expect(await ui.find({ key: "nav" })).toBeUndefined();
    expect((await ui.find({ key: "tree" }))?.props).toMatchObject({
      width: 44,
    });
    expect((await ui.find({ key: "code" }))?.props).toMatchObject({
      width: 55,
    });
    // Each picker's values are the places in its list
    const flow = await ui.find({ key: "flow" });
    expect(flow?.props.options).toEqual([
      { value: "0", label: "Shop › uploads › Uploads" },
      { value: "1", label: "Shop › uploads › failed › Retries" },
    ]);
    expect(flow?.props.value).toBe("0");
    expect((await ui.find({ key: "variant" }))?.props).toMatchObject({
      value: "0",
      options: [
        { value: "0", label: "fix" },
        { value: "1", label: "topic" },
      ],
    });
    await ui.select({ key: "flow", value: "1" });
    expect((await ui.find({ key: "n:0" }))?.text).toContain(
      "Retry: a failed batch goes again"
    );
    expect((await ui.find({ key: "h:src/retry.ts:0" }))?.text).toContain(
      "wait"
    );
    await ui.select({ key: "flow", value: "0" });
    await ui.unmount();
  }
  const ui = await $.ui.mount({ ...seat(NARROW, 30), surface: "desktop" });
  await ui.select({ key: "variant", value: "1" });
  expect((await ui.find({ key: "variant" }))?.props.value).toBe("1");
  expect((await ui.find({ key: "flow" }))?.props.options).toEqual([
    { value: "0", label: "Shop › uploads › failed › Retries" },
  ]);
  expect(
    (await ui.find({ type: "Text", text: /^3\. give up after 5 tries/ }))?.props
  ).toMatchObject({ color: "success" });
  expect(await keys(ui, "h:")).toEqual(["h:src/retry.ts:0"]);
  await ui.unmount();
});

test("a variant that fails to read leaves the review shown, and says why beside the picker", async ($, on) => {
  // The branch topic reads as more than the session hands back
  shop(on, { cut: "refs/heads/topic" });
  for (const surface of SURFACES) {
    for (const columns of [NARROW, WIDE]) {
      await run($, "fix");
      const ui = await $.ui.mount({ ...seat(columns, 30), surface });
      await ui.select({ key: "variant", value: "1" });
      expect((await ui.find({ type: "Text", text: /^treefy: / }))?.text).toBe(
        "treefy: git printed more than the mod can read (4 MiB)"
      );
      expect((await ui.find({ key: "variant" }))?.props).toMatchObject({
        value: "0",
        options: [
          { value: "0", label: "fix" },
          { value: "1", label: "topic" },
        ],
      });
      expect((await ui.find({ key: "n:0" }))?.text).toContain("Upload job");
      expect(await keys(ui, "h:")).toEqual([
        "h:src/log.ts:0",
        "h:src/retry.ts:0",
        "h:src/upload.ts:0",
        "h:src/upload.ts:1",
      ]);
      await ui.unmount();
    }
  }
});

test("in a wide pane the flows are the root tree: paths to changed trees light up, an attached tree opens in place, loops end", async ($, on) => {
  shop(on);
  for (const surface of SURFACES) {
    await run($, "fix");
    const ui = await $.ui.mount({ ...seat(WIDE, 40), surface });
    expect(await ui.find({ key: "flow" })).toBeUndefined();
    expect((await ui.find({ type: "Text", text: /^Shop › / }))?.text).toBe(
      "Shop › uploads › Uploads"
    );
    const nav = await keys(ui, "r:");
    expect(nav).toEqual([
      "r:docs/index.md#0",
      "r:docs/index.md#0.0",
      "r:docs/index.md#0.0>docs/upload.md#0",
      "r:docs/index.md#0.0>docs/upload.md#0.0",
      "r:docs/index.md#0.0>docs/upload.md#0.1",
      "r:docs/index.md#0.0>docs/upload.md#0.2",
      "r:docs/index.md#0.0>docs/upload.md#0.2.0",
      "r:docs/index.md#0.0>docs/upload.md#0.2.1",
      // retry leads back to uploads, so it lights up and opens; uploads, open higher up, stays a plain link
      "r:docs/index.md#0.0>docs/upload.md#0.2.1>docs/retry.md#0",
      "r:docs/index.md#0.0>docs/upload.md#0.2.1>docs/retry.md#0.0",
      "r:docs/index.md#0.0>docs/upload.md#0.2.1>docs/retry.md#0.1",
      "r:docs/index.md#0.0>docs/upload.md#0.3",
      "r:docs/index.md#0.1",
      // a tree the root can't reach, listed after it
      "r:docs/billing.md#0",
      "r:docs/billing.md#0.0",
    ]);
    const lit = async (key: string) =>
      (await ui.find({ key }))?.text.endsWith("±");
    expect(await lit("r:docs/index.md#0.0")).toBe(true);
    expect(await lit("r:docs/index.md#0.1")).toBe(false);
    expect(await lit("r:docs/billing.md#0")).toBe(false);
    expect((await ui.find({ key: "r:docs/index.md#0.0" }))?.text).toContain(
      "uploads"
    );

    // A press opens that flow beside the code, and closes or opens the tree it attaches
    await ui.press({ key: "r:docs/index.md#0.0>docs/upload.md#0.2.1" });
    expect((await ui.find({ type: "Text", text: /^Shop › / }))?.text).toBe(
      "Shop › uploads › failed › Retries"
    );
    expect((await ui.find({ key: "n:0" }))?.text).toContain(
      "Retry: a failed batch goes again"
    );
    expect(await keys(ui, "r:docs/index.md#0.0>docs/upload.md#0.2.1>")).toEqual(
      []
    );
    await ui.press({ key: "r:docs/index.md#0.0" });
    expect(await keys(ui, "r:docs/index.md#0.0>")).toEqual([]);
    await ui.press({ key: "r:docs/index.md#0.0" });
    expect(await keys(ui, "r:docs/index.md#0.0>docs/upload.md#0.2.1>")).toEqual(
      []
    );
    expect((await ui.find({ type: "Text", text: /^Shop › / }))?.text).toBe(
      "Shop › uploads › Uploads"
    );
    await ui.unmount();
  }
});

/** The wheel over a column of the pane: the tree's at column 5, the code's at 60 (in a narrow pane, 100 across). */
const wheel = ($: Engine, by: number, column: number, bodyRows = 8) =>
  $.ui.scroll({
    component: "Pane",
    requestId: PANE,
    offset: 0,
    by,
    bodyRows,
    contentRows: bodyRows,
    origin: { kind: "person" },
    pointer: { column, row: 3 },
  });

test("scrolling either side moves the other to the matching part, as a Markdown preview follows its source", async ($, on) => {
  shop(on);
  for (const surface of SURFACES) {
    await run($, "fix");
    const ui = await $.ui.mount({ ...seat(NARROW), surface });
    expect([await top(ui, "tree"), await top(ui, "code")]).toEqual([
      "n:0",
      "src/log.ts +1 −1",
    ]);
    // The tree's top line is the removed one: the code shows the hunk it explains
    expect(await wheel($, 2, 5)).toEqual({});
    expect([await top(ui, "tree"), await top(ui, "code")]).toEqual([
      "n:0.0",
      "src/upload.ts +2 −2",
    ]);
    await wheel($, 4, 5);
    expect([await top(ui, "tree"), await top(ui, "code")]).toEqual([
      "n:0.2",
      "h:src/upload.ts:1",
    ]);
    // A node with no code of its own keeps the code where the nearest node above it put it
    await wheel($, 1, 5);
    expect([await top(ui, "tree"), await top(ui, "code")]).toEqual([
      "n:0.2.0",
      "h:src/upload.ts:1",
    ]);
    await wheel($, 2, 5);
    expect([await top(ui, "tree"), await top(ui, "code")]).toEqual([
      "n:0.3",
      "src/log.ts +1 −1",
    ]);
    // The code's side: a hunk this flow doesn't explain keeps the tree on the nearest hunk above that it does.
    // A hunk cut by the top of the window draws from there, under a header of its own
    await wheel($, 9, 60);
    expect(await top(ui, "tree")).toBe("n:0.3");
    expect(await top(ui, "code")).toMatch(
      /^@@ -7,4 \+7,4 @@\n \/\*\* Waits before a retry/
    );
    await wheel($, 8, 60);
    expect(await top(ui, "tree")).toBe("n:0.0");
    // The scroll keys move the side the wheel moved last; neither side passes its last row
    await $.ui.scroll({
      component: "Pane",
      requestId: PANE,
      offset: 0,
      by: -17,
      bodyRows: 8,
      contentRows: 8,
      origin: { kind: "person" },
    });
    expect([await top(ui, "tree"), await top(ui, "code")]).toEqual([
      "n:0.3",
      "src/log.ts +1 −1",
    ]);
    await wheel($, 99, 5);
    expect(await top(ui, "tree")).toBe("n:0.3");
    await wheel($, -99, 5);
    expect(await top(ui, "tree")).toBe("n:0");
    await ui.unmount();
  }
});

test("click a node to open its section and jump the code to its hunks; click a hunk to jump the tree to its nodes", async ($, on) => {
  shop(on);
  for (const surface of SURFACES) {
    await run($, "fix");
    const ui = await $.ui.mount({ ...seat(NARROW, 30), surface });
    expect((await ui.find({ key: "n:0.2" }))?.text).toContain("§");
    await ui.press({ key: "n:0.2" });
    expect([await top(ui, "tree"), await top(ui, "code")]).toEqual([
      "n:0",
      "h:src/upload.ts:1",
    ]);
    expect(
      (await ui.find({ type: "Text", text: /^Up to 8 uploads/ }))?.props
    ).toMatchObject({ color: "success" });
    expect(
      (await ui.find({ type: "Text", text: /^Up to 5 uploads/ }))?.props
    ).toMatchObject({ color: "error", strikethrough: true });
    // The node and the hunks it explains are marked as one
    expect(
      JSON.stringify((await ui.find({ key: "n:0.2" }))?.children)
    ).toContain('"inverse":true');
    expect(
      JSON.stringify((await ui.find({ key: "h:src/upload.ts:1" }))?.children)
    ).toContain('"inverse":true');
    // A hunk's press moves the tree, not the code
    await ui.press({ key: "h:src/upload.ts:1" });
    expect([await top(ui, "tree"), await top(ui, "code")]).toEqual([
      "n:0.2",
      "h:src/upload.ts:1",
    ]);
    await wheel($, -99, 5, 30);
    await ui.press({ key: "h:src/log.ts:0" });
    expect(await top(ui, "tree")).toBe("n:0.3");
    await wheel($, -99, 5, 30);
    await ui.press({ key: "n:0.2" });
    expect(
      await ui.find({ type: "Text", text: /^Up to 8 uploads/ })
    ).toBeUndefined();
    // A node no hunk explains leaves the code where it is
    await ui.press({ key: "n:0.2.0" });
    expect(await top(ui, "code")).toBe("h:src/upload.ts:1");
    await ui.unmount();
  }
});

test("a hunk only another flow explains: its press shows that flow, the nodes that explain it at the top of the tree", async ($, on) => {
  shop(on);
  for (const surface of SURFACES) {
    for (const columns of [NARROW, WIDE]) {
      await run($, "fix");
      const ui = await $.ui.mount({ ...seat(columns, 30), surface });
      expect((await ui.find({ key: "h:src/retry.ts:0" }))?.text).toBe(
        "@@ -6,5 +6,5 @@ → Retries"
      );
      const code = await top(ui, "code");
      await ui.press({ key: "h:src/retry.ts:0" });
      expect(await top(ui, "tree")).toBe("n:0.0");
      expect((await ui.find({ key: "n:0.0" }))?.text).toContain("1. wait");
      // The code stays where it was; the hunk names its node now, and both are marked
      expect(await top(ui, "code")).toBe(code);
      expect((await ui.find({ key: "h:src/retry.ts:0" }))?.text).toBe(
        "@@ -6,5 +6,5 @@ → wait"
      );
      expect(
        JSON.stringify((await ui.find({ key: "n:0.0" }))?.children)
      ).toContain('"inverse":true');
      await ui.unmount();
    }
  }
});

test("a hunk several nodes explain by symbol: a node jumps to its symbol, and the code at a symbol brings its node", async ($, on) => {
  const drafts: string[] = [];
  shop(on, { drafts });
  for (const surface of SURFACES) {
    expect((await run($, "commit:c3")).text).toBe(
      "Reviewing the commit c3: 1 flow, 1 file, no flags."
    );
    const ui = await $.ui.mount({ ...seat(NARROW, 30), surface });
    // A new file is one hunk, which three nodes explain: each goes to its symbol's first line, not to the top of the file
    await ui.press({ key: "n:0.3.1" });
    expect(await top(ui, "code")).toMatch(
      /^@@ -0,0 \+19,3 @@\n\+export function size\(\) \{/
    );
    await ui.press({ key: "n:0.3.0" });
    expect(await top(ui, "code")).toMatch(
      /^@@ -0,0 \+10,12 @@\n\+export function take\(\) \{/
    );
    await ui.press({ key: "ask" });
    expect(drafts.at(-1)).toBe(
      'In the review of the commit c3, about "taken oldest first" in docs/upload.md, and its code at src/queue.ts:10-12: '
    );
    // The code's top line brings the node whose symbol holds it, else the one that holds the nearest line above it
    await wheel($, 1, 60, 30);
    expect(await top(ui, "tree")).toBe("n:0.3.0");
    await wheel($, 3, 60, 30);
    expect(await top(ui, "code")).toMatch(
      /^@@ -0,0 \+14,8 @@\n\+function oldest\(\) \{/
    );
    expect(await top(ui, "tree")).toBe("n:0.3.0");
    await wheel($, 5, 60, 30);
    expect(await top(ui, "tree")).toBe("n:0.3.1");
    // Above the first symbol: the hunk's first node
    await wheel($, -17, 60, 30);
    expect(await top(ui, "code")).toMatch(/^@@ -0,0 \+2,20 @@\n\+const queue/);
    expect(await top(ui, "tree")).toBe("n:0.3");
    // The tree's side: its top node's symbol comes to the top of the code
    await wheel($, 2, 5, 30);
    expect(await top(ui, "tree")).toBe("n:0.3.0");
    expect(await top(ui, "code")).toMatch(
      /^@@ -0,0 \+10,12 @@\n\+export function take\(\) \{/
    );
    await ui.unmount();
  }
});

test("Ask about this puts a draft about what is selected in the prompt", async ($, on) => {
  const drafts: string[] = [];
  shop(on, { drafts });
  await run($, "fix");
  const ui = await $.ui.mount({ ...seat(NARROW, 30), surface: "terminal" });
  await ui.press({ key: "ask" });
  await ui.press({ key: "n:0.2" });
  await ui.press({ key: "ask" });
  await wheel($, -99, 60, 30);
  await ui.press({ key: "h:src/log.ts:0" });
  await ui.press({ key: "ask" });
  expect(drafts).toEqual([
    "In the review of the branch fix, about the flow Uploads (docs/upload.md): ",
    'In the review of the branch fix, about "send it" in docs/upload.md, and its code at src/upload.ts:15-21: ',
    'In the review of the branch fix, about the change at src/log.ts:1-3, which "log the outcome" in docs/upload.md explains: ',
  ]);
  await ui.unmount();
});

test("a pane that fails to draw says why, and stays open", async ($, on) => {
  // What no review holds: drawing it throws
  on("state.get", { plugin: "treefy", key: "review" }, () => ({
    value: {
      value: { shape: "review-1", value: { review: { docs: 1 } } },
      version: 1,
    },
  }));
  const ui = await $.ui.mount({ ...seat(NARROW), surface: "terminal" });
  expect((await ui.find({ type: "Text" }))?.text).toMatch(
    /^treefy: the review pane failed to draw: /
  );
  await ui.unmount();
});

test("a node whose hunk only removes lines: the draft names its code where the file after the change has it", async ($, on) => {
  const drafts: string[] = [];
  shop(on, { drafts });
  expect((await run($, "commit:c4")).text).toBe(
    "Reviewing the commit c4: 1 flow, 1 file, 1 flag."
  );
  const ui = await $.ui.mount({ ...seat(NARROW, 30), surface: "terminal" });
  await ui.press({ key: "n:0.1" });
  await ui.press({ key: "ask" });
  expect(drafts.at(-1)).toContain("src/upload.ts:27-32");
  await ui.unmount();
});

/** The rows a keyed column of the pane shows, each as its words. */
const rows = async (ui: Pane, key: string) =>
  ((await ui.find({ key }))?.children ?? []).map(shown);

/** The change of src/log.ts on the branch fix, and the change of src/retry.ts as it read before the branch's last commit. */
const LOG = [
  " export function log(name: string, count: number) {",
  "-  console.log(name, count)",
  "+  console.log(`${name}: ${count} files`)",
  " }",
];
const RETRY_THEN = [
  " ",
  " /** Waits before a retry. */",
  " export function backoff(attempt: number) {",
  "-  return new Promise((done) => setTimeout(done, 1000 * attempt))",
  "+  return new Promise((done) => setTimeout(done, 1000 * 3 ** attempt))",
  " }",
];
const SINCE = "c:src/retry.ts:earlier";
/**
 * review.json as the app keeps it: on the branch fix, the log change marked reviewed, the retry change marked as it read
 * before; and, from `seen`, when and at what revision it was last looked at, after the agent's answer (10:30) by default.
 */
const REVIEW = (
  seen: object | null = { rev: "c1", at: "2026-11-25T11:00:00.000Z" }
) =>
  JSON.stringify({
    version: 1,
    projects: {
      "": {
        entries: {
          "branch:fix": {
            marks: [`c:src/log.ts:${hash(LOG.join("\n"))}`, SINCE],
            marked: {
              [SINCE]: {
                rev: "c0",
                at: "2026-11-25T10:00:00.000Z",
                file: "src/retry.ts",
                lines: RETRY_THEN,
              },
            },
            answers: {},
            ...(seen && { seen }),
          },
        },
      },
    },
  });

/** The session s1, open in the app: a must-fix on the branch fix, a question it answered, an FYI on nothing; and a tour of fix. */
const STORED = () =>
  new Map([
    [`${STORE}/review.json`, REVIEW()],
    [`${STORE}/sessions/active`, "s1\n"],
    [
      `${STORE}/sessions/s1.json`,
      JSON.stringify([
        {
          id: "n-1",
          session: "s1",
          entry: "branch:fix",
          kind: "must-fix",
          at: { file: "src/upload.ts", lines: [4, 6] },
          text: "Sort them by age.",
          created: "2026-11-25T10:01:00.000Z",
        },
        {
          id: "n-2",
          session: "s1",
          entry: "branch:fix",
          kind: "question",
          at: { doc: "docs/upload.md", node: "send it" },
          text: "Why 8?",
          created: "2026-11-25T10:02:00.000Z",
          resolved: "2026-11-25T10:30:00.000Z",
          reply: "The API takes 8 at once.",
        },
        {
          id: "n-3",
          session: "s1",
          kind: "fyi",
          at: {},
          text: "Mind the log.",
          created: "2026-11-25T10:03:00.000Z",
        },
      ]),
    ],
    [
      `${STORE}/tours/branch%3Afix.json`,
      JSON.stringify({
        entry: "branch:fix",
        title: "The oldest batch first",
        intro: "Batches waited too long.",
        steps: [
          {
            title: "Picking",
            at: {
              doc: "docs/upload.md",
              node: "pick the oldest batch",
              file: "src/upload.ts",
              symbol: "nextBatch",
            },
            text: "Sorted by size.",
          },
          {
            title: "Waiting",
            at: { doc: "docs/retry.md", node: "wait" },
            text: "Twice as long each time.",
          },
        ],
        written: "2026-11-25T11:00:00.000Z",
      }),
    ],
  ]);

test("the Session tab shows the session the app shows, each note with what it asks, its place, its words and the reply; and whose turn it is", async ($, on) => {
  shop(on, { store: STORED() });
  for (const surface of SURFACES) {
    await run($, "fix");
    const ui = await $.ui.mount({ ...seat(NARROW, 30), surface });
    await ui.press({ key: "tab:session" });
    expect(await rows(ui, "session")).toEqual([
      "Review session s1: 2 open of 3 · the agent's turn on branch:fix: 1 must-fix open",
      " ",
      "○ n-1 must-fix · on branch:fix · src/upload.ts:4-6",
      "  Sort them by age.",
      "● n-2 question · on branch:fix · docs/upload.md › send it",
      "  Why 8?",
      "  ↳ The API takes 8 at once.",
      "○ n-3 FYI",
      "  Mind the log.",
    ]);
    await ui.press({ key: "tab:review" });
    expect(await top(ui, "tree")).toBe("n:0");
    await ui.unmount();
  }
});

test("the Session tab's turn: nothing open on the change is yours; with no session, it says how to start one", async ($, on) => {
  const store = STORED();
  shop(on, { store });
  await run($, "topic");
  const ui = await $.ui.mount({ ...seat(NARROW, 30), surface: "desktop" });
  await ui.press({ key: "tab:session" });
  expect((await rows(ui, "session"))[0]).toBe(
    "Review session s1: 2 open of 3 · your turn on branch:topic: not reviewed yet"
  );
  store.clear();
  await run($, "topic");
  await ui.press({ key: "tab:session" });
  expect(await rows(ui, "session")).toEqual([
    "No review session yet: leave notes in the treefy app, or right-click a reply in the desktop app.",
  ]);
  await ui.unmount();
});

test("the Tour tab walks the review's tour a step at a time, and Show in review opens the step's node", async ($, on) => {
  shop(on, { store: STORED() });
  for (const surface of SURFACES) {
    await run($, "fix");
    const ui = await $.ui.mount({ ...seat(NARROW, 30), surface });
    await ui.press({ key: "tab:tour" });
    expect(await rows(ui, "tour")).toEqual([
      "The oldest batch first · step 1 of 2",
      "Batches waited too long.",
      " ",
      "Picking",
      "at: docs/upload.md › pick the oldest batch",
      "code: src/upload.ts#nextBatch",
      "Sorted by size.",
    ]);
    await ui.press({ key: "tour:next" });
    expect(await rows(ui, "tour")).toEqual([
      "The oldest batch first · step 2 of 2",
      " ",
      "Waiting",
      "at: docs/retry.md › wait",
      "Twice as long each time.",
    ]);
    await ui.press({ key: "tour:show" });
    // The review, at the step's flow, its node selected and its hunks at the top of the code
    expect(await top(ui, "code")).toBe("src/retry.ts +1 −1");
    expect(await top(ui, "tree")).toBe("n:0");
    await ui.press({ key: "tab:tour" });
    await ui.press({ key: "tour:back" });
    expect((await rows(ui, "tour"))[0]).toBe(
      "The oldest batch first · step 1 of 2"
    );
    await ui.unmount();
  }
  await run($, "topic");
  const ui = await $.ui.mount({ ...seat(NARROW, 30), surface: "desktop" });
  await ui.press({ key: "tab:tour" });
  expect(await rows(ui, "tour")).toEqual([
    "No tour of branch:topic yet: the agent writes one once the change is ready, or treefy's tour writer does.",
  ]);
  await ui.unmount();
});

test("Open in treefy has the app connect this repo and show this review; when the app isn't running, it starts it in the repo first", async ($, on) => {
  const posted: [string, unknown, unknown][] = [];
  const toasts: string[] = [];
  const ran: (readonly string[])[] = [];
  let up = true;
  // The run's key, in the file only you can read, goes with every ask
  const store = new Map([["/home/me/.config/treefy/keys/8733", "k1"]]);
  mock.env(on, { HOME: "/home/me" });
  shop(on, { ran, store });
  on("ui.toast", (_, e) => (toasts.push(e.text), { value: undefined }));
  on("http.fetch", (_, e) => {
    // The app answers once something started it
    if (!up && !ran.some((x) => x[0] === "sh")) {
      return { deny: "connection refused" };
    }
    const u = new URL(e.url);
    if (e.init?.method !== "POST") {
      return {
        value: { status: 200, ok: true, headers: {}, text: '["shop"]' },
      };
    }
    posted.push([
      u.pathname,
      JSON.parse(String(e.init.body)),
      (e.init.headers as Record<string, string>)?.authorization,
    ]);
    const body = u.pathname === "/api/projects" ? { name: "shop" } : null;
    return {
      value: {
        status: body ? 200 : 204,
        ok: true,
        headers: {},
        text: body ? JSON.stringify(body) : "",
      },
    };
  });
  await run($, "fix");
  const ui = await $.ui.mount({ ...seat(NARROW, 30), surface: "desktop" });
  const shown = [
    ["/api/projects", { path: ROOT }, "Bearer k1"],
    [
      "/api/open",
      { project: "shop", route: "review?entry=branch%3Afix" },
      "Bearer k1",
    ],
  ];
  await ui.press({ key: "open" });
  expect([posted, ran]).toEqual([shown, []]);
  // Not running: started in the repo, in the background (the installed treefy app), then asked as before
  up = false;
  posted.length = 0;
  await ui.press({ key: "open" });
  expect(ran).toEqual([["sh", "-c", START, "sh", ROOT]]);
  expect(posted).toEqual(shown);
  expect(toasts).toEqual([]);
  await ui.unmount();
});

/** The first words of each row a keyed column shows, its buttons left out. */
const words = async (ui: Pane, key: string) =>
  ((await ui.find({ key }))?.children ?? []).map((row) =>
    shown((row as Desc).children?.[0])
  );

const pr = (more: object) => ({
  state: "open",
  base: "main",
  created: "2026-11-25T09:00:00.000Z",
  additions: 1,
  deletions: 1,
  files: [],
  mentions: [],
  ...more,
});
/** The shop's PRs as treefy app serves them: a stack of two, one whose checks fail, and a branch with no PR that conflicts. */
const GRAPH = {
  base: "main",
  source: "github",
  method: "squash",
  prs: [
    pr({
      id: "pr:1",
      number: 1,
      title: "Pick the oldest batch",
      head: "fix",
      entry: "branch:fix",
      sha: "a".repeat(40),
      checks: { state: "pass", pass: 3, fail: 0, pending: 0, failing: [] },
      review: "approved",
      merge: "ready",
    }),
    pr({
      id: "pr:2",
      number: 2,
      title: "Retry longer",
      base: "fix",
      head: "topic",
      parent: "pr:1",
      entry: "branch:topic",
      sha: "b".repeat(40),
      checks: { state: "pending", pass: 1, fail: 0, pending: 2, failing: [] },
      review: "required",
      restack: true,
    }),
    pr({
      id: "pr:3",
      number: 3,
      title: "Log line",
      head: "log",
      sha: "c".repeat(40),
      checks: {
        state: "fail",
        pass: 1,
        fail: 1,
        pending: 0,
        failing: [{ name: "test" }],
      },
    }),
    pr({
      id: "branch:wt/x",
      title: "wt/x",
      state: "local",
      head: "wt/x",
      entry: "branch:wt/x",
      conflicts: [{ with: "main", files: ["src/upload.ts"] }],
    }),
  ],
};
const PLAN = {
  onto: "fix",
  steps: [{ branch: "topic", on: "fix", from: "c0", moves: ["topic-2"] }],
  dirty: [],
};

test("the PRs tab: the repo's PRs from treefy app as stacks, each with its checks, conflicts and whose turn; merge when ready and restack, each after a confirm", async ($, on) => {
  const posted: [string, unknown][] = [];
  const toasts: string[] = [];
  let up = true;
  // The run's key, in the file only you can read, goes with every ask
  const store = new Map([["/home/me/.config/treefy/keys/8733", "k1"]]);
  const sent = new Set<unknown>();
  mock.env(on, { HOME: "/home/me" });
  shop(on, { store });
  on("ui.toast", (_, e) => (toasts.push(e.text), { value: undefined }));
  on("http.fetch", (_, e) => {
    if (!up) {
      return { deny: "connection refused" };
    }
    sent.add((e.init?.headers as Record<string, string>)?.authorization);
    const u = new URL(e.url);
    const answer = (body: unknown) => ({
      value: { status: 200, ok: true, headers: {}, text: JSON.stringify(body) },
    });
    if (e.init?.method === "POST") {
      const body = JSON.parse(String(e.init.body));
      posted.push([u.pathname, body]);
      return answer(
        u.pathname === "/api/prs/merge"
          ? { said: "auto-merge on" }
          : body.dry
            ? { plan: PLAN, tag: "t1" }
            : { done: ["topic", "topic-2"] }
      );
    }
    return answer(
      u.pathname === "/api/projects"
        ? ["workspace", "shop"]
        : u.pathname === "/api/project"
          ? {
              name: u.searchParams.get("project"),
              root:
                u.searchParams.get("project") === "shop" ? ROOT : "/elsewhere",
            }
          : GRAPH
    );
  });
  await run($, "fix");
  const ui = await $.ui.mount({ ...seat(WIDE, 30), surface: "desktop" });
  await ui.press({ key: "tab:prs" });
  expect(await words(ui, "prs")).toEqual([
    "PRs of shop into main, from GitHub · merged by squash",
    " ",
    "#1 Pick the oldest batch · checks pass · ready to merge: approved on GitHub",
    "  #2 Retry longer · checks running · stacked on #1, which moved on · your turn: review required",
    "#3 Log line · checks fail: test · the agent's turn: its checks fail",
    "wt/x · no PR · conflicts with main in src/upload.ts · the agent's turn: it conflicts with main",
  ]);
  expect(await keys(ui, "pr:")).toEqual(["pr:merge:1", "pr:restack:topic"]);

  // Merge when ready: confirmed, then auto-merge on GitHub for the head seen
  await ui.press({ key: "pr:merge:1" });
  expect((await words(ui, "prs"))[1]).toBe(
    "Merge #1 by squash once GitHub allows it, at its head aaaaaaa?"
  );
  await ui.press({ key: "prs:confirm" });
  expect(posted).toEqual([
    ["/api/prs/merge", { number: 1, method: "squash", sha: "a".repeat(40) }],
  ]);
  expect(toasts).toEqual(["#1: auto-merge on"]);

  // Restack: what it would do first, then that, by its tag
  await ui.press({ key: "pr:restack:topic" });
  expect(posted.at(-1)).toEqual([
    "/api/prs/restack",
    { branch: "topic", dry: true },
  ]);
  expect((await words(ui, "prs"))[1]).toBe(
    "Restack onto fix's new commits: topic on fix, topic-2 with it?"
  );
  await ui.press({ key: "prs:confirm" });
  expect(posted.at(-1)).toEqual([
    "/api/prs/restack",
    { branch: "topic", tag: "t1" },
  ]);
  expect(toasts.at(-1)).toBe("Restacked topic, topic-2");
  // Cancel leaves it
  await ui.press({ key: "pr:merge:1" });
  await ui.press({ key: "prs:cancel" });
  expect((await words(ui, "prs"))[1]).toBe(" ");
  expect(posted).toHaveLength(3);
  expect(sent).toEqual(new Set(["Bearer k1"]));

  // With treefy app down, the tab says how to start it
  up = false;
  await ui.press({ key: "prs:again" });
  expect(await words(ui, "prs")).toEqual([
    "The treefy app isn't running: open it from your app menu, or run treefy app, then read again.",
  ]);
  await ui.unmount();
});

test("the Change tab shows the marks the app set: each change reviewed, or changed since you marked it, and follows the app's marks within seconds", async ($, on) => {
  const store = STORED();
  const clock = mock.clock(on);
  started(on);
  shop(on, { store });
  await start($);
  await run($, "fix");
  const ui = await $.ui.mount({ ...seat(NARROW, 30), surface: "desktop" });
  const head = async (key: string) => (await ui.find({ key }))?.text ?? "";
  expect(await head("h:src/log.ts:0")).toMatch(/^✓ /);
  expect(await head("h:src/retry.ts:0")).toMatch(
    /^↻ .*changed since you marked it/
  );
  // A change the app has no mark for says nothing
  expect(await head("h:src/upload.ts:0")).not.toMatch(/[✓↻]|marked/);
  // Taking the mark back in the app: the pane follows
  store.set(
    `${STORE}/review.json`,
    JSON.stringify({ version: 1, projects: { "": { entries: {} } } })
  );
  await clock.advance(5000);
  expect(await head("h:src/log.ts:0")).not.toMatch(/[✓↻]|marked/);
  expect(await head("h:src/retry.ts:0")).not.toMatch(/[✓↻]|marked/);
  await ui.unmount();
});

test("the Session tab's turn weighs when you looked, as the app does: not reviewed yet, new changes, an answer since, else the notes", async ($, on) => {
  const store = STORED();
  shop(on, { store });
  const turn = async (seen: object | null) => {
    store.set(`${STORE}/review.json`, REVIEW(seen));
    await run($, "fix");
    const ui = await $.ui.mount({ ...seat(NARROW, 30), surface: "desktop" });
    await ui.press({ key: "tab:session" });
    const [first] = await rows(ui, "session");
    await ui.unmount();
    return first;
  };
  const on1 = "Review session s1: 2 open of 3 · ";
  expect(await turn(null)).toBe(
    `${on1}your turn on branch:fix: not reviewed yet`
  );
  expect(await turn({ rev: "c0", at: "2026-11-25T11:00:00.000Z" })).toBe(
    `${on1}your turn on branch:fix: new changes since you looked`
  );
  expect(await turn({ rev: "c1", at: "2026-11-25T10:10:00.000Z" })).toBe(
    `${on1}your turn on branch:fix: 1 answer since you looked`
  );
  expect(await turn({ rev: "c1", at: "2026-11-25T11:00:00.000Z" })).toBe(
    `${on1}the agent's turn on branch:fix: 1 must-fix open`
  );
});
