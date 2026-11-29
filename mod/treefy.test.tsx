import type { On } from "claude-code";
import { expect, test } from "claude-code/testing";
import type { FoundElement, Mounted } from "claude-code/testing";

import { parse, tidy } from "../packages/core/src";
import { REVIEW } from "./register";
import { ACCENT, CHANGE, CHIP, FOUND, H, HIT, MAX_LINES, SEL } from "./view";

const SURFACES = ["desktop", "mobile"] as const;
type Surface = (typeof SURFACES)[number];

const t = (...lines: string[]) => lines.join("\n");

const SMALL = t(
  "Legend: ① first fix · ② second fix",
  "Upload job outcome",
  "├── 1. success → mark files copied",
  "│   ├── real copy ...... VERIFIED",
  "│   └── spare / empty ...... log line only",
  "└── 2. failed → alert",
  "    └── ② nothing sent → slots handed back ← see the nightly retry",
  "          (spare → placeholder; real → requeued)"
);

/** samples/flow.txt (a test can't read files): the stand-in for the design doc's 57-line flow. */
const FLOW = t(
  "Legend: ① round 1 (fixes #12, #13) · ② round 2 (fix #15)",
  "Nightly backup: copy every volume offsite before its retention window closes (W)",
  "│",
  "├── 1. Who starts a backup → backup(volume)",
  "│   ├── scheduled_run ........ the nightly timer, per region",
  '│   ├── manual_run ... someone presses "Back up now"',
  "│   ├── catch-up timer ...... per region at catchUpHours (default 4 hours)",
  "│   │   ├── first copy: last run before the volume's deadline (D)",
  "│   │   │     └── missed → copied on a later run while W is open",
  "│   │   ├── retry: every run, for volumes still marked PENDING",
  "│   │   │     (W open, spare slots allowed) ← everything parked below lands here",
  "│   │   └── from D+3 days (or the last run before W): the slow tier when slots run out",
  "│   └── restore_check ......... volumes a restore test found stale",
  "│",
  "├── 2. backup() picks a target",
  "│   ├── not a volume / read-only / past W / backups disabled → skip",
  "│   ├── its own bucket → use it",
  "│   ├── spare slot: fast pool → shared pool → slow tier (in its window)",
  "│   │     claimed atomically, never a slot already holding a copy;",
  "│   │     ① regions compared as 2-letter codes",
  "│   ├── nothing → empty run (placeholder), unless empty runs are off",
  "│   └── copy row written → batched per region for 10 min → one upload job",
  "│         ② once batched, nothing fails the run: a failed log or schedule error",
  "│           no longer frees the slot while the batch still sends it",
  "│",
  "├── 3. Uploader: sends the batch to storage (≤ 5 uploads per job)",
  "│   ├── a retry of the same job starts from its saved progress",
  "│   │   ├── ② died mid-send → look in the upload log for our upload",
  "│   │   │     (newer than the mark, same file count)",
  "│   │   │     → landed: read its result │ not landed: send it again",
  "│   │   ├── nothing sent yet → fresh run",
  "│   │   ├── ① replacements fetched but not sent → upload them first",
  "│   │   └── otherwise → already copied, skip",
  "│   ├── reading the result, per rejected file",
  "│   │   ├── 4040 / 4100 (volume gone) → dropped, not fatal",
  "│   │   ├── 4290 on a spare slot → storage gives a replacement",
  "│   │   │     (old row marked [STALE], fresh slot) → next upload",
  "│   │   │   └── ① no replacement left → dropped; the other files keep going",
  "│   │   │       └── all files dropped → the run ends early",
  '│   │   │           └── the batch is logged as "empty" ← see step 5',
  "│   │   └── any other error → held back; ② saved as a drop right away",
  "│   └── a failure before the result is read (network, timeout)",
  "│         → queue retry, resuming as above",
  "│",
  "├── 4. Backend reads the outcome (src/jobs/outcome.ts:42)",
  "│   ├── success → per file",
  "│   │   ├── real copy ....... VERIFIED",
  "│   │   └── spare / empty ... log line only",
  "│   ├── failed → alert ← `alerts.ts#notify`",
  "│   │   └── ② nothing reached storage → every slot handed back",
  "│   │         (spare → placeholder + slot freed; real → requeued)",
  "│   └── retry by hand",
  "│       ├── refused when the failure freed slots",
  "│       └── allowed after a mid-send death",
  "│",
  "└── 5. Next nightly run: every placeholder is retried while W is open",
  "      the newest copy wins by id when two rows tie,",
  "        so a parked placeholder beats the stale row before it"
);

