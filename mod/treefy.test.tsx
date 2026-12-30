import type { On } from "claude-code";
import { expect, test } from "claude-code/testing";
import type { FoundElement, Mounted } from "claude-code/testing";

import { OPTION_HUES, STEP_HUES } from "../packages/core/src";
import { DRAW } from "./register";
import { ACCENT, CHANGE, H, HUES, REF_HUE, SEL } from "./view";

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

/** A test hook beneath the mod stands for the engine: it draws a reply's markdown as one Text. */
const engine = (on: On) =>
  on("ui.render", { component: "AssistantMessage" }, ($, e) => {
    const { Text } = $.ui.resolve(e);
    return <Text>engine: {e.props.text}</Text>;
  });

/** The node rows a tree block draws now, by id. */
const rows = async (ui: Reply, block = "t0") =>
  (await ui.findAll({ type: "Box" })).flatMap(
    (b) => b.key?.match(new RegExp(`^${block}/r:([\\d.]+)$`))?.slice(1) ?? []
  );

/** A node's name, the first words in its row. */
const named = async (ui: Reply, id: string, block = "t0") => {
  const words = (el: FoundElement | undefined): FoundElement | undefined =>
    el?.type === "Text"
      ? el
      : (el?.children ?? [])
          .filter((c): c is FoundElement => typeof c === "object")
          .map(words)
          .find(Boolean);
  const text = (el: unknown): string =>
    typeof el === "string"
      ? el
      : ((el as FoundElement).children ?? []).map(text).join("");
  const r = await ui.find({ key: `${block}/r:${id}` });
  // Past the rails and the badges, in the row's words: the name first in them, up to what a fold hides or what it says
  const said = (words(r?.children.at(-1) as FoundElement)?.children ?? []).map(
    text
  );
  const end = said.findIndex((w) => /^ (?:·|\+\d|±)/.test(w));
  return said.slice(0, end === -1 ? undefined : end).join("") || undefined;
};

/** A node's row: its rails, its words. */
const row = (ui: Reply, id: string, block = "t0") =>
  ui.find({ key: `${block}/r:${id}` });
type Drawn = { type: string; props: Record<string, unknown> };
/** Every picture in an element, in the order drawn. */
const pictures = (el: unknown): Drawn[] =>
  el && typeof el === "object"
    ? [
        ...((el as FoundElement).type === "Svg" ? [el as Drawn] : []),
        ...((el as FoundElement).children ?? []).flatMap(pictures),
      ]
    : [];
/** A row's lines: one picture laid under the row, taller than it. */
const LINES = "its lines";
/** The pictures in a row past its lines: its dot first, then its step's badge and its markers. */
const pics = async (ui: Reply, id: string, block = "t0") =>
  pictures(await row(ui, id, block))
    .map((p) => p.props)
    .filter((p) => p.alt !== LINES);
/** The picture of a row's dot. */
const rails = async (ui: Reply, id: string, block = "t0") =>
  (await pics(ui, id, block))[0];
/** The picture of a row's lines, by the row's key. */
const lines = async (ui: Reply, key: string) =>
  pictures(await ui.find({ key })).find((p) => p.props.alt === LINES)?.props;
/** The strokes in a picture of lines that start at its top at `x`. */
const fromTop = (source: unknown, x: number) =>
  [
    ...String(source).matchAll(
      new RegExp(`<line x1="${x}" y1="0"|<path d="M${x} 0[ V]`, "g")
    ),
  ].length;
/** What an element of this key changes under the pointer, as drawn: beside its props, where a found element has none. */
const hover = async (ui: Reply, key: string) => {
  type El = { props?: { key?: string }; hover?: object; children?: unknown[] };
  const walk = (el: El): El | undefined =>
    el?.props?.key === key
      ? el
      : (el?.children ?? [])
          .map((c) => (c && typeof c === "object" ? walk(c as El) : undefined))
          .find(Boolean);
  return walk((await ui.drawn()) as El)?.hover;
};

/** The row highlighted in a tree, if any. */
const lit = async (ui: Reply, block = "t0") => {
  const out = [];
  for (const id of await rows(ui, block)) {
    if ((await row(ui, id, block))?.props.backgroundColor === SEL) {
      out.push(id);
    }
  }
  return out;
};

/** Every Button in an element, in the order drawn, by key. */
const presses = (el: unknown): string[] =>
  el && typeof el === "object"
    ? [
        ...((el as FoundElement).type === "Button"
          ? [String((el as FoundElement).props.key)]
          : []),
        ...((el as FoundElement).children ?? []).flatMap(presses),
      ]
    : [];

/** How many elements and strings a drawing holds: the desktop draws at most 2,000. */
const size = (el: unknown): number =>
  typeof el === "string"
    ? 1
    : 1 +
      (((el as { children?: unknown[] }).children ?? []) as unknown[]).reduce(
        (n: number, c) => n + size(c),
        0
      );

/** The characters a drawing's texts hold, as the apps count them: its strings, each element's label and alt, and a Box's key. */
const chars = (el: unknown): number =>
  typeof el === "string"
    ? el.length
    : [
        "label",
        "alt",
        ...((el as { type?: string }).type === "Box" ? ["key"] : []),
      ].reduce((n, k) => {
        const v = (el as { props?: Record<string, unknown> }).props?.[k];
        return n + (typeof v === "string" ? v.length : 0);
      }, 0) +
      (((el as { children?: unknown[] }).children ?? []) as unknown[]).reduce(
        (n: number, c) => n + chars(c),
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
    expect(await named(ui, "0")).toBe("Upload job outcome");
    expect(await named(ui, "0.0")).toBe("success");
    expect((await row(ui, "0.0"))?.text).toContain("mark files copied");
    expect(await named(ui, "0.1.0")).toBe("nothing sent");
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

test("the gate: the flow tree draws whole, folds by its badges and highlights the row clicked, in the desktop and phone apps", async ($, on) => {
  engine(on);
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(FLOW)), surface });
    expect(await rows(ui)).toHaveLength(40);
    await ui.press({ key: "t0/f:0.2" });
    expect(await rows(ui)).toHaveLength(27);
    await ui.press({ key: "t0/n:0.3.1.0" });
    expect(await lit(ui)).toEqual(["0.3.1.0"]);
    expect(
      (await ui.find({ type: "Text", text: /^engine: That is the flow\.$/ }))
        ?.text
    ).toBe("engine: That is the flow.");
    expect(size(await ui.drawn())).toBeLessThan(2000);
    await ui.unmount();
  }
});

