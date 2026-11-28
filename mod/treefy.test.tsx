import type { On } from "claude-code";
import { expect, test } from "claude-code/testing";
import type { Mounted } from "claude-code/testing";

import { parse, tidy } from "../packages/core/src";

const SURFACES = ["terminal", "desktop", "vscode", "mobile"] as const;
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

const fenced = (tree: string, tag = "text") =>
  t("Here it is:", "", `\`\`\`${tag}`, tree, "```", "", "That is the flow.");
const reply = (text: string) =>
  ({
    plugin: "treefy",
    component: "AssistantMessage",
    props: { text, isFirstOfReply: true },
  }) as const;

/** Where a tree block's elements are: in its Client on the surfaces that have one, else in the hook's own tree. */
const at = (surface: Surface, block = "t0") =>
  surface === "terminal" || surface === "desktop" ? { in: block } : {};

/** A tree in a reply, mounted on some of the surfaces. */
type Reply =
  | Mounted<Surface, "AssistantMessage">
  | Mounted<"terminal" | "desktop", "AssistantMessage">;

/** Types a search: into the Client's keys after `/` where it takes them, else into the search field. */
const find = async (ui: Reply, q: string) => {
  if (ui.surface === "vscode" || ui.surface === "mobile") {
    return void (await ui.input({ key: "t0/q", text: q, kind: "change" }));
  }
  for (const key of ["/", ...q]) {
    await (ui as Mounted<"terminal", "AssistantMessage">).key({
      key,
      in: "t0",
    });
  }
};
/** Jumps to the next match: Enter, in the keys or in the search field. */
const next = async (ui: Reply, q: string) => {
  if (ui.surface === "vscode" || ui.surface === "mobile") {
    return void (await ui.input({ key: "t0/q", text: q }));
  }
  await (ui as Mounted<"terminal", "AssistantMessage">).key({
    key: "return",
    in: "t0",
  });
};

/** A test hook beneath the mod stands for the engine: it draws a reply's markdown as one Text. */
const engine = (on: On) =>
  on("ui.render", { component: "AssistantMessage" }, ($, e) => {
    const { Text } = $.ui.resolve(e);
    return <Text>engine: {e.props.text}</Text>;
  });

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
    expect((await ui.find({ key: "t0/n:0", ...at(surface) }))?.text).toContain(
      "Upload job outcome"
    );
    expect(
      (await ui.find({ key: "t0/n:0.0", ...at(surface) }))?.text
    ).toContain("1. success → mark files copied");
    expect(
      (await ui.find({ key: "t0/n:0.1.0", ...at(surface) }))?.text
    ).toContain("② nothing sent");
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

test("the gate: the flow tree folds, searches and shows its path in a reply, in the desktop app and in the terminal", async ($, on) => {
  engine(on);
  for (const surface of ["desktop", "terminal"] as const) {
    const ui = await $.ui.mount({ ...reply(fenced(FLOW)), surface });
    expect(await rows(ui, surface)).toHaveLength(21);
    await ui.press({ key: "t0/n:0.2" });
    expect(await rows(ui, surface)).toHaveLength(18);
    await find(ui, "batch is logged");
    await next(ui, "batch is logged");
    expect((await path(ui, surface)).map(([id]) => id)).toEqual([
      "0",
      "0.2",
      "0.2.1",
      "0.2.1.1",
      "0.2.1.1.0",
      "0.2.1.1.0.0",
      "0.2.1.1.0.0.0",
    ]);
    expect(await rows(ui, surface)).toContain("0.2.1.1.0.0.0");
    await ui.press({ key: "t0/p:0.2.1" });
    expect((await path(ui, surface)).at(-1)?.[0]).toBe("0.2.1");
    expect(
      (await ui.find({ type: "Text", text: /^engine: That is the flow\.$/ }))
        ?.text
    ).toBe("engine: That is the flow.");
    await ui.unmount();
  }
});