const fenced = (tree: string, tag = "tree") =>
  t("Here it is:", "", `\`\`\`${tag}`, tree, "```", "", "That is the flow.");
const reply = (text: string) =>
  ({
    plugin: "treefy",
    component: "AssistantMessage",
    props: { text, isFirstOfReply: true },
  }) as const;

type Reply = Mounted<Surface, "AssistantMessage">;

/** Types a search into the search field, as each keystroke does. */
const find = (ui: Reply, q: string) =>
  ui.input({ key: "t0/q", text: q, kind: "change" });
/** Enter in the search field: the next match. */
const next = (ui: Reply, q: string) => ui.input({ key: "t0/q", text: q });

/** A test hook beneath the mod stands for the engine: it draws a reply's markdown as one Text. */
const engine = (on: On) =>
  on("ui.render", { component: "AssistantMessage" }, ($, e) => {
    const { Text } = $.ui.resolve(e);
    return <Text>engine: {e.props.text}</Text>;
  });

/** The node rows a tree block draws now, by id: each node's name is the Button that folds and selects it. */
const rows = async (ui: Reply, block = "t0") =>
  (await ui.findAll({ type: "Button" })).flatMap(
    (b) => b.key?.match(new RegExp(`^${block}/n:([\\d.]+)$`))?.slice(1) ?? []
  );

/** The path above a tree block: its parts' ids and texts, root first. */
const path = async (ui: Reply) =>
  (await ui.findAll({ type: "Button" })).flatMap((b) =>
    b.key?.startsWith("t0/p:") ? [[b.key.slice(5), b.text]] : []
  );

/** A node's row: its rails, its words. */
const row = (ui: Reply, id: string, block = "t0") =>
  ui.find({ key: `${block}/r:${id}` });
/** The picture of a row's rails and dot. */
const rails = async (ui: Reply, id: string) =>
  ((await row(ui, id))?.children ?? []).find(
    (c): c is { type: "Svg"; props: Record<string, unknown> } =>
      (c as FoundElement).type === "Svg"
  )?.props;

/** How many elements and strings a drawing holds: the desktop draws at most 2,000. */
const size = (el: unknown): number =>
  typeof el === "string"
    ? 1
    : 1 +
      (((el as { children?: unknown[] }).children ?? []) as unknown[]).reduce(
        (n: number, c) => n + size(c),
        0
      );

test("a tree block in a reply draws as a tree view, the prose around it as the engine draws it", async ($, on) => {
  engine(on);
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(SMALL)), surface });
    expect(
      (await ui.find({ type: "Text", text: /^engine: Here it is:/ }))?.text
    ).toBe("engine: Here it is:");
    expect(
      (await ui.find({ type: "Text", text: /^engine: That is/ }))?.text
    ).toBe("engine: That is the flow.");
    expect((await ui.find({ key: "t0/n:0" }))?.text).toBe("Upload job outcome");
    expect((await ui.find({ key: "t0/n:0.0" }))?.text).toBe("success");
    expect((await row(ui, "0.0"))?.text).toContain("mark files copied");
    expect((await ui.find({ key: "t0/n:0.1.0" }))?.text).toBe("nothing sent");
    await ui.unmount();
  }
});

test("a reply without a tree is left to the engine", async ($, on) => {
  engine(on);
  const text = t(
    "Run this:",
    "```ts",
    "const a = 1 // │ not a tree",
    "```",
    "└── not fenced"
  );
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(text), surface });
    expect((await ui.drawn()).type).toBe("Text");
    expect((await ui.find({ type: "Text" }))?.text).toBe(`engine: ${text}`);
    await ui.unmount();
  }
});