test("a tree shows every line when it first draws", async ($) => {
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(FLOW)), surface });
    expect(await rows(ui)).toContain("0.2.1.1.0.0.0");
    expect(await rows(ui)).toContain("0.0.2.0.0");
    expect((await row(ui, "0.0.2"))?.text).not.toContain("+4");
    expect(await ui.find({ key: "t0/open:All" })).toBeUndefined();
    await ui.unmount();
  }
});

test("each node is a row with room around its words: its dot a picture of fixed size, saying what the node is", async ($) => {
  expect(H).toBeGreaterThanOrEqual(32);
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(SMALL)), surface });
    expect(await rails(ui, "0")).toMatchObject({ alt: "the root", height: H });
    expect((await rails(ui, "0.0"))?.alt).toBe("a node, step 1");
    expect((await rails(ui, "0.1.0"))?.alt).toBe("a node");
    for (const id of ["0", "0.0", "0.0.1", "0.1.0"]) {
      expect(typeof (await rails(ui, id))?.width).toBe("number");
    }
    expect((await rails(ui, "0"))?.source).toContain("currentColor");
    expect(
      (await ui.find({ type: "Text", text: /^mark files copied$/ }))?.props
    ).toMatchObject({ dimColor: true });
    await ui.press({ key: "t0/f:0.0" });
    expect((await rails(ui, "0.0"))?.alt).toBe(
      "a node, step 1, 2 lines folded"
    );
    await ui.unmount();
  }
});

test("long text wraps onto the next lines, never cut: names, what they say, notes, code and titles", async ($) => {
  const long = "word ".repeat(60).trim();
  const tree = t(
    `Root ${long}`,
    `├── 1. step ${long} → said ${long} src/${"deep/".repeat(20)}job.ts:1`,
    `│     note ${long}`,
    "└── b"
  );
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({
      ...reply(t(`\`\`\`tree Title ${long}`, tree, "```")),
      surface,
    });
    const texts = await ui.findAll({ type: "Text" });
    expect(texts.length).toBeGreaterThan(5);
    for (const el of texts) {
      expect(el.props.maxLines).toBeUndefined();
      expect(el.props.wrap ?? "wrap").toBe("wrap");
    }
    await ui.unmount();
  }
});

test("the rails run down beside a row's wrapped lines: its lines a picture laid under the row, taller than it, cut at its foot", async ($) => {
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(SMALL)), surface });
    for (const key of ["t0/r:0", "t0/r:0.0", "t0/r:0.0.1", "t0/note:0.1.0:0"]) {
      const r = (await ui.find({ key }))!;
      expect(r.props).toMatchObject({
        position: "relative",
        overflow: "hidden",
      });
      const [under] = r.children as FoundElement[];
      expect(under).toMatchObject({
        type: "Box",
        props: { position: "absolute", top: 0, left: 0 },
      });
      expect(pictures(under)[0]?.props.alt).toBe(LINES);
      expect(Number(pictures(under)[0]?.props.height)).toBeGreaterThan(10 * H);
    }
    // An open node's line runs down from its dot to the foot of the picture, and a passing line from top to foot
    const tall = Number((await lines(ui, "t0/r:0.0"))?.height);
    expect((await lines(ui, "t0/r:0.0"))?.source).toContain(
      `<line x1="31.5" y1="${H / 2 + 6}" x2="31.5" y2="${tall}"/>`
    );
    expect((await lines(ui, "t0/r:0.0.0"))?.source).toContain(
      `<line x1="13.5" y1="0" x2="13.5" y2="${tall}"/>`
    );
    expect((await lines(ui, "t0/note:0.1.0:0"))?.source).not.toContain(
      `y2="${H}"`
    );
    await ui.unmount();
  }
});

test("a parent's line keeps one weight all the way down: a branch draws only its turn and its run to the dot", async ($) => {
  const diff = t(" Root", "+├── added", " ├── kept", "-└── removed");
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(SMALL)), surface });
    // ├: the passing line alone starts at the top; └: the parent's line ends at the turn
    for (const id of ["0.0", "0.1", "0.0.0", "0.0.1"]) {
      const src = (await lines(ui, `t0/r:${id}`))?.source;
      const xp = 13.5 + 18 * (id.split(".").length - 2);
      expect(fromTop(src, xp)).toBe(1);
      expect(src).toContain(`<path d="M${xp} ${H / 2 - 6}A6 6`);
    }
    expect((await lines(ui, "t0/r:0.1"))?.source).toContain(
      `<line x1="13.5" y1="0" x2="13.5" y2="${H / 2 - 6}"/>`
    );
    // One weight: the ink is one group, faded as a whole, so where strokes meet they don't add up
    expect((await lines(ui, "t0/r:0.0"))?.source).toContain('opacity=".32"');
    expect((await lines(ui, "t0/r:0.0"))?.source).not.toContain(
      "stroke-opacity"
    );
    await ui.unmount();
    const changed = await $.ui.mount({
      ...reply(fenced(diff, "diff")),
      surface,
    });
    // A change's colour is its branch's alone: the turn and the run, never the parent's line
    for (const id of ["0.0", "0.2"]) {
      const src = String((await lines(changed, `t0/r:${id}`))?.source);
      const branch = /<path d="([^"]*)" stroke="#/.exec(src)?.[1];
      expect(branch).toMatch(new RegExp(`^M25\\.5 ${H / 2 - 6}A`));
      expect(fromTop(src, 25.5)).toBe(1);
      expect(src).not.toMatch(/<line[^>]*stroke="#/);
    }
    await changed.unmount();
  }
});