test("a view that fails on a surface leaves the reply as plain text", async ($, on) => {
  engine(on);
  // Every line open draws more than a Client may hold, so the surface unmounts it.
  const long = t(
    "Root",
    "└── a",
    "    └── b",
    ...Array.from(
      { length: 1500 },
      (_, i) => `        ├── line ${i} → outcome ${i}`
    )
  );
  for (const surface of ["terminal", "desktop"] as const) {
    const ui = await $.ui.mount({ ...reply(fenced(long)), surface });
    await ui.press({ key: "t0/open:All" });
    expect((await ui.drawn()).type).toBe("Text");
    expect((await ui.find({ type: "Text" }))?.text).toBe(
      `engine: ${fenced(long)}`
    );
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
    expect(
      (await ui.find({ key: "t0/n:0.0", ...at(surface, "t0") }))?.text
    ).toContain("added");
    expect(
      (await ui.find({ key: "t1/n:0.0", ...at(surface, "t1") }))?.text
    ).toContain("only child");
    expect((await ui.find({ type: "Text", text: /^engine: and/ }))?.text).toBe(
      "engine: and"
    );
    await ui.unmount();
  }
});

/** The node rows a tree block draws now, by id. */
const rows = async (
  ui: {
    findAll: (q: {
      type: string;
      in?: string;
    }) => Promise<{ key: string | undefined }[]>;
  },
  surface: Surface,
  block = "t0"
) =>
  (await ui.findAll({ type: "Button", ...at(surface, block) })).flatMap(
    (b) => b.key?.match(new RegExp(`^${block}/n:([\\d.]+)$`))?.slice(1) ?? []
  );

/** The path above a tree block: its parts' ids and texts, root first. */
const path = async (
  ui: {
    findAll: (q: {
      type: string;
      in?: string;
    }) => Promise<{ key: string | undefined; text: string }[]>;
  },
  surface: Surface
) =>
  (await ui.findAll({ type: "Button", ...at(surface) })).flatMap((b) =>
    b.key?.startsWith("t0/p:") ? [[b.key.slice(5), b.text]] : []
  );

test("the path from the root to the selected line sits above the tree; click a part to jump there", async ($) => {
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(FLOW)), surface });
    expect(await path(ui, surface)).toEqual([]);
    await ui.press({ key: "t0/n:0.0.2" });
    expect(
      JSON.stringify(
        (await ui.find({ key: "t0/n:0.0.2", ...at(surface) }))?.children
      )
    ).toContain('"inverse":true');
    expect(
      JSON.stringify(
        (await ui.find({ key: "t0/n:0.0", ...at(surface) }))?.children
      )
    ).not.toContain('"inverse":true');
    expect(await path(ui, surface)).toEqual([
      ["0", "Nightly backup: copy every volume offsite…"],
      ["0.0", "1. Who starts a backup → backup(volume)"],
      ["0.0.2", "catch-up timer … per region at catchUpHours…"],
    ]);
    await ui.press({ key: "t0/p:0.0" });
    expect((await path(ui, surface)).map(([id]) => id)).toEqual(["0", "0.0"]);

    await ui.press({ key: "t0/open:All" });
    await ui.press({ key: "t0/n:0.2.1.1.0.0.0" });
    await ui.press({ key: "t0/open:1" });
    expect(await rows(ui, surface)).not.toContain("0.2.1.1");
    await ui.press({ key: "t0/p:0.2.1.1" });
    expect(await rows(ui, surface)).toContain("0.2.1.1");
    expect((await path(ui, surface)).map(([id]) => id)).toEqual([
      "0",
      "0.2",
      "0.2.1",
      "0.2.1.1",
    ]);
    await ui.unmount();
  }
});

test("keys where a Client takes them: ↑ ↓ Home End move, ← → fold, Enter opens or closes", async ($) => {
  for (const surface of ["terminal", "desktop"] as const) {
    const ui = await $.ui.mount({ ...reply(fenced(FLOW)), surface });
    const key = (name: string) => ui.key({ key: name, in: "t0" });
    const sel = async () => (await path(ui, surface)).at(-1)?.[0];
    await key("down");
    expect(await sel()).toBe("0");
    await key("down");
    await key("right");
    expect(await sel()).toBe("0.0.0");
    await key("up");
    await key("left");
    expect(await sel()).toBe("0.0");
    expect(await rows(ui, surface)).not.toContain("0.0.0");
    await key("left");
    expect(await sel()).toBe("0");
    await key("down");
    await key("right");
    expect(await rows(ui, surface)).toContain("0.0.0");
    await key("end");
    expect(await sel()).toBe("0.4");
    await key("home");
    expect(await sel()).toBe("0");
    await key("return");
    expect(await rows(ui, surface)).toEqual(["0"]);
    await key("return");
    expect(await rows(ui, surface)).toContain("0.0");
    await ui.unmount();
  }
});