test("the gate: the flow tree folds, searches and shows its path in a reply, in the desktop and phone apps", async ($, on) => {
  engine(on);
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(FLOW)), surface });
    expect(await rows(ui)).toHaveLength(21);
    await ui.press({ key: "t0/n:0.2" });
    expect(await rows(ui)).toHaveLength(18);
    await find(ui, "batch is logged");
    await next(ui, "batch is logged");
    expect((await path(ui)).map(([id]) => id)).toEqual([
      "0",
      "0.2",
      "0.2.1",
      "0.2.1.1",
      "0.2.1.1.0",
      "0.2.1.1.0.0",
      "0.2.1.1.0.0.0",
    ]);
    expect(await rows(ui)).toContain("0.2.1.1.0.0.0");
    await ui.press({ key: "t0/p:0.2.1" });
    expect((await path(ui)).at(-1)?.[0]).toBe("0.2.1");
    expect(
      (await ui.find({ type: "Text", text: /^engine: That is the flow\.$/ }))
        ?.text
    ).toBe("engine: That is the flow.");
    await ui.unmount();
  }
});

test("each node is a row of one line: its rails and dot a picture of fixed size, the dot saying what the node is", async ($) => {
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(SMALL)), surface });
    expect(await rails(ui, "0")).toMatchObject({ alt: "the root", height: H });
    expect((await rails(ui, "0.0"))?.alt).toBe("a node, step 1");
    expect((await rails(ui, "0.1.0"))?.alt).toBe("a node");
    for (const id of ["0", "0.0", "0.0.1", "0.1.0"]) {
      const svg = await rails(ui, id);
      expect(typeof svg?.width).toBe("number");
      expect(svg?.source).toContain("currentColor");
    }
    expect(
      (await ui.find({ type: "Text", text: /^mark files copied$/ }))?.props
    ).toMatchObject({ dimColor: true, maxLines: 1 });
    await ui.press({ key: "t0/n:0.0" });
    expect((await rails(ui, "0.0"))?.alt).toBe(
      "a node, step 1, 2 lines folded"
    );
    await ui.unmount();
  }
});

test("a line reads as the app draws it: its step a badge, its name, what it says quieter after a dot, its code as chips", async ($) => {
  const tree = t(
    "Root",
    "├── 1. step → outcome ← cross-link",
    '├── call `run(x)` "quoted" (an aside) #42 a │ b ②',
    "├── short ... desc one",
    "├── a_longer_label ... desc two",
    "└── open src/job.ts:120 or `job.ts#retry`",
    "      then lib/a.ts:3"
  );
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(tree)), surface });
    const look = async (text: RegExp) =>
      (await ui.find({ type: "Text", text }))?.props;
    expect((await ui.find({ key: "t0/n:0.0" }))?.text).toBe("step");
    expect(await look(/^step$/)).toMatchObject({ weight: "semibold" });
    expect((await row(ui, "0.0"))?.text).toMatch(/step.*·.*outcome/);
    expect((await row(ui, "0.0"))?.text).toContain("← cross-link");
    expect(await look(/^cross-link$/)).toMatchObject({ italic: true });
    expect(await look(/^run\(x\)$/)).toMatchObject({ mono: true });
    expect(await look(/^②$/)).toMatchObject({
      color: "claude",
      weight: "semibold",
    });
    expect((await ui.find({ key: "t0/n:0.1" }))?.text).not.toContain("②");
    expect((await ui.find({ key: "t0/n:0.2" }))?.text).toBe("short");
    expect(await look(/^desc one$/)).toMatchObject({ dimColor: true });
    expect((await ui.find({ key: "t0/n:0.3" }))?.text).toBe("a_longer_label");
    expect((await ui.find({ key: "t0/n:0.4" }))?.text).toBe(
      "open or job.ts#retry"
    );
    expect(await look(/src\/job\.ts:120/)).toMatchObject({
      mono: true,
      backgroundColor: CHIP,
    });
    expect(await ui.findAll({ type: "Link" })).toEqual([]);
    await ui.unmount();
  }
});

test("notes draw under their node, quieter, one line each", async ($) => {
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(SMALL)), surface });
    const note = await ui.find({ key: "t0/note:0.1.0:0" });
    expect(note?.text).toBe("(spare → placeholder; real → requeued)");
    expect(
      (
        await ui.find({
          type: "Text",
          text: /^\(spare → placeholder; real → requeued\)$/,
        })
      )?.props
    ).toMatchObject({ dimColor: true, size: "footnote", maxLines: 1 });
    await ui.unmount();
  }
});