test("only a node's number badge folds it, or its dot when it has no number; a leaf has neither", async ($) => {
  const tree = t(
    "Root",
    "├── 1. numbered",
    "│   └── a",
    "├── plain",
    "│   └── b",
    "└── 2. leaf"
  );
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(tree)), surface });
    // The step's badge is its own picture, beside the rails
    expect((await pics(ui, "0.0"))[1]?.alt).toBe("step 1");
    expect(await rows(ui)).toContain("0.0.0");
    await ui.press({ key: "t0/f:0.0" });
    expect(await rows(ui)).not.toContain("0.0.0");
    await ui.press({ key: "t0/f:0.0" });
    expect(await rows(ui)).toContain("0.0.0");
    await ui.press({ key: "t0/f:0.1" });
    expect(await rows(ui)).not.toContain("0.1.0");
    expect((await rails(ui, "0.1"))?.alt).toBe("a node, 1 line folded");
    await ui.press({ key: "t0/f:0" });
    expect(await rows(ui)).toEqual(["0"]);
    await ui.press({ key: "t0/f:0" });
    expect(await ui.find({ key: "t0/f:0.2" })).toBeUndefined();
    expect(await ui.find({ key: "t0/f:0.1.0" })).toBeUndefined();
    await ui.unmount();
  }
});

test("a line reads as the app draws it: its step a badge, its name, what it says quieter after a dot, its code as chips", async ($) => {
  const tree = t(
    "Root",
    "├── 1. step → outcome ← cross-link",
    '├── call `run(x)` "quoted" (an aside) #42 a │ b',
    "├── short ... desc one",
    "├── a_longer_label ... desc two",
    "└── open src/job.ts:120 or `job.ts#retry`",
    "      then lib/a.ts:3"
  );
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(tree)), surface });
    const look = async (text: RegExp) =>
      (await ui.find({ type: "Text", text }))?.props;
    expect(await named(ui, "0.0")).toBe("step");
    expect((await row(ui, "0.0"))?.text).toMatch(/step.*·.*outcome/);
    expect((await row(ui, "0.0"))?.text).toContain("← cross-link");
    expect(await look(/^cross-link$/)).toMatchObject({ italic: true });
    expect(await look(/^run\(x\)$/)).toMatchObject({ mono: true });
    expect(await named(ui, "0.2")).toBe("short");
    expect(await look(/^desc one$/)).toMatchObject({ dimColor: true });
    expect(await named(ui, "0.3")).toBe("a_longer_label");
    expect(await named(ui, "0.4")).toBe("open or job.ts#retry");
    await ui.unmount();
  }
});

test("a code reference is a chip as the others: its file's name and its symbol or line in mono, as nothing here says the rest on hover, a picture of code before it that says its path", async ($) => {
  const tree = t(
    "Root",
    "└── 1. find the trees → mod/register.tsx#parts src/job.ts:120"
  );
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(tree)), surface });
    const first = await ui.find({ key: "t0/c:0.0:0" });
    expect(first?.text).toBe("register.tsx#parts");
    expect(pictures(first)[0]?.props.alt).toBe("mod/register.tsx#parts");
    expect(
      (await ui.find({ type: "Text", text: /^register\.tsx#parts$/ }))?.props
    ).toMatchObject({ mono: true });
    const second = await ui.find({ key: "t0/c:0.0:1" });
    expect(second?.text).toBe("job.ts:120");
    expect(pictures(second)[0]?.props.alt).toBe("src/job.ts:120");
    expect(await ui.findAll({ type: "Link" })).toEqual([]);
    await ui.unmount();
  }
});

test("an HTTP chip is its method in a hue of its own and its path in mono, the parameters told apart; plain words stay words", async ($) => {
  const tree = t(
    "Root",
    '├── http#"PATCH /orders/{id}" → saved',
    "└── DELETE /orders by hand"
  );
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(tree)), surface });
    const look = async (text: RegExp) =>
      (await ui.find({ type: "Text", text }))?.props;
    expect(await look(/^PATCH$/)).toMatchObject({
      color: "#9b6bd6",
      mono: true,
    });
    expect(await look(/^\/orders\/$/)).toMatchObject({ mono: true });
    expect(await look(/^\{id\}$/)).toMatchObject({ italic: true, mono: true });
    expect(await look(/^DELETE$/)).toBeUndefined();
    await ui.unmount();
  }
});

test("a chip is its value in mono, a picture of its kind before it that says what it is; a kind there is none of stays words", async ($) => {
  const tree = t(
    "Root",
    "├── paid → state#ON_DELIVERY, or http#404",
    '└── color#red and tag#"two words"'
  );
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(tree)), surface });
    for (const value of ["ON_DELIVERY", "404", "two words"]) {
      expect(
        (await ui.find({ type: "Text", text: new RegExp(`^${value}$`) }))
          ?.props,
        value
      ).toMatchObject({ mono: true });
    }
    const alts = (await ui.findAll({ type: "Svg" })).map((p) => p.props.alt);
    expect(alts).toEqual(
      expect.arrayContaining(["State", "404 Not Found", "Tag"])
    );
    expect(await ui.find({ type: "Text", text: /^color#red$/ })).toBeDefined();
    await ui.unmount();
  }
});

test("notes draw under their node, quieter, each a row of its own", async ($) => {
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
    ).toMatchObject({ dimColor: true, size: "footnote" });
    await ui.unmount();
  }
});