test("search highlights matches, opens their parents and fades the rest; Enter jumps to the next", async ($) => {
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(FLOW)), surface });
    const sel = async () => (await path(ui, surface)).at(-1)?.[0];
    const status = async () =>
      (await ui.find({ type: "Text", text: /match|of \d/, ...at(surface) }))
        ?.text;
    const look = async (text: RegExp) =>
      (await ui.find({ type: "Text", text, ...at(surface) }))?.props;

    expect(await rows(ui, surface)).not.toContain("0.2.1.1");
    await find(ui, "stale");
    expect(await rows(ui, surface)).toContain("0.2.1.1");
    expect(await status()).toBe("3 matches · Enter: next");
    expect(await look(/^STALE$/)).toMatchObject({ backgroundColor: "warning" });
    expect(await look(/^2\.$/)).toMatchObject({ dimColor: true });
    expect(await look(/^3\.$/)).not.toMatchObject({ dimColor: true });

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
    expect(await rows(ui, surface)).not.toContain("0.2.1.1");
    expect(await status()).toBeUndefined();
    await ui.unmount();
  }
});

test("where a Client takes the keys, text typed in a burst or without / goes into the search too", async ($) => {
  for (const surface of ["terminal", "desktop"] as const) {
    const ui = await $.ui.mount({ ...reply(fenced(FLOW)), surface });
    const status = async () =>
      (await ui.find({ type: "Text", text: /match|of \d/, in: "t0" }))?.text;
    await ui.key({ key: "/sta", in: "t0" });
    await ui.key({ key: "le", in: "t0" });
    expect(await status()).toBe("3 matches · Enter: next");
    await ui.press({ key: "t0/clear" });
    await ui.key({ key: "S", shift: true, in: "t0" });
    await ui.key({ key: "TALE", in: "t0" });
    await ui.key({ key: "return", in: "t0" });
    expect(await status()).toBe("1 of 3 · Enter: next");
    await ui.unmount();
  }
});

test("a line opened by a search closes by hand while the search holds", async ($) => {
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(FLOW)), surface });
    await find(ui, "STALE");
    await ui.press({ key: "t0/n:0.2.1" });
    expect(await rows(ui, surface)).not.toContain("0.2.1.1");
    await ui.press({ key: "t0/n:0.2.1" });
    expect(await rows(ui, surface)).toContain("0.2.1.1");
    await ui.unmount();
  }
});

test("a legend chip keeps only the lines with that marker", async ($) => {
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(FLOW)), surface });
    expect((await ui.find({ key: "t0/m:①", ...at(surface) }))?.text).toBe(
      "① round 1 (fixes #12, #13)"
    );
    await ui.press({ key: "t0/m:②" });
    expect(await rows(ui, surface)).toEqual([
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
    expect(await rows(ui, surface)).toContain("0.0");
    await ui.press({ key: "t0/m:①" });
    await ui.press({ key: "t0/clear" });
    expect(await rows(ui, surface)).toContain("0.0");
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
    const look = async (text: RegExp) =>
      (await ui.find({ type: "Text", text, ...at(surface) }))?.props;
    expect(await look(/^no action$/)).toMatchObject({
      color: "error",
      strikethrough: true,
    });
    expect(await look(/^log line only$/)).toMatchObject({ color: "success" });
    expect(await look(/^nothing sent$/)).toMatchObject({ color: "success" });
    expect(await look(/^placeholder\)$/)).toMatchObject({ color: "success" });
    expect(await look(/^VERIFIED$/)).not.toMatchObject({ color: "success" });
    expect(
      (await ui.find({ key: "t0/n:0.0", ...at(surface) }))?.text
    ).not.toContain("±");
    await ui.press({ key: "t0/n:0.0" });
    expect((await ui.find({ key: "t0/n:0.0", ...at(surface) }))?.text).toMatch(
      /\+3 ±$/
    );
    await ui.unmount();
  }
});

