import type { On } from "claude-code";
import { expect, test } from "claude-code/testing";
import type { Engine, Mounted } from "claude-code/testing";

const SURFACES = ["terminal", "desktop", "vscode", "mobile"] as const;
type Surface = (typeof SURFACES)[number];

const t = (...lines: string[]) => lines.join("\n");

/** A tiny shop's repo at its first commit, c0: a root tree, three flows under it or beside it, and the code they name. */
const C0: Record<string, string> = {
  "docs/index.md": t(
    "# Shop",
    "",
    "```text",
    "Shop: what the app does for a store",
    "├── uploads → [[docs/upload]]",
    "└── billing ... not written yet",
    "```",
    ""
  ),
  "docs/billing.md": t(
    "# Billing",
    "",
    "```text",
    "Billing: charge a store each month",
    "└── 1. send the invoice",
    "```",
    ""
  ),
  "docs/upload.md": t(
    "# Uploads",
    "",
    "```text",
    "Upload job: send each batch before its window closes",
    "├── 1. pick the batch → src/upload.ts#nextBatch",
    "├── 2. send it → src/upload.ts#send",
    "│   ├── success → mark the files copied",
    "│   └── failed → [[docs/retry]]",
    "└── 3. log the outcome → src/log.ts",
    "```",
    "",
    "## send it",
    "",
    "Up to 5 uploads at once, each a file of the batch, and the batch waits for every one of them.",
    ""
  ),
  "docs/retry.md": t(
    "# Retries",
    "",
    "```text",
    "Retry: a failed batch goes again → src/retry.ts#retry",
    "├── 1. wait → src/retry.ts#backoff",
    "└── 2. send the batch again → [[docs/upload#send it]]",
    "```",
    ""
  ),
  "src/upload.ts": t(
    "import { log } from './log'",
    "",
    "/** The next batch to send. */",
    "export function nextBatch(queue: string[][]) {",
    "  const batch = queue[0]",
    "  return batch",
    "}",
    "",
    "// Spacing, so each function's change is its own hunk.",
    "const TIMEOUT = 30",
    "const RETRIES = 3",
    "const NAME = 'upload'",
    "",
    "/** Sends a batch, a few files at a time. */",
    "export async function send(batch: string[]) {",
    "  const max = 5",
    "  for (let i = 0; i < batch.length; i += max) {",
    "    await Promise.all(batch.slice(i, i + max).map(put))",
    "  }",
    "  log(NAME, batch.length)",
    "}",
    "",
    "async function put(file: string) {",
    "  return file",
    "}",
    ""
  ),
  "src/retry.ts": t(
    "/** Sends a failed batch again. */",
    "export async function retry(batch: string[], send: (b: string[]) => Promise<void>) {",
    "  await backoff(1)",
    "  await send(batch)",
    "}",
    "",
    "/** Waits before a retry. */",
    "export function backoff(attempt: number) {",
    "  return new Promise((done) => setTimeout(done, 1000 * attempt))",
    "}",
    ""
  ),
  "src/log.ts": t(
    "export function log(name: string, count: number) {",
    "  console.log(name, count)",
    "}",
    ""
  ),
};

/** The branch fix, c1: the oldest batch first, 8 uploads at once, a clearer log line, a longer backoff. */
const C1: Record<string, string> = {
  ...C0,
  "docs/upload.md": C0["docs/upload.md"]!.replace(
    "1. pick the batch",
    "1. pick the oldest batch"
  ).replace("Up to 5", "Up to 8"),
  "src/upload.ts": C0["src/upload.ts"]!.replace(
    "queue[0]",
    "queue.sort((a, b) => a.length - b.length)[0]"
  ).replace("max = 5", "max = 8"),
  "src/log.ts": C0["src/log.ts"]!.replace(
    "console.log(name, count)",
    "console.log(`${name}: ${count} files`)"
  ),
  "src/retry.ts": C0["src/retry.ts"]!.replace(
    "1000 * attempt",
    "1000 * 2 ** attempt"
  ),
};