test("the path from the root to the selected line sits above the tree; click a part to jump there", async ($) => {
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(FLOW)), surface });
    expect(await path(ui)).toEqual([]);
    await ui.press({ key: "t0/n:0.0.2" });
    expect((await row(ui, "0.0.2"))?.props.backgroundColor).toBe(SEL);
    expect((await rails(ui, "0.0.2"))?.source).toContain(ACCENT);
    expect((await row(ui, "0.0"))?.props.backgroundColor).toBeUndefined();
    expect(await path(ui)).toEqual([
      ["0", "Nightly backup: copy every volume offsite…"],
      ["0.0", "1. Who starts a backup → backup(volume)"],
      ["0.0.2", "catch-up timer … per region at catchUpHours…"],
    ]);
    await ui.press({ key: "t0/p:0.0" });
    expect((await path(ui)).map(([id]) => id)).toEqual(["0", "0.0"]);

    await ui.press({ key: "t0/open:All" });
    await ui.press({ key: "t0/n:0.2.1.1.0.0.0" });
    await ui.press({ key: "t0/open:1" });
    expect(await rows(ui)).not.toContain("0.2.1.1");
    await ui.press({ key: "t0/p:0.2.1.1" });
    expect(await rows(ui)).toContain("0.2.1.1");
    expect((await path(ui)).map(([id]) => id)).toEqual([
      "0",
      "0.2",
      "0.2.1",
      "0.2.1.1",
    ]);
    await ui.unmount();
  }
});

test("the selected line opens in full under its row when it is too long for one: its words, notes and code", async ($) => {
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({
      ...reply(fenced(FLOW)),
      surface,
      viewport: { columns: 60, rows: 40 },
    });
    await ui.press({ key: "t0/n:0.1.1" });
    expect(await ui.find({ key: "t0/card" })).toBeUndefined();
    await ui.press({ key: "t0/n:0.4" });
    const card = await ui.find({ key: "t0/card" });
    expect(card?.text).toContain(
      "Next nightly run: every placeholder is retried while W is open"
    );
    expect(card?.text).toContain("so a parked placeholder beats the stale row");
    await ui.press({ key: "t0/n:0.3" });
    expect((await ui.find({ key: "t0/card" }))?.text).toContain(
      "src/jobs/outcome.ts:42"
    );
    await ui.unmount();
  }
});

test("search highlights matches, opens their parents and fades the rest; Enter jumps to the next", async ($) => {
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(FLOW)), surface });
    const sel = async () => (await path(ui)).at(-1)?.[0];
    const status = async () =>
      (await ui.find({ type: "Text", text: /match|of \d/ }))?.text;

    expect(await rows(ui)).not.toContain("0.2.1.1");
    await find(ui, "stale");
    expect(await rows(ui)).toContain("0.2.1.1");
    expect(await status()).toBe("3 matches · Enter: next");
    expect(
      (await ui.find({ type: "Text", text: /^STALE$/ }))?.props
    ).toMatchObject(FOUND);
    expect((await row(ui, "0.0.3"))?.props.backgroundColor).toBe(HIT);
    expect((await ui.find({ key: "t0/n:0.1" }))?.props.dimColor).toBe(true);
    expect((await ui.find({ key: "t0/n:0.2" }))?.props.dimColor).toBeFalsy();

    await next(ui, "stale");
    expect([await sel(), await status()]).toEqual([
      "0.0.3",
      "1 of 3 · Enter: next",
    ]);
    await next(ui, "stale");
    await next(ui, "stale");
    expect(await sel()).toBe("0.4");
    await next(ui, "stale");
    expect(await sel()).toBe("0.0.3");

    await ui.press({ key: "t0/clear" });
    expect(await rows(ui)).not.toContain("0.2.1.1");
    expect(await status()).toBeUndefined();
    await ui.unmount();
  }
});

test("a line opened by a search closes by hand while the search holds", async ($) => {
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(FLOW)), surface });
    await find(ui, "STALE");
    await ui.press({ key: "t0/n:0.2.1" });
    expect(await rows(ui)).not.toContain("0.2.1.1");
    await ui.press({ key: "t0/n:0.2.1" });
    expect(await rows(ui)).toContain("0.2.1.1");
    await ui.unmount();
  }
});