test("the text view shows the source as written, in the same colors and unfolded; Tidy shows its canonical form", async ($) => {
  const diff = t(" Root", "-├── old ... a", "+├── new ... b", " └── kept");
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({
      ...reply(t(fenced(SMALL), fenced(diff, "diff"))),
      surface,
    });
    const line = async (text: string, block = "t0") =>
      (await ui.find({ type: "Text", text, ...at(surface, block) }))?.text;
    await ui.press({ key: "t0/text" });
    expect(await rows(ui, surface)).toEqual([]);
    expect(await line("real copy")).toBe("│   ├── real copy ...... VERIFIED");
    expect(await line("Legend:")).toBe("Legend: ① first fix · ② second fix");
    expect(
      (
        await ui.find({
          type: "Text",
          text: /^mark files copied$/,
          ...at(surface),
        })
      )?.props
    ).toMatchObject({ color: "claude" });
    await ui.press({ key: "t0/tidy" });
    expect(await line("real copy")).toBe("│   ├── real copy ....... VERIFIED");
    expect(await line("spare / empty")).toBe(
      "│   └── spare / empty ... log line only"
    );
    await ui.press({ key: "t0/text" });
    expect(await rows(ui, surface)).toContain("0.0");

    expect(
      await ui.find({ key: "t1/tidy", ...at(surface, "t1") })
    ).toBeUndefined();
    await ui.press({ key: "t1/text" });
    expect(await line("-├── old", "t1")).toBe("-├── old ... a");
    expect(
      (await ui.find({ type: "Text", text: "-├── old", ...at(surface, "t1") }))
        ?.props
    ).toMatchObject({ color: "error", strikethrough: true });
    expect(await line(" └── kept", "t1")).toBe(" └── kept");
    await ui.unmount();
  }
});