/** The branch topic, c2: a retry gives up after 5 tries. */
const C2: Record<string, string> = {
  ...C0,
  "docs/retry.md": C0["docs/retry.md"]!.replace(
    "└── 2. send the batch again → [[docs/upload#send it]]",
    "├── 2. send the batch again → [[docs/upload#send it]]\n└── 3. give up after 5 tries → src/retry.ts#retry"
  ),
  "src/retry.ts": C0["src/retry.ts"]!.replace(
    "  await backoff(1)\n  await send(batch)\n",
    "  for (let attempt = 1; attempt <= 5; attempt++) {\n    await backoff(attempt)\n    if (await send(batch).then(() => true, () => false)) return\n  }\n"
  ),
};

/** The commit c3, on c0: a queue the batches wait in, a new file, which new nodes of the upload flow name by symbol. */
const C3: Record<string, string> = {
  ...C0,
  "docs/upload.md": C0["docs/upload.md"]!.replace(
    "└── 3. log the outcome → src/log.ts",
    t(
      "├── 3. log the outcome → src/log.ts",
      "└── 4. queue the next batch → src/queue.ts#push",
      "    ├── taken oldest first → src/queue.ts#take",
      "    └── counted → src/queue.ts#size"
    )
  ),
  "src/queue.ts": t(
    "/** The batches waiting to be sent. */",
    "const queue: string[][] = []",
    "",
    "/** Puts a batch at the end of the queue. */",
    "export function push(batch: string[]) {",
    "  queue.push(batch)",
    "}",
    "",
    "/** Takes the oldest batch. */",
    "export function take() {",
    "  return queue.splice(oldest(), 1)[0]",
    "}",
    "",
    "function oldest() {",
    "  return 0",
    "}",
    "",
    "/** How many batches wait. */",
    "export function size() {",
    "  return queue.length",
    "}",
    ""
  ),
};

/** c4, on c0: ten constants on top of the upload code, and send logs no more (its hunk only removes a line). */
const C4: Record<string, string> = {
  ...C0,
  "src/upload.ts": C0["src/upload.ts"]!.replace(
    "import { log } from './log'\n",
    `import { log } from './log'\n${Array.from({ length: 10 }, (_, i) => `const LIMIT_${i} = ${i}`).join("\n")}\n`
  ).replace("  log(NAME, batch.length)\n", ""),
};