test("markers draw as small badges, not their circled digits, in the rows and their notes", async ($) => {
  const tree = t(
    "Root",
    "├── ② call it → done ① too",
    "├── plain",
    "│     ① a note with a marker",
    "└── any other error → held back; ② saved as a drop"
  );
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(tree)), surface });
    expect((await row(ui, "0.0"))?.text).not.toMatch(/[①②]/);
    expect((await pics(ui, "0.0")).slice(1).map((p) => p.alt)).toEqual([
      "marker 2",
      "marker 1",
    ]);
    // A marker taken out of a sentence leaves one space, not two
    expect(
      (await ui.find({ key: "t0/r:0.2" }))?.text.replace(/^.*·/, "").trim()
    ).toBe("held back; saved as a drop");
    const note = await ui.find({ key: "t0/note:0.1:0" });
    expect(note?.text).toBe("a note with a marker");
    expect(pictures(note).map((p) => p.props.alt)).toContain("marker 1");
    // No Legend line: no filters
    expect(await ui.find({ key: "t0/m:①" })).toBeUndefined();
    await ui.unmount();
  }
});

test("with a Legend line, its markers are the filters, each named by its legend name: one keeps only its lines", async ($) => {
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(FLOW)), surface });
    expect((await ui.find({ key: "t0/m:①" }))?.text).toBe(
      "Round 1 (fixes #12, #13)"
    );
    expect((await ui.find({ key: "t0/m:②" }))?.text).toBe("Round 2 (fix #15)");
    expect((await pics(ui, "0.2.0.2"))[1]?.alt).toBe(
      "marker 1: round 1 (fixes #12, #13)"
    );
    await ui.press({ key: "t0/f:0.2" });
    await ui.press({ key: "t0/m:②" });
    // A filter opens the lines above its own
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
    expect(await rows(ui)).toHaveLength(40);
    await ui.unmount();
  }
});

test("a click on a row, beside its words, highlights it: one row a tree, in Claude's clay, its badge solid in its hue; a second click clears it", async ($) => {
  const two = t(fenced(SMALL), fenced(SMALL));
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(two), surface });
    expect(await lit(ui)).toEqual([]);
    await ui.press({ key: "t0/n:0.0.1" });
    expect(await lit(ui)).toEqual(["0.0.1"]);
    // A clay bar by the row, laid with its lines
    expect((await lines(ui, "t0/r:0.0.1"))?.source).toContain(ACCENT);
    expect((await lines(ui, "t0/r:0.0"))?.source).not.toContain(ACCENT);
    await ui.press({ key: "t0/n:0.0" });
    expect(await lit(ui)).toEqual(["0.0"]);
    expect((await pics(ui, "0.0"))[1]?.source).toContain('fill-opacity="1"');
    // Its notes go with it
    await ui.press({ key: "t0/n:0.1.0" });
    expect(
      (await ui.find({ key: "t0/note:0.1.0:0" }))?.props.backgroundColor
    ).toBe(SEL);
    expect((await lines(ui, "t0/note:0.1.0:0"))?.source).toContain(ACCENT);
    // Each tree keeps its own
    await ui.press({ key: "t1/n:0" });
    expect(await lit(ui, "t1")).toEqual(["0"]);
    expect(await lit(ui)).toEqual(["0.1.0"]);
    await ui.press({ key: "t0/n:0.1.0" });
    expect(await lit(ui)).toEqual([]);
    await ui.unmount();
  }
});

test("the row is the press: a button over its full width, nothing drawn on it, beneath the fold presses and the words, which can be selected; the row tints under the pointer", async ($) => {
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(SMALL)), surface });
    const r = (await row(ui, "0.0"))!;
    expect(await hover(ui, "t0/r:0.0")).toMatchObject({
      backgroundColor: expect.any(String),
    });
    const cover = (r.children as FoundElement[])[1]!;
    expect(cover).toMatchObject({
      type: "Box",
      props: { position: "absolute", top: 0, left: 0, bottom: 0 },
    });
    const press = cover.children[0] as FoundElement;
    expect(press).toMatchObject({
      type: "Button",
      props: { key: "t0/n:0.0", plain: true },
    });
    // Nothing to read on it: the desktop draws a Button's label across the row's words, so its label is its blank child
    expect(press.props.label).toMatch(/^\u2007{80,}$/);
    // Drawn first, so the fold press drawn after it sits above it
    expect(presses(r)).toEqual(["t0/n:0.0", "t0/f:0.0"]);
    expect(presses(await row(ui, "0.0.0"))).toEqual(["t0/n:0.0.0"]);
    // The words are drawn after it and placed, so they're over it and the pointer can select them; no wider than they are
    const words = (r.children as FoundElement[]).at(-1)!;
    expect(words).toMatchObject({
      type: "Box",
      props: { position: "relative", flexWrap: "wrap" },
    });
    expect(words.props).not.toHaveProperty("flexGrow");
    // The name is words, not a press of its own
    expect(await named(ui, "0.0")).toBe("success");
    await ui.press({ key: "t0/f:0.0" });
    expect(await lit(ui)).toEqual([]);
    // A highlighted row keeps its tint under the pointer
    await ui.press({ key: "t0/n:0.0" });
    expect(await hover(ui, "t0/r:0.0")).toBeUndefined();
    await ui.unmount();
  }
});