test("a legend chip keeps only the lines with that marker", async ($) => {
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(FLOW)), surface });
    expect((await ui.find({ key: "t0/m:①" }))?.text).toBe(
      "① round 1 (fixes #12, #13)"
    );
    await ui.press({ key: "t0/m:②" });
    expect(await rows(ui)).toEqual([
      "0",
      "0.1",
      "0.1.4",
      "0.2",
      "0.2.0",
      "0.2.0.0",
      "0.2.1",
      "0.2.1.2",
      "0.3",
      "0.3.1",
      "0.3.1.0",
    ]);
    await ui.press({ key: "t0/m:②" });
    expect(await rows(ui)).toContain("0.0");
    await ui.press({ key: "t0/m:①" });
    await ui.press({ key: "t0/clear" });
    expect(await rows(ui)).toContain("0.0");
    await ui.unmount();
  }
});

test("in a diff tree added lines are green, removed lines red and struck through; a closed line is marked when something inside changed", async ($) => {
  const tree = t(
    " Upload job outcome",
    " ├── 1. success → mark files copied",
    " │   ├── real copy ....... VERIFIED",
    "-│   └── spare / empty ... no action",
    "+│   └── spare / empty ... log line only",
    " └── 2. failed → alert",
    "+    └── nothing sent → slots handed back",
    "+          (spare → placeholder)"
  );
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(tree, "diff")), surface });
    expect((await row(ui, "0.0.1"))?.props.backgroundColor).toBe(CHANGE["-"]);
    expect((await rails(ui, "0.0.1"))?.alt).toBe("removed");
    expect(
      (await ui.find({ type: "Text", text: /^no action$/ }))?.props
    ).toMatchObject({ strikethrough: true });
    expect((await row(ui, "0.0.2"))?.props.backgroundColor).toBe(CHANGE["+"]);
    expect((await rails(ui, "0.0.2"))?.alt).toBe("added");
    expect((await row(ui, "0.1.0"))?.props.backgroundColor).toBe(CHANGE["+"]);
    expect(
      (await ui.find({ key: "t0/note:0.1.0:0" }))?.props.backgroundColor
    ).toBe(CHANGE["+"]);
    expect((await row(ui, "0.0.0"))?.props.backgroundColor).toBeUndefined();
    expect((await row(ui, "0.0"))?.text).not.toContain("±");
    await ui.press({ key: "t0/n:0.0" });
    expect((await row(ui, "0.0"))?.text).toMatch(/\+3.*±/);
    expect((await rails(ui, "0.0"))?.alt).toBe(
      "a node, step 1, 3 lines folded, changes inside"
    );
    await ui.unmount();
  }
});

test("the text view shows the source as written in Claude's own code block, a diff as a diff; Tidy shows its canonical form", async ($) => {
  const diff = t(" Root", "-├── old ... a", "+├── new ... b", " └── kept");
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({
      ...reply(t(fenced(SMALL), fenced(diff, "diff"))),
      surface,
    });
    const code = async (block: string) =>
      (await ui.findAll({ type: "Code" }))[block === "t0" ? 0 : 1]?.props;
    await ui.press({ key: "t0/text" });
    expect(await rows(ui)).toEqual([]);
    expect(await code("t0")).toMatchObject({ source: SMALL });
    await ui.press({ key: "t0/tidy" });
    expect((await code("t0"))?.source).toBe(tidy(parse(SMALL)).trimEnd());
    await ui.press({ key: "t0/text" });
    expect(await rows(ui)).toContain("0.0");

    expect(await ui.find({ key: "t1/tidy" })).toBeUndefined();
    await ui.press({ key: "t1/text" });
    expect((await ui.findAll({ type: "Code" }))[0]?.props).toMatchObject({
      format: "diff",
      source: t("@@ -1,3 +1,3 @@", diff),
    });
    await ui.unmount();
  }
});

test("in the terminal and the editors a reply keeps Claude's own text: the trees draw in Claude's desktop and phone apps", async ($, on) => {
  engine(on);
  for (const surface of ["terminal", "vscode"] as const) {
    const ui = await $.ui.mount({ ...reply(fenced(SMALL)), surface });
    expect((await ui.find({ type: "Text" }))?.text).toBe(
      `engine: ${fenced(SMALL)}`
    );
    await ui.unmount();
  }
});