/** What `git diff` prints between the commits. */
const PATCH: Record<string, string> = {
  "c0 c1": t(
    "diff --git a/docs/upload.md b/docs/upload.md",
    "--- a/docs/upload.md",
    "+++ b/docs/upload.md",
    "@@ -2,7 +2,7 @@",
    " ",
    " ```text",
    " Upload job: send each batch before its window closes",
    "-├── 1. pick the batch → src/upload.ts#nextBatch",
    "+├── 1. pick the oldest batch → src/upload.ts#nextBatch",
    " ├── 2. send it → src/upload.ts#send",
    " │   ├── success → mark the files copied",
    " │   └── failed → [[docs/retry]]",
    "@@ -11,4 +11,4 @@",
    " ",
    " ## send it",
    " ",
    "-Up to 5 uploads at once, each a file of the batch, and the batch waits for every one of them.",
    "+Up to 8 uploads at once, each a file of the batch, and the batch waits for every one of them.",
    "diff --git a/src/log.ts b/src/log.ts",
    "--- a/src/log.ts",
    "+++ b/src/log.ts",
    "@@ -1,3 +1,3 @@",
    " export function log(name: string, count: number) {",
    "-  console.log(name, count)",
    "+  console.log(`${name}: ${count} files`)",
    " }",
    "diff --git a/src/retry.ts b/src/retry.ts",
    "--- a/src/retry.ts",
    "+++ b/src/retry.ts",
    "@@ -6,5 +6,5 @@",
    " ",
    " /** Waits before a retry. */",
    " export function backoff(attempt: number) {",
    "-  return new Promise((done) => setTimeout(done, 1000 * attempt))",
    "+  return new Promise((done) => setTimeout(done, 1000 * 2 ** attempt))",
    " }",
    "diff --git a/src/upload.ts b/src/upload.ts",
    "--- a/src/upload.ts",
    "+++ b/src/upload.ts",
    "@@ -2,7 +2,7 @@",
    " ",
    " /** The next batch to send. */",
    " export function nextBatch(queue: string[][]) {",
    "-  const batch = queue[0]",
    "+  const batch = queue.sort((a, b) => a.length - b.length)[0]",
    "   return batch",
    " }",
    " ",
    "@@ -13,7 +13,7 @@",
    " ",
    " /** Sends a batch, a few files at a time. */",
    " export async function send(batch: string[]) {",
    "-  const max = 5",
    "+  const max = 8",
    "   for (let i = 0; i < batch.length; i += max) {",
    "     await Promise.all(batch.slice(i, i + max).map(put))",
    "   }",
    ""
  ),
  "c0 c2": t(
    "diff --git a/docs/retry.md b/docs/retry.md",
    "--- a/docs/retry.md",
    "+++ b/docs/retry.md",
    "@@ -3,5 +3,6 @@",
    " ```text",
    " Retry: a failed batch goes again → src/retry.ts#retry",
    " ├── 1. wait → src/retry.ts#backoff",
    "-└── 2. send the batch again → [[docs/upload#send it]]",
    "+├── 2. send the batch again → [[docs/upload#send it]]",
    "+└── 3. give up after 5 tries → src/retry.ts#retry",
    " ```",
    "diff --git a/src/retry.ts b/src/retry.ts",
    "--- a/src/retry.ts",
    "+++ b/src/retry.ts",
    "@@ -1,7 +1,9 @@",
    " /** Sends a failed batch again. */",
    " export async function retry(batch: string[], send: (b: string[]) => Promise<void>) {",
    "-  await backoff(1)",
    "-  await send(batch)",
    "+  for (let attempt = 1; attempt <= 5; attempt++) {",
    "+    await backoff(attempt)",
    "+    if (await send(batch).then(() => true, () => false)) return",
    "+  }",
    " }",
    " ",
    " /** Waits before a retry. */",
    ""
  ),
  "c0 c3": t(
    "diff --git a/docs/upload.md b/docs/upload.md",
    "--- a/docs/upload.md",
    "+++ b/docs/upload.md",
    "@@ -6,7 +6,10 @@",
    " ├── 2. send it → src/upload.ts#send",
    " │   ├── success → mark the files copied",
    " │   └── failed → [[docs/retry]]",
    "-└── 3. log the outcome → src/log.ts",
    "+├── 3. log the outcome → src/log.ts",
    "+└── 4. queue the next batch → src/queue.ts#push",
    "+    ├── taken oldest first → src/queue.ts#take",
    "+    └── counted → src/queue.ts#size",
    " ```",
    " ",
    " ## send it",
    "diff --git a/src/queue.ts b/src/queue.ts",
    "new file mode 100644",
    "--- /dev/null",
    "+++ b/src/queue.ts",
    "@@ -0,0 +1,21 @@",
    ...C3["src/queue.ts"]!.split("\n")
      .slice(0, -1)
      .map((l) => `+${l}`),
    ""
  ),
  "c0 c4": t(
    "diff --git a/src/upload.ts b/src/upload.ts",
    "--- a/src/upload.ts",
    "+++ b/src/upload.ts",
    "@@ -1,4 +1,14 @@",
    " import { log } from './log'",
    ...Array.from({ length: 10 }, (_, i) => `+const LIMIT_${i} = ${i}`),
    " ",
    " /** The next batch to send. */",
    " export function nextBatch(queue: string[][]) {",
    "@@ -17,7 +27,6 @@ export async function send(batch: string[]) {",
    "   for (let i = 0; i < batch.length; i += max) {",
    "     await Promise.all(batch.slice(i, i + max).map(put))",
    "   }",
    "-  log(NAME, batch.length)",
    " }",
    " ",
    " async function put(file: string) {",
    ""
  ),
};

const FILES: Record<string, Record<string, string>> = {
  c0: C0,
  c1: C1,
  c2: C2,
  c3: C3,
  c4: C4,
};
const BRANCHES: Record<string, string> = { fix: "c1", main: "c0", topic: "c2" };
const ROOT = "/shop";