test("the filters: All first, picked when no marker is; legend names with a capital first letter, never faded; no chip for a marker no line uses", async ($) => {
  const tree = t(
    "Legend: ① you decided · ② still yours · ③ never used",
    "Root",
    "├── ① a",
    "│   └── c",
    "└── b",
    "    └── ② d"
  );
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(tree)), surface });
    // Each filter a press on its name, and one on its pill
    expect(presses(await ui.find({ key: "t0/legend" }))).toEqual([
      "t0/m:all",
      "t0/mp:①",
      "t0/m:①",
      "t0/mp:②",
      "t0/m:②",
    ]);
    expect((await ui.find({ key: "t0/m:all" }))?.text).toBe("All");
    expect((await ui.find({ key: "t0/m:①" }))?.text).toBe("You decided");
    expect((await ui.find({ key: "t0/m:②" }))?.text).toBe("Still yours");
    /** The filters picked: their chips tinted. */
    const picked = async () => {
      const out = [];
      for (const mk of ["all", "①", "②"]) {
        if ((await ui.find({ key: `t0/chip:${mk}` }))?.props.backgroundColor) {
          out.push(mk);
        }
      }
      return out;
    };
    /** No filter's name is faded, picked or not, and a filter not picked tints under the pointer. */
    const clear = async () => {
      for (const mk of ["all", "①", "②"]) {
        expect(
          (await ui.find({ key: `t0/m:${mk}` }))?.props.dimColor
        ).toBeUndefined();
        expect(Boolean(await hover(ui, `t0/chip:${mk}`))).toBe(
          !(await picked()).includes(mk)
        );
      }
    };
    expect(await picked()).toEqual(["all"]);
    await clear();
    await ui.press({ key: "t0/m:②" });
    expect(await rows(ui)).toEqual(["0", "0.1", "0.1.0"]);
    expect(await picked()).toEqual(["②"]);
    await clear();
    await ui.press({ key: "t0/m:all" });
    expect(await rows(ui)).toEqual(["0", "0.0", "0.0.0", "0.1", "0.1.0"]);
    expect(await picked()).toEqual(["all"]);
    // The picked filter again, by its name or its pill, goes back to All
    await ui.press({ key: "t0/mp:①" });
    expect(await rows(ui)).toEqual(["0", "0.0"]);
    expect(await picked()).toEqual(["①"]);
    await ui.press({ key: "t0/mp:①" });
    expect(await picked()).toEqual(["all"]);
    await ui.press({ key: "t0/m:①" });
    await ui.press({ key: "t0/m:①" });
    expect(await picked()).toEqual(["all"]);
    expect(await rows(ui)).toHaveLength(5);
    await ui.unmount();
  }
  // A legend none of whose markers a line uses: no filters at all
  const unused = t("Legend: ① never used", "Root", "└── a");
  const ui = await $.ui.mount({ ...reply(fenced(unused)), surface: "desktop" });
  expect(await ui.find({ key: "t0/legend" })).toBeUndefined();
  await ui.unmount();
});

test("a marker's pill reads clearly in light and dark: its number in the host's ink on a tint ringed in its hue, solid when picked", async ($) => {
  const tree = t("Legend: ① you decided", "Root", "└── ① a");
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(tree)), surface });
    const pill = async (key: string) =>
      pictures(await ui.find({ key }))[0]?.props.source;
    const [, num] =
      /<text [^>]*fill="([^"]+)"[^>]*>1<\/text>/.exec(
        String(await pill("t0/chip:①"))
      ) ?? [];
    expect(num).toBe("currentColor");
    expect(await pill("t0/chip:①")).toMatch(/<rect [^>]*stroke="#4f86e0"/);
    expect((await pics(ui, "0.0"))[1]?.source).toMatch(
      /<rect [^>]*stroke="#4f86e0"/
    );
    await ui.press({ key: "t0/m:①" });
    expect(await pill("t0/chip:①")).toMatch(/<text [^>]*fill="#fff"[^>]*>1</);
    await ui.unmount();
  }
});

test("a marker's pill in a row shows its legend name as a tooltip on the desktop, above the row's press so the pointer reaches it", async ($) => {
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(FLOW)), surface });
    const [, pill] = await pics(ui, "0.2.0.2");
    expect(pill).toMatchObject({
      alt: "marker 1: round 1 (fixes #12, #13)",
      isInteractive: true,
    });
    expect(pill?.source).toContain("<title>Round 1 (fixes #12, #13)</title>");
    const note = pictures(await ui.find({ key: "t0/note:0.1.2:1" })).find(
      (p) => p.props.alt === "marker 1: round 1 (fixes #12, #13)"
    );
    expect(note?.props.isInteractive).toBe(true);
    // Drawn above the row's press, which is drawn first and laid over the row
    const group = (await row(ui, "0.2.0.2"))!.children.find(
      (c): c is FoundElement =>
        typeof c === "object" &&
        pictures(c).some((p) => p.props.alt === pill?.alt)
    );
    expect(group?.props.position).toBe("relative");
    await ui.unmount();
    // With no legend, nothing to tell: a plain picture
    const bare = await $.ui.mount({
      ...reply(fenced(t("Root", "└── ① a"))),
      surface,
    });
    const [, plain] = await pics(bare, "0.0");
    expect(plain?.isInteractive).toBeUndefined();
    expect(plain?.source).not.toContain("<title>");
    await bare.unmount();
  }
});