test("Review in treefy, on the desktop, opens the treefy app at the change here: the installed treefy started in the background, or how to install it", async ($, on) => {
  const ran: (readonly string[])[] = [];
  const toasts: string[] = [];
  let code = 0;
  on("process.run", (_, e) => {
    ran.push(e.argv);
    return {
      value: {
        exitCode: code,
        stdout: "",
        stderr: "",
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    };
  });
  on("ui.toast", (_, e) => (toasts.push(e.text), { value: undefined }));
  const phone = await $.ui.mount({
    ...reply(fenced(SMALL)),
    surface: "mobile",
  });
  // On the phone it would open a window on the computer, not the phone
  expect(await phone.find({ key: "t0/review" })).toBeUndefined();
  await phone.unmount();
  const ui = await $.ui.mount({ ...reply(fenced(SMALL)), surface: "desktop" });
  expect((await ui.find({ key: "t0/review" }))?.text).toBe("Review in treefy");
  await ui.press({ key: "t0/review" });
  expect(ran).toEqual([["sh", "-c", REVIEW]]);
  expect(toasts).toEqual(["Opening the change in treefy…"]);
  code = 127;
  await ui.press({ key: "t0/review" });
  expect(toasts.at(-1)).toBe(
    "treefy isn't installed: install it with curl -fsSL https://treefy.ouzx.me/install.sh | sh"
  );
  await ui.unmount();
});

test("Copy puts the tree on the clipboard as plain text: as written, or tidied", async ($, on) => {
  const copied: string[] = [];
  on("ui.copy", (_, e) => {
    copied.push(`${e.surface}: ${e.text}`);
    return { value: { isCopied: true } };
  });
  on("ui.toast", () => ({ value: undefined }));
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(SMALL)), surface });
    await ui.press({ key: "t0/copy" });
    await ui.press({ key: "t0/tidy" });
    await ui.press({ key: "t0/copy" });
    expect(copied.splice(0)).toEqual([
      `${surface}: ${SMALL}\n`,
      `${surface}: ${tidy(parse(SMALL))}`,
    ]);
    await ui.unmount();
  }
});

test("click a line to open or close it; a closed line shows how many lines it holds", async ($) => {
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(FLOW)), surface });
    expect(await rows(ui)).toContain("0.0.2");
    expect(await rows(ui)).not.toContain("0.0.2.0");
    expect((await ui.find({ key: "t0/n:0.0.2" }))?.text).toBe("catch-up timer");
    expect((await row(ui, "0.0.2"))?.text).toContain("+4");
    await ui.press({ key: "t0/n:0.0.2" });
    expect(await rows(ui)).toContain("0.0.2.0");
    expect((await row(ui, "0.0.2"))?.text).not.toContain("+4");
    await ui.press({ key: "t0/n:0.0.2" });
    expect(await rows(ui)).not.toContain("0.0.2.0");
    await ui.press({ key: "t0/n:0" });
    expect(await rows(ui)).toEqual(["0"]);
    await ui.unmount();
  }
});

test("Open to 1 / 2 / 3 / All sets every line at once", async ($) => {
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(FLOW)), surface });
    await ui.press({ key: "t0/n:0.0.2" });
    await ui.press({ key: "t0/open:1" });
    expect(await rows(ui)).toEqual(["0", "0.0", "0.1", "0.2", "0.3", "0.4"]);
    await ui.press({ key: "t0/open:3" });
    expect(await rows(ui)).toContain("0.0.2.0");
    expect(await rows(ui)).not.toContain("0.0.2.0.0");
    await ui.press({ key: "t0/open:All" });
    expect(await rows(ui)).toContain("0.2.1.1.0.0.0");
    expect(await rows(ui)).toHaveLength(40);
    expect(size(await ui.drawn())).toBeLessThan(2000);
    await ui.unmount();
  }
});

test("a tree too long to draw whole draws its first lines, and the rest is a press away as text", async ($) => {
  const long = t(
    "Root",
    "└── a",
    "    └── b",
    ...Array.from(
      { length: 1500 },
      (_, i) => `        ├── line ${i} → outcome ${i}`
    )
  );
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(long)), surface });
    await ui.press({ key: "t0/open:All" });
    expect(await rows(ui)).toHaveLength(MAX_LINES);
    expect(size(await ui.drawn())).toBeLessThan(2000);
    expect((await ui.find({ type: "Text", text: /more lines/ }))?.text).toBe(
      `${1503 - MAX_LINES} more lines`
    );
    await ui.press({ key: "t0/more" });
    expect((await ui.find({ type: "Code" }))?.props.source).toBe(long);
    await ui.unmount();
  }
  // Lines rich in marks draw fewer rows: the room counts elements, not lines.
  const rich = t(
    "Root",
    "└── a",
    "    └── b",
    ...Array.from(
      { length: 300 },
      (_, i) =>
        `        ├── ② line \`a\` \`b\` ${i} → \`c\` "d" (e) src/a${i}.ts:3 lib/b.ts:4 ← see \`f\``
    )
  );
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(rich)), surface });
    await ui.press({ key: "t0/open:All" });
    const drawn = (await rows(ui)).length;
    expect(drawn).toBeLessThan(MAX_LINES);
    expect(size(await ui.drawn())).toBeLessThan(2000);
    expect((await ui.find({ type: "Text", text: /more lines/ }))?.text).toBe(
      `${303 - drawn} more lines`
    );
    await ui.unmount();
  }
});