/** The shop repo's git, as a review asks it (main checked out at c0): the exit code and what it prints. */
function git(argv: readonly string[]): [number, string] {
  let a = argv;
  while (a[0] === "-C" || a[0] === "-c") {
    a = a.slice(2);
  }
  const [cmd, ...rest] = a;
  const last = rest.at(-1) ?? "";
  // Every commit but c0 is a child of c0
  const rev = (r: string) =>
    BRANCHES[r.replace(/^refs\/heads\//, "")] ??
    (r in FILES ? r : /^c[1-9]\^$/.test(r) ? "c0" : undefined);
  const z = (list: string[]) => list.map((x) => `${x}\0`).join("");
  switch (cmd) {
    case "rev-parse": {
      if (rest.includes("--show-toplevel")) {
        return [0, `${ROOT}\n`];
      }
      if (
        rest.includes("--git-common-dir") ||
        rest.includes("--absolute-git-dir")
      ) {
        return [0, `${ROOT}/.git\n`];
      }
      const r = last === "HEAD" ? "c0" : rev(last.replace(/\^\{commit\}$/, ""));
      return r ? [0, `${r}\n`] : [1, ""];
    }
    case "symbolic-ref": {
      return last === "HEAD" ? [0, "main\n"] : [1, ""];
    }
    case "merge-base": {
      return [0, "c0\n"];
    }
    case "for-each-ref": {
      return [
        0,
        Object.keys(BRANCHES)
          .map(
            (b) =>
              `${rest[0]!.includes("%(objectname)") ? `${BRANCHES[b]} ` : ""}refs/heads/${b}\n`
          )
          .join(""),
      ];
    }
    case "worktree": {
      return [0, `worktree ${ROOT}\nHEAD c0\nbranch refs/heads/main\n\n`];
    }
    case "ls-tree": {
      return [0, z(Object.keys(FILES[last]!))];
    }
    case "show": {
      const at = last.indexOf(":");
      const text = FILES[rev(last.slice(0, at)) ?? ""]?.[last.slice(at + 1)];
      return text === undefined ? [128, ""] : [0, text];
    }
    case "grep": {
      const r = rest.includes("--untracked")
        ? undefined
        : rest[rest.indexOf("--") - 1]!;
      const files = FILES[r ?? "c0"]!;
      return [
        0,
        z(
          Object.keys(files)
            .filter((f) => f.endsWith(".md") && /[├└]──/.test(files[f]!))
            .map((f) => (r ? `${r}:${f}` : f))
        ),
      ];
    }
    case "diff": {
      const revs = rest.filter((x) => rev(x));
      const text = revs.length === 2 ? (PATCH[revs.join(" ")] ?? "") : "";
      return [
        0,
        rest.includes("--name-only")
          ? z([...text.matchAll(/^diff --git a\/(.+) b\//gm)].map((m) => m[1]!))
          : text,
      ];
    }
  }
  return [0, ""];
}

/**
 * Hooks beneath the mod that stand for the engine: the shop's git and files, the pane's seat, the prompt box. Drafts put in
 * the prompt and panes opened are kept; git commands holding the word `cut` print more than the session hands back, and
 * those holding `kill` end by a signal halfway through, which the session reads as exit 1; `swap` puts other words in
 * place of some, in every path and text the repo holds.
 */
function shop(
  on: On,
  {
    drafts = [],
    opened = [],
    cut,
    kill,
    swap = {},
  }: {
    drafts?: string[];
    opened?: unknown[];
    cut?: string;
    kill?: string;
    swap?: Record<string, string>;
  } = {}
) {
  const pairs = Object.entries(swap);
  const to = (s: string) => pairs.reduce((x, [a, b]) => x.replaceAll(a, b), s);
  const back = (s: string) =>
    pairs.reduce((x, [a, b]) => x.replaceAll(b, a), s);
  on("process.run", (_, e) => {
    const [code, out] = git(e.argv.slice(1).map(back));
    const cutShort = cut !== undefined && e.argv.includes(cut);
    const killed = kill !== undefined && e.argv.includes(kill);
    const [exitCode, stdout] = killed
      ? [1, to(out).slice(0, out.length / 2)]
      : [code, to(out)];
    return {
      value: {
        exitCode,
        stdout: cutShort ? stdout.slice(0, 40) : stdout,
        stderr: exitCode > 1 ? "fatal: no such thing" : "",
        isStdoutTruncated: cutShort,
        isStderrTruncated: false,
      },
    };
  });
  on("fs.read", (_, e) => {
    const text = C0[back(e.path).slice(ROOT.length + 1)];
    return text === undefined
      ? { deny: `no such file ${e.path}` }
      : { value: to(text) };
  });
  on("ui.open", (_, e) => (opened.push(e), { value: { isPlaced: true } }));
  on("prompt.fill", (_, e) => {
    drafts.push(e.text);
    return { isFilled: true };
  });
}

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