test("an option's letter, A. to H. at the start of a node, draws as a chip in its own hue, apart from a step's badge; it folds its node", async ($) => {
  const tree = t(
    "Which retry?",
    "├── A. Keep 3 quick tries → fewer alerts",
    "│   └── the same batch again",
    "│         a note under it",
    "├── B. Back off → slower",
    "└── 1. a step"
  );
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(tree)), surface });
    expect(await named(ui, "0.0")).toBe("Keep 3 quick tries");
    expect((await rails(ui, "0.0"))?.alt).toBe("a node, option A");
    const a = (await pics(ui, "0.0"))[1]!;
    const b = (await pics(ui, "0.1"))[1]!;
    const step = (await pics(ui, "0.2"))[1]!;
    expect(a.alt).toBe("option A");
    expect(b.alt).toBe("option B");
    expect(a.source).toContain(OPTION_HUES[0]);
    expect(b.source).toContain(OPTION_HUES[1]);
    expect(a.source).toContain(">A</text>");
    // A square, in the middle of a picture as tall as the row's first line
    expect(a.source).toMatch(/<rect [^>]*width="17" height="17"/);
    expect(a.height).toBe(H);
    expect(step.source).not.toContain(OPTION_HUES[0]);
    await ui.press({ key: "t0/f:0.0" });
    expect(await rows(ui)).not.toContain("0.0.0");
    await ui.press({ key: "t0/n:0.0" });
    expect((await pics(ui, "0.0"))[1]?.source).toContain('fill-opacity="1"');
    await ui.unmount();
  }
  // Every letter its own hue, none of them the diff's green, red or amber, nor Claude's clay
  expect(new Set(OPTION_HUES).size).toBe(8);
  for (const hue of ["#3fa55b", "#e5484d", "#d99a1e", ACCENT]) {
    expect(OPTION_HUES).not.toContain(hue);
  }
});

test("a step's badge and the dots of the lines under it take the step's hue, the nearest step's; the lines stay in the host's ink", async ($) => {
  const tree = t(
    "Root",
    "├── 1. first",
    "│   ├── child",
    "│   │   └── grandchild",
    "│   └── 3. a step inside it",
    "│       └── under it",
    "├── 2. second",
    "│   └── kid",
    "└── plain",
    "    └── kid two"
  );
  const [one, two, three] = STEP_HUES as [string, string, string];
  const any = new RegExp(STEP_HUES.join("|"));
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(tree)), surface });
    expect((await pics(ui, "0.0"))[1]?.source).toContain(one);
    expect((await pics(ui, "0.1"))[1]?.source).toContain(two);
    for (const [id, hue] of [
      ["0.0", one],
      ["0.0.0", one],
      ["0.0.0.0", one],
      ["0.0.1", three],
      ["0.0.1.0", three],
      ["0.1.0", two],
    ] as const) {
      expect((await rails(ui, id))?.source).toContain(`stroke="${hue}"`);
    }
    for (const id of ["0", "0.2", "0.2.0"]) {
      expect(String((await rails(ui, id))?.source)).not.toMatch(any);
    }
    // Only the dots: the branches and the lines past them stay in the host's ink
    for (const id of ["0.0", "0.0.0", "0.0.0.0", "0.1.0"]) {
      expect(String((await lines(ui, `t0/r:${id}`))?.source)).not.toMatch(any);
    }
    // Highlighted, its badge is solid in its hue; folded, its dot's second ring is in its hue too
    await ui.press({ key: "t0/n:0.1" });
    expect((await pics(ui, "0.1"))[1]?.source).toContain('fill-opacity="1"');
    await ui.press({ key: "t0/f:0.1" });
    expect(
      String((await rails(ui, "0.1"))?.source).split(`stroke="${two}"`)
    ).toHaveLength(3);
    await ui.unmount();
  }
  // Every step its own hue, never the hue of the marker of its number, nor the diff's green, red or amber, nor Claude's clay
  expect(new Set(STEP_HUES).size).toBe(8);
  STEP_HUES.forEach((hue, i) => expect(hue).not.toBe(HUES[i % HUES.length]));
  for (const hue of ["#3fa55b", "#e5484d", "#d99a1e", ACCENT]) {
    expect(STEP_HUES).not.toContain(hue);
  }
});

test("a pull request written with its source branch, pr#42@wt/upload, draws its icon and number, then the branch's icon and name, in one hue (round 17)", async ($) => {
  const tree = t(
    "Stack",
    "├── pr#42@wt/upload on top of pr#41",
    "│     its base branch#main"
  );
  const KINDS = ["pull request", "branch", "repo"];
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(tree)), surface });
    const icons = pictures(await ui.drawn())
      .map((p) => p.props)
      .filter((p) => KINDS.includes(String(p.alt)));
    expect(icons.map((p) => p.alt)).toEqual([
      "pull request",
      "branch",
      "pull request",
      "branch",
    ]);
    for (const icon of icons) {
      expect(icon.source).toContain(REF_HUE);
    }
    for (const name of ["#42", "wt/upload", "#41", "main"]) {
      expect(
        (await ui.find({ type: "Text", text: new RegExp(`^${name}$`) }))?.props
      ).toMatchObject({ color: REF_HUE, dimColor: false });
    }
    // The notation never shows as written
    expect(await ui.find({ type: "Text", text: /@/ })).toBeFalsy();
    await ui.unmount();
  }
});