test("a view the engine refuses leaves the whole reply as plain text, not just its last part", async ($, on) => {
  engine(on);
  // The engine refuses control characters in drawn text, so this tree's view fails where the hook draws it.
  const text = t(
    "Intro para.",
    "",
    "```tree",
    "Root",
    "└── a \u001B[31mred",
    "```",
    "",
    "Outro para."
  );
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(text), surface });
    // Not the last part replayed (`engine: Outro para.`): the engine draws the props the hook received, the whole reply.
    expect(await ui.drawn()).toMatchObject({ type: "engine" });
    await ui.unmount();
  }
});

test("a fence holding other fences, or git diff output, is left to the engine as code", async ($, on) => {
  engine(on);
  const example = [
    "````markdown",
    "# Flow",
    "",
    "```text",
    "Root",
    "└── a",
    "```",
    "````",
  ];
  const gitDiff = [
    "```diff",
    "diff --git a/x b/x",
    "@@ -1 +1,2 @@",
    " Root",
    "+└── a",
    "```",
  ];
  const text = t("An example:", ...example, "", "And a patch:", ...gitDiff);
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(text), surface });
    expect((await ui.find({ type: "Text" }))?.text).toBe(`engine: ${text}`);
    await ui.unmount();
  }
});

test("trees are found by their box characters in any fence, each block its own view", async ($, on) => {
  engine(on);
  const text = t(
    "```diff",
    " Root",
    "+├── added",
    " └── kept",
    "```",
    "and",
    "```",
    "Second",
    "└── only child",
    "```"
  );
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(text), surface });
    expect((await ui.find({ key: "t0/n:0.0" }))?.text).toBe("added");
    expect((await ui.find({ key: "t1/n:0.0" }))?.text).toBe("only child");
    expect((await ui.find({ type: "Text", text: /^engine: and/ }))?.text).toBe(
      "engine: and"
    );
    await ui.unmount();
  }
});

test("a search highlight stays on its match after a letter whose lower case is longer (İ)", async ($) => {
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({
      ...reply(fenced(t("Root", "└── a branch ... İstanbul ofisi"))),
      surface,
    });
    await find(ui, "ofisi");
    expect(
      (await ui.find({ type: "Text", text: /^ofisi$/ }))?.props
    ).toMatchObject(FOUND);
    await ui.unmount();
  }
});

test("a tree quoted in another fence keeps that block whole, and a fence closes only as CommonMark closes it", async ($, on) => {
  engine(on);
  const readme = [
    "# Tool",
    "```text",
    "Root",
    "└── a",
    "```",
    "See [docs](https://example.com/x)",
  ];
  const quoted = [
    t(
      "Here is the README:",
      "~~~markdown",
      ...readme,
      "~~~",
      "",
      "That was the README."
    ),
    t(
      "Here is the README:",
      "````markdown",
      ...readme,
      "````",
      "",
      "That was the README."
    ),
  ];
  const indentedClose = t(
    "```text",
    "Root",
    "└── a",
    "    ```",
    "[x](https://example.com/y)",
    "```",
    "after"
  );
  for (const surface of SURFACES) {
    for (const text of quoted) {
      const ui = await $.ui.mount({ ...reply(text), surface });
      expect((await ui.drawn()).type).toBe("Text");
      expect((await ui.find({ type: "Text" }))?.text).toBe(`engine: ${text}`);
      await ui.unmount();
    }
    const ui = await $.ui.mount({ ...reply(indentedClose), surface });
    expect((await ui.find({ type: "Text", text: /^engine: / }))?.text).toBe(
      "engine: after"
    );
    await ui.unmount();
  }
});
