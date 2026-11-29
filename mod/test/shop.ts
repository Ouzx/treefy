import type { On } from "claude-code";
import type { Engine } from "claude-code/testing";

// The shop: a tiny repo's git and files, as the mod's tests stand for the engine beneath it

export const t = (...lines: string[]) => lines.join("\n");

/** A tiny shop's repo at its first commit, c0: a root tree, three flows under it or beside it, and the code they name. */
export const C0: Record<string, string> = {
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
export const C1: Record<string, string> = {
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
export const C2: Record<string, string> = {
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
export const C3: Record<string, string> = {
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
export const C4: Record<string, string> = {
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

export const FILES: Record<string, Record<string, string>> = {
  c0: C0,
  c1: C1,
  c2: C2,
  c3: C3,
  c4: C4,
};
export const BRANCHES: Record<string, string> = {
  fix: "c1",
  main: "c0",
  topic: "c2",
};
export const ROOT = "/shop";

/** The shop repo's git, as a review asks it (main checked out at c0): the exit code and what it prints. */
function git(argv: readonly string[]): [number, string] {
  let a = argv;
  let dir = ROOT;
  while (a[0] === "-C" || a[0] === "-c") {
    dir = a[0] === "-C" ? a[1]! : dir;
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
        const prefix = dir.startsWith(`${ROOT}/`)
          ? `${dir.slice(ROOT.length + 1)}/`
          : "";
        return [
          0,
          `${ROOT}\n${rest.includes("--show-prefix") ? `${prefix}\n` : ""}`,
        ];
      }
      if (
        rest.includes("--git-common-dir") ||
        rest.includes("--absolute-git-dir")
      ) {
        return [0, `${ROOT}/.git\n`];
      }
      if (rest.includes("--show-superproject-working-tree")) {
        return [0, ""];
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
    case "ls-files": {
      // The working tree's files, tracked or not; none untracked
      return [0, rest.includes("-co") ? z(Object.keys(FILES.c0!)) : ""];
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

/** The shop's store, `.git/treefy`, as the server keeps it: files by their whole path. */
export const STORE = `${ROOT}/.git/treefy`;

/**
 * Hooks beneath the mod that stand for the engine: the shop's git and files, its store, the pane's seat, the prompt box. Drafts
 * put in the prompt, panes opened and other commands run are kept; git commands holding the word `cut` print more than the
 * session hands back, and those holding `kill` end by a signal halfway through, which the session reads as exit 1; `swap` puts
 * other words in place of some, in every path and text the repo holds.
 */
export function shop(
  on: On,
  {
    drafts = [],
    opened = [],
    ran = [],
    store = new Map(),
    cut,
    kill,
    swap = {},
  }: {
    drafts?: string[];
    opened?: unknown[];
    ran?: (readonly string[])[];
    store?: Map<string, string>;
    cut?: string;
    kill?: string;
    swap?: Record<string, string>;
  } = {}
) {
  const done = (stdout = "") => ({
    value: {
      exitCode: 0,
      stdout,
      stderr: "",
      isStdoutTruncated: false,
      isStderrTruncated: false,
    },
  });
  on("fs.write", (_, e) => (store.set(e.path, e.text), { value: undefined }));
  on("fs.list", (_, e) => {
    const names = [...store.keys()].flatMap((k) =>
      k.startsWith(`${e.path}/`) && !k.slice(e.path.length + 1).includes("/")
        ? [k.slice(e.path.length + 1)]
        : []
    );
    return names.length
      ? {
          value: names.map((name) => ({
            name,
            kind: "file" as const,
            size: 0,
            mtimeMs: 0,
            isLink: false,
          })),
        }
      : { deny: `no such folder ${e.path}` };
  });
  // A folder is there while a file of the store or of the working tree is under it
  on("fs.exists", (_, e) => ({
    value: [
      ...store.keys(),
      ...Object.keys(C0).map((f) => `${ROOT}/${f}`),
    ].some((k) => k === e.path || k.startsWith(`${e.path}/`)),
  }));
  const pairs = Object.entries(swap);
  const to = (s: string) => pairs.reduce((x, [a, b]) => x.replaceAll(a, b), s);
  const back = (s: string) =>
    pairs.reduce((x, [a, b]) => x.replaceAll(b, a), s);
  on("process.run", (_, e) => {
    if (e.argv[0] !== "git") {
      ran.push(e.argv);
      return done();
    }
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
    if (store.has(e.path)) {
      return { value: store.get(e.path)! };
    }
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

/** The engine's answers to what a session's start asks: its folder, the commands and the tools it registers, kept. */
export function started(on: On, tools: unknown[] = []) {
  on("session.start", (_, e) => ({ cwd: e.cwd }));
  on("command.register", (_, e) => ({ value: { command: e.name } }));
  on("tool.register", (_, e) => {
    tools.push(e);
    return { value: { tool: `mcp__treefy__${e.name}` } };
  });
  on("agent.register", (_, e) => ({ value: { agent: `treefy:${e.name}` } }));
}
export const start = ($: Engine) =>
  $.session.start({ cwd: ROOT, surface: "terminal", isInteractive: true });