test("a pull request, branch or repo written pr#, branch# or repo# draws as its icon and its name in one hue, no chip under it, a word among the row's words", async ($) => {
  const tree = t(
    "Session story",
    "├── update-module · back pr#541 (rotation), front pr#695",
    "│     merged into branch#wt/sync-upstream on repo#Ouzx/treefy",
    "└── `pr#12` stays code; #42 and pr#x stay text"
  );
  const KINDS = ["pull request", "branch", "repo"];
  type El = {
    type?: string;
    props?: Record<string, unknown>;
    children?: unknown[];
  };
  /** The Boxes that hold a reference's icon. */
  const holders = (el: El): El[] => [
    ...(el.type === "Box" &&
    (el.children ?? []).some(
      (c) =>
        (c as El)?.type === "Svg" &&
        KINDS.includes(String((c as El).props?.alt))
    )
      ? [el]
      : []),
    ...(el.children ?? []).flatMap((c) =>
      c && typeof c === "object" ? holders(c as El) : []
    ),
  ];
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(tree)), surface });
    const icons = pictures(await ui.drawn())
      .map((p) => p.props)
      .filter((p) => KINDS.includes(String(p.alt)));
    expect(icons.map((p) => p.alt)).toEqual([
      "pull request",
      "pull request",
      "branch",
      "repo",
    ]);
    for (const icon of icons) {
      expect(icon.source).toContain(REF_HUE);
    }
    // A note's are a note's size
    expect(icons.map((p) => p.width)).toEqual([14, 14, 12, 12]);
    for (const name of ["#541", "#695", "wt/sync-upstream", "Ouzx/treefy"]) {
      expect(
        (await ui.find({ type: "Text", text: new RegExp(`^${name}$`) }))?.props
      ).toMatchObject({ color: REF_HUE, dimColor: false, weight: "medium" });
    }
    const boxes = holders((await ui.drawn()) as El);
    expect(boxes).toHaveLength(4);
    for (const box of boxes) {
      expect(box.props?.backgroundColor).toBeUndefined();
    }
    // Each word an item, a mark that follows a word without a space kept with it
    for (const word of [/^back$/, /^\(rotation\),$/, /^front$/, /^into$/]) {
      expect(await ui.find({ type: "Text", text: word })).toBeTruthy();
    }
    expect(
      (await ui.find({ type: "Text", text: /^into$/ }))?.props
    ).toMatchObject({ dimColor: true, size: "footnote" });
    // Code stays code, and a bare number or an unknown notation stays text
    expect(
      (await ui.find({ type: "Text", text: /^pr#12$/ }))?.props
    ).toMatchObject({ mono: true });
    expect((await row(ui, "0.1"))?.text).toContain("#42 and pr#x stay text");
    await ui.unmount();
  }
});

test("a commit written commit# draws as its icon and the seven digits it's known by", async ($) => {
  const ui = await $.ui.mount({
    ...reply(fenced(t("Story", "└── since commit#1a2b3c4d5e"))),
    surface: SURFACES[0]!,
  });
  expect(pictures(await ui.drawn()).map((p) => p.props?.alt)).toContain(
    "commit"
  );
  expect(
    (await ui.find({ type: "Text", text: /^1a2b3c4$/ }))?.props
  ).toMatchObject({ color: REF_HUE });
  await ui.unmount();
});

test("a tree's name is the words after tree on its fence, a diff tree's after diff, its title; with none, no title", async ($) => {
  const named = t("```tree Why uploads retry", SMALL, "```");
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({
      ...reply(t(named, "", fenced(SMALL), "", fenced(SMALL, "text yes"))),
      surface,
    });
    expect((await ui.find({ key: "t0/title" }))?.text).toBe(
      "Why uploads retry"
    );
    expect(
      (await ui.find({ type: "Text", text: /^Why uploads retry$/ }))?.props
    ).toMatchObject({ weight: "semibold", underline: true });
    expect(await ui.find({ key: "t1/title" })).toBeUndefined();
    expect(await ui.find({ key: "t2/title" })).toBeUndefined();
    await ui.unmount();
  }
  // A diff tree is named after diff, and still draws as a diff
  const diff = t("```diff review wt/upload", " Root", "+└── a", "```");
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(diff), surface });
    expect((await ui.find({ key: "t0/title" }))?.text).toBe("review wt/upload");
    expect((await ui.find({ key: "t0/r:0.0" }))?.props.backgroundColor).toBe(
      CHANGE["+"]
    );
    await ui.unmount();
  }
});

test("trees one after another in a reply stand apart, with space between them", async ($) => {
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({
      ...reply(t(fenced(SMALL), fenced(SMALL))),
      surface,
    });
    expect(await ui.drawn()).toMatchObject({
      type: "Box",
      props: { rowGap: "md" },
    });
    await ui.unmount();
  }
});

test("the view has no search, depth, path, text, tidy or copy controls", async ($) => {
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(FLOW)), surface });
    expect(await ui.findAll({ type: "Input" })).toEqual([]);
    for (const key of ["t0/q", "t0/open:1", "t0/text", "t0/tidy", "t0/copy"]) {
      expect(await ui.find({ key })).toBeUndefined();
    }
    expect(await ui.find({ key: "t0/card" })).toBeUndefined();
    expect(
      (await ui.findAll({ type: "Button" })).filter((b) =>
        b.key?.startsWith("t0/p:")
      )
    ).toEqual([]);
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
    await ui.press({ key: "t0/f:0.0" });
    expect((await row(ui, "0.0"))?.text).toMatch(/\+3.*±/);
    expect((await rails(ui, "0.0"))?.alt).toBe(
      "a node, step 1, 3 lines folded, changes inside"
    );
    expect(await ui.find({ key: "t0/title" })).toBeUndefined();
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