test("the terminal's main screen takes no clicks, so a tree there shows as its text view: the source in the same colors, unfolded", async ($) => {
  const viewport = { columns: 120, rows: 40, isFullscreen: false };
  const ui = await $.ui.mount({
    ...reply(fenced(SMALL)),
    surface: "terminal",
    viewport,
  });
  expect(await ui.find({ type: "Client" })).toBeUndefined();
  expect(await ui.find({ type: "Button" })).toBeUndefined();
  expect((await ui.find({ type: "Text", text: "real copy" }))?.text).toBe(
    "│   ├── real copy ...... VERIFIED"
  );
  expect(
    (await ui.find({ type: "Text", text: /^mark files copied$/ }))?.props
  ).toMatchObject({ color: "claude" });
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

test("marks get their own look, in theme colors that follow the host", async ($, on) => {
  on("session.start", (_, e) => ({ cwd: e.cwd }));
  on("command.register", (_, e) => ({ value: { command: e.name } }));
  await $.session.start({
    cwd: "/repo",
    surface: "terminal",
    isInteractive: true,
  });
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
      (await ui.find({ type: "Text", text, ...at(surface) }))?.props;
    expect(await look(/^├──? ?$/)).toMatchObject({ dimColor: true });
    expect(await look(/^1\.$/)).toMatchObject({ weight: "bold" });
    expect(await look(/^outcome$/)).toMatchObject({ color: "claude" });
    expect(await look(/^cross-link$/)).toMatchObject({ italic: true });
    expect(await look(/^run\(x\)$/)).toMatchObject({ color: "permission" });
    expect(await look(/^"quoted"$/)).toMatchObject({ color: "planMode" });
    expect(await look(/^\(an aside\)$/)).toMatchObject({ dimColor: true });
    expect(await look(/^#42$/)).toMatchObject({ mono: true });
    expect(await look(/^ │ $/)).toMatchObject({ color: "claude" });
    expect(await look(/^②$/)).toMatchObject({
      color: "merged",
      weight: "bold",
    });
    expect(
      (await ui.find({ key: "t0/n:0.2", ...at(surface) }))?.text
    ).toContain("short ............ desc one");
    expect(
      (await ui.find({ key: "t0/n:0.3", ...at(surface) }))?.text
    ).toContain("a_longer_label ... desc two");
    const links = (await ui.findAll({ type: "Link", ...at(surface) })).map(
      (l) => [l.props.href, l.text]
    );
    if (surface === "terminal") {
      expect(links).toEqual([
        ["file:///repo/src/job.ts", "src/job.ts:120"],
        ["file:///repo/job.ts", "job.ts#retry"],
        ["file:///repo/lib/a.ts", "lib/a.ts:3"],
      ]);
      expect((await ui.find({ key: "t0/n:0.4:2", ...at(surface) }))?.text).toBe(
        " or "
      );
    } else {
      expect(links).toEqual([]);
      expect(await look(/^src\/job\.ts:120$/)).toMatchObject({
        underline: true,
      });
    }
    await ui.unmount();
  }
});

test("click a line to open or close it; a closed line shows how many lines it holds", async ($) => {
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(FLOW)), surface });
    expect(await rows(ui, surface)).toContain("0.0.2");
    expect(await rows(ui, surface)).not.toContain("0.0.2.0");
    expect(
      (await ui.find({ key: "t0/n:0.0.2", ...at(surface) }))?.text
    ).toContain("catch-up timer");
    expect(
      (await ui.find({ key: "t0/n:0.0.2", ...at(surface) }))?.text
    ).toMatch(/\+4$/);
    await ui.press({ key: "t0/n:0.0.2" });
    expect(await rows(ui, surface)).toContain("0.0.2.0");
    expect(
      (await ui.find({ key: "t0/n:0.0.2", ...at(surface) }))?.text
    ).not.toMatch(/\+4$/);
    await ui.press({ key: "t0/n:0.0.2" });
    expect(await rows(ui, surface)).not.toContain("0.0.2.0");
    await ui.press({ key: "t0/n:0" });
    expect(await rows(ui, surface)).toEqual(["0"]);
    await ui.unmount();
  }
});

test("Open to 1 / 2 / 3 / All sets every line at once", async ($) => {
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(FLOW)), surface });
    await ui.press({ key: "t0/n:0.0.2" });
    await ui.press({ key: "t0/open:1" });
    expect(await rows(ui, surface)).toEqual([
      "0",
      "0.0",
      "0.1",
      "0.2",
      "0.3",
      "0.4",
    ]);
    await ui.press({ key: "t0/open:3" });
    expect(await rows(ui, surface)).toContain("0.0.2.0");
    expect(await rows(ui, surface)).not.toContain("0.0.2.0.0");
    await ui.press({ key: "t0/open:All" });
    expect(await rows(ui, surface)).toContain("0.2.1.1.0.0.0");
    expect(await rows(ui, surface)).toHaveLength(40);
    await ui.unmount();
  }
});

test("a view the engine refuses leaves the whole reply as plain text, not just its last part", async ($, on) => {
  engine(on);
  // The engine refuses control characters in drawn text, so this tree's view fails where the hook draws it.
  const text = t(
    "Intro para.",
    "",
    "```text",
    "Root",
    "└── a \u001B[31mred",
    "```",
    "",
    "Outro para."
  );
  const mounts = [
    { surface: "vscode" },
    { surface: "mobile" },
    {
      surface: "terminal",
      viewport: { columns: 120, rows: 40, isFullscreen: false },
    },
  ] as const;
  for (const m of mounts) {
    const ui = await $.ui.mount({ ...reply(text), ...m });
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

test("a search highlight stays on its match after a letter whose lower case is longer (İ)", async ($) => {
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({
      ...reply(fenced(t("Root", "└── İstanbul ofisi"))),
      surface,
    });
    await find(ui, "ofis");
    expect(
      (await ui.find({ type: "Text", text: /^ofis$/, ...at(surface) }))?.props
    ).toMatchObject({ backgroundColor: "warning" });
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