test("Open in treefy, on the desktop, sits in the header and hands the tree, its fence and name with it, to the installed treefy, which draws it on a page of its own; or says how to install or update it", async ($, on) => {
  const ran: { argv: readonly string[]; stdin?: string }[] = [];
  const toasts: string[] = [];
  let code = 0;
  on("process.run", (_, e) => {
    ran.push({ argv: e.argv, stdin: e.init?.stdin });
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
  expect(await phone.find({ key: "t0/open" })).toBeUndefined();
  await phone.unmount();
  const block = t("```tree Upload job", SMALL, "```");
  const ui = await $.ui.mount({
    ...reply(t("Words first.", "", block)),
    surface: "desktop",
  });
  const head = await ui.find({ key: "t0/head" });
  expect(head?.text).toBe("Upload jobOpen in treefy");
  expect((await ui.find({ key: "t0/open" }))?.text).toBe("Open in treefy");
  await ui.press({ key: "t0/open" });
  expect(ran).toEqual([{ argv: ["sh", "-c", DRAW], stdin: block }]);
  expect(toasts).toEqual(["Opening the tree in treefy…"]);
  code = 126;
  await ui.press({ key: "t0/open" });
  expect(toasts.at(-1)).toBe(
    "This treefy can't draw a tree yet: update it with curl -fsSL https://treefy.ouzx.me/install.sh | sh"
  );
  code = 127;
  await ui.press({ key: "t0/open" });
  expect(toasts.at(-1)).toBe(
    "treefy isn't installed: install it with curl -fsSL https://treefy.ouzx.me/install.sh | sh"
  );
  await ui.unmount();
});

test("Open in treefy on Windows needs no sh: the treefy its installer put there draws the tree from a file, started apart by PowerShell; its words name that installer", async ($, on) => {
  const own = "C:\\Users\\me\\AppData\\Local\\Programs\\treefy\\treefy.exe";
  const ran: { argv: readonly string[]; stdin?: string }[] = [];
  const toasts: string[] = [];
  let usage = "treefy draw  a tree";
  on("env.get", (_, e) => ({
    value:
      e.name === "LOCALAPPDATA" ? "C:\\Users\\me\\AppData\\Local" : undefined,
  }));
  // Its path as this system reads it, from the folder here
  on("fs.exists", (_, e) => ({ value: e.path.endsWith(own) }));
  on("process.run", (_, e) => {
    ran.push({ argv: e.argv, stdin: e.init?.stdin });
    return {
      value: {
        exitCode: 0,
        stdout: usage,
        stderr: "",
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    };
  });
  on("ui.toast", (_, e) => (toasts.push(e.text), { value: undefined }));
  const tree = t("```tree", SMALL, "```");
  const ui = await $.ui.mount({
    ...reply(tree),
    surface: "desktop",
  });
  await ui.press({ key: "t0/open" });
  expect(toasts).toEqual(["Opening the tree in treefy…"]);
  expect(ran.map((r) => [r.argv[0], r.stdin])).toEqual([
    [own, undefined],
    ["powershell", tree],
  ]);
  usage = "an older one";
  await ui.press({ key: "t0/open" });
  expect(toasts.at(-1)).toBe(
    "This treefy can't draw a tree yet: update it with irm https://treefy.ouzx.me/install.ps1 | iex"
  );
  await ui.unmount();
});

test("a tree too long for one drawing draws as many rows as Claude's apps take, and the rest is a press away as text", async ($) => {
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
    const drawn = (await rows(ui)).length;
    // Seven times the 64 rows it drew before: the room is the apps' own, 20,000 elements and 100,000 characters
    expect(drawn).toBeGreaterThan(64 * 7);
    expect(size(await ui.drawn())).toBeLessThan(20_000);
    expect(chars(await ui.drawn())).toBeLessThan(100_000);
    // Nothing cut by the engine: the last words, the count, read whole
    expect((await ui.find({ type: "Text", text: /more lines/ }))?.text).toBe(
      `${1503 - drawn} more lines`
    );
    await ui.press({ key: "t0/more" });
    expect((await ui.find({ type: "Code" }))?.props.source).toBe(long);
    expect(await rows(ui)).toEqual([]);
    await ui.press({ key: "t0/tree" });
    expect(await rows(ui)).toHaveLength(drawn);
    await ui.unmount();
  }
  // Lines rich in marks draw fewer rows: the room counts elements and characters, not lines. Still ten times the 29 they drew before
  const rich = t(
    "Legend: ② two",
    "Root",
    "└── a",
    "    └── b",
    ...Array.from(
      { length: 640 },
      (_, i) =>
        `        ├── ② line \`a\` \`b\` ${i} → \`c\` "d" (e) src/a${i}.ts:3 lib/b.ts:4 ← see \`f\``
    )
  );
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(rich)), surface });
    const drawn = (await rows(ui)).length;
    expect(drawn).toBeGreaterThan(29 * 7);
    expect(drawn).toBeLessThan(643);
    expect(size(await ui.drawn())).toBeLessThan(20_000);
    expect(chars(await ui.drawn())).toBeLessThan(100_000);
    expect((await ui.find({ type: "Text", text: /more lines/ }))?.text).toBe(
      `${643 - drawn} more lines`
    );
    await ui.unmount();
  }
});

test("a reply's trees share its room, in order: a tree after a long one draws what is left, and the reply still draws", async ($) => {
  const long = t(
    "Root",
    ...Array.from({ length: 1500 }, (_, i) => `├── line ${i} → outcome ${i}`),
    "└── last"
  );
  const text = t(
    "Two trees:",
    "",
    "```tree",
    long,
    "```",
    "",
    "```tree",
    SMALL,
    "```"
  );
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(text), surface });
    expect((await rows(ui, "t0")).length).toBeGreaterThan(64 * 7);
    expect(size(await ui.drawn())).toBeLessThan(20_000);
    expect(chars(await ui.drawn())).toBeLessThan(100_000);
    const left = (await rows(ui, "t1")).length;
    expect(
      (await ui.findAll({ type: "Text", text: /more lines/ })).map(
        (x) => x.text
      )
    ).toEqual([
      `${1502 - (await rows(ui, "t0")).length} more lines`,
      `${7 - left} more lines`,
    ]);
    await ui.unmount();
  }
});

test("a long diff tree reads as a diff in its text", async ($) => {
  const diff = t(
    " Root",
    ...Array.from({ length: 1500 }, (_, i) => `+├── line ${i} → outcome`),
    " └── kept"
  );
  for (const surface of SURFACES) {
    const ui = await $.ui.mount({ ...reply(fenced(diff, "diff")), surface });
    await ui.press({ key: "t0/more" });
    expect((await ui.find({ type: "Code" }))?.props).toMatchObject({
      format: "diff",
      source: t("@@ -1,2 +1,1502 @@", diff),
    });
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
    expect(await named(ui, "0.0")).toBe("added");
    expect(await named(ui, "0.0", "t1")).toBe("only child");
    expect((await ui.find({ type: "Text", text: /^engine: and/ }))?.text).toBe(
      "engine: and"
    );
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
