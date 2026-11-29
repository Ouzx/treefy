import type { On } from "claude-code";
import { expect, test } from "claude-code/testing";
import type { Engine } from "claude-code/testing";

const t = (...lines: string[]) => lines.join("\n");
const ROOT = "/shop";

/** A tiny shop on main, c0: a root tree, the upload flow, the code it names (src/upload.ts) and code it doesn't (src/log.ts). */
const C0: Record<string, string> = {
  "docs/index.md": t(
    "# Shop",
    "",
    "```text",
    "Shop: what the app does for a store",
    "└── uploads → [[docs/upload]]",
    "```",
    ""
  ),
  "docs/upload.md": t(
    "# Uploads",
    "",
    "```text",
    "Upload job: send each batch before its window closes",
    "├── 1. pick the batch → src/upload.ts#nextBatch",
    "└── 2. send it → src/upload.ts#send",
    "```",
    ""
  ),
  "src/upload.ts": t(
    "export function nextBatch(queue: string[][]) {",
    "  return queue[0]",
    "}",
    "",
    "export async function send(batch: string[]) {",
    "  return batch.length",
    "}",
    ""
  ),
  "src/log.ts": t(
    "export function log(name: string) {",
    "  console.log(name)",
    "}",
    ""
  ),
};
/** The branch fix, c1: a new log line, which no node explains. */
const C1 = {
  ...C0,
  "src/log.ts": C0["src/log.ts"]!.replace(
    "console.log(name)",
    "console.log(`${name}: done`)"
  ),
};
/** The branch tidy, c2: send counts twice, which its node explains. */
const C2 = {
  ...C0,
  "src/upload.ts": C0["src/upload.ts"]!.replace(
    "return batch.length",
    "return batch.length * 2"
  ),
};
const FILES: Record<string, Record<string, string>> = {
  c0: C0,
  c1: C1,
  c2: C2,
};
/** The branch pushed: its commits all on main, as after git push origin HEAD:main, so it has none of its own. */
const BRANCHES: Record<string, string> = {
  main: "c0",
  fix: "c1",
  tidy: "c2",
  pushed: "c0",
};

/** The log line's change, as `git diff` prints it: the branch fix's, or the same left uncommitted on main. */
const LOG = t(
  "diff --git a/src/log.ts b/src/log.ts",
  "--- a/src/log.ts",
  "+++ b/src/log.ts",
  "@@ -1,3 +1,3 @@",
  " export function log(name: string) {",
  "-  console.log(name)",
  "+  console.log(`${name}: done`)",
  " }",
  ""
);
const PATCH: Record<string, string> = {
  "c0 c1": LOG,
  "c0 c2": t(
    "diff --git a/src/upload.ts b/src/upload.ts",
    "--- a/src/upload.ts",
    "+++ b/src/upload.ts",
    "@@ -4,4 +4,4 @@",
    " ",
    " export async function send(batch: string[]) {",
    "-  return batch.length",
    "+  return batch.length * 2",
    " }",
    ""
  ),
};

/**
 * Where the shop stands: the branch checked out, origin's default branch, the log line changed and not committed, no tree
 * docs at all, the tours saved, and why a settings hook holds the stop, if one does.
 */
type Shop = {
  head?: string;
  origin?: string;
  dirty?: true;
  plain?: true;
  tours?: string[];
  held?: string;
  /** The subagents the stop started, and whether the engine refuses to start one. */
  spawned?: { subagentType?: string; prompt: string }[];
  noSpawn?: true;
};

/** The shop's git, as the hooks and the review ask it: the exit code and what it prints. Outside the shop there is no repo. */
function git(argv: readonly string[], s: Shop): [number, string] {
  let a = argv.slice(1);
  let dir = "";
  // -C <folder>, -c <setting> and --no-optional-locks come before the command
  while (a[0]?.startsWith("-")) {
    if (a[0] === "-C") {
      dir = a[1]!;
    }
    a = a.slice(a[0] === "-C" || a[0] === "-c" ? 2 : 1);
  }
  if (dir !== ROOT && !dir.startsWith(`${ROOT}/`)) {
    return [128, ""];
  }
  const [cmd, ...rest] = a;
  const last = rest.at(-1) ?? "";
  const branch = s.head ?? "main";
  const head = BRANCHES[branch]!;
  const rev = (r: string) =>
    r === "HEAD"
      ? head
      : (BRANCHES[r.replace(/^refs\/heads\//, "")] ??
        (r in FILES ? r : undefined));
  const z = (list: string[]) => list.map((x) => `${x}\0`).join("");
  const docs = (files: Record<string, string>) =>
    s.plain ? [] : Object.keys(files).filter((f) => f.endsWith(".md"));
  switch (cmd) {
    case "rev-parse": {
      if (rest.includes("--show-toplevel")) {
        return [
          0,
          `${ROOT}\n${dir === ROOT ? "" : `${dir.slice(ROOT.length + 1)}/`}\n`,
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
      const r = rev(last);
      return r ? [0, `${r}\n`] : [1, ""];
    }
    case "symbolic-ref": {
      if (last === "HEAD") {
        return [
          0,
          rest.includes("--short") ? `${branch}\n` : `refs/heads/${branch}\n`,
        ];
      }
      return s.origin ? [0, `refs/remotes/origin/${s.origin}\n`] : [1, ""];
    }
    case "merge-base": {
      // Every commit but c0 is a child of c0
      return [
        0,
        `${rest.slice(1).some((r) => rev(r) === rest[0]) ? rest[0] : "c0"}\n`,
      ];
    }
    case "worktree": {
      return [
        0,
        `worktree ${ROOT}\nHEAD ${head}\nbranch refs/heads/${branch}\n\n`,
      ];
    }
    case "ls-tree": {
      return [0, z(Object.keys(FILES[last]!))];
    }
    case "ls-files": {
      return [0, rest.includes("-co") ? z(Object.keys(FILES[head]!)) : ""];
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
      return [0, z(docs(FILES[r ?? head]!).map((f) => (r ? `${r}:${f}` : f)))];
    }
    case "diff": {
      return [0, PATCH[rest.filter((x) => x in FILES).join(" ")] ?? ""];
    }
    case "diff-index": {
      return [0, s.dirty ? LOG : ""];
    }
  }
  return [0, ""];
}

/**
 * Hooks beneath the mod that stand for the engine: the shop's git, its files and folders, the tools, which run and
 * answer, or are refused while `refuse` says so, the settings hooks' answer to a stop, and a session's end.
 */
function shop(on: On, s: Shop = {}, refuse = () => false) {
  const files = () => FILES[BRANCHES[s.head ?? "main"]!]!;
  on("process.run", (_, e) => {
    const [exitCode, stdout] = git(e.argv, s);
    return {
      value: {
        exitCode,
        stdout,
        stderr: exitCode > 1 ? "fatal: not a git repository" : "",
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    };
  });
  on("fs.read", (_, e) => {
    const text = files()[e.path.slice(ROOT.length + 1)];
    return text === undefined
      ? { deny: `no such file ${e.path}` }
      : { value: text };
  });
  const folders = () =>
    new Set(
      Object.keys(files()).flatMap((f) =>
        f
          .split("/")
          .slice(0, -1)
          .map((_, i, parts) => `${ROOT}/${parts.slice(0, i + 1).join("/")}`)
      )
    );
  on("fs.exists", (_, e) => ({
    value:
      e.path === ROOT ||
      folders().has(e.path) ||
      (s.tours ?? []).includes(e.path),
  }));
  on("tool.call", () =>
    refuse() ? { deny: "The user said no" } : { result: {} }
  );
  on("classic.Stop", () => (s.held ? { block: s.held } : {}));
  on("agent.spawn", (_, e) => {
    if (s.noSpawn) {
      return { deny: "past a Stop" };
    }
    // Beneath the plugins the kit hands the Agent tool's own input: its agent type as subagent_type
    const type = (e as { subagent_type?: string }).subagent_type;
    (s.spawned ??= []).push({
      subagentType: type ?? e.subagentType,
      prompt: e.prompt,
    });
    return { agentId: `a${s.spawned.length}`, model: "claude" };
  });
  on("session.end", (_, e) => ({ sessionId: e.sessionId }));
}

const edit = ($: Engine, file_path: string) =>
  $.tool.call({ tool: "Edit", file_path, old_string: "a", new_string: "b" });
const stop = ($: Engine, stop_hook_active = false) =>
  $.classic.Stop({ stop_hook_active });

/** What the first edit of src/upload.ts hands over: the nodes that name it, as `treefy docs src/upload.ts` lists them. */
const HANDED = t(
  "treefy: tree docs in /shop name src/upload.ts. Read them before you change it further, and update their nodes and sections in the same change:",
  "docs/upload.md: Uploads",
  "- pick the batch (src/upload.ts#nextBatch)",
  "- send it (src/upload.ts#send)"
);
const nudge = (path: string) =>
  `treefy: no tree-doc node in /shop names ${path}. If it belongs to a flow, name it in that flow's tree doc.`;
const FLAGS = t(
  'treefy: the change in /shop has open flags. Fix the docs or the code each one points at, or answer it in the PR body as "- <flag> → <answer>":',
  "- src/log.ts: 1 hunk no node explains"
);
/** The ask for a tour, when the tour writer can't be started: the main agent writes it with treefy's tour tool. */
const asked = (id: string) =>
  `treefy: no tour is saved for ${id}, and its writer couldn't be started. Write one for its reviewer and save it with treefy's tour tool (mcp__treefy__tour), on the repo "/shop" and the target "${id}".`;
/** The tour writer, as the stop starts it for an entry. */
const writer = (id: string) => ({
  subagentType: "treefy:tour-writer",
  prompt: `Write the tour of ${id} in the repo /shop for its reviewer, and save it with mcp__treefy__tour (repo "/shop", target "${id}").`,
});

test("the first edit of a file hands over the tree-doc nodes that name it, once", async ($, on) => {
  shop(on);
  expect((await edit($, "/shop/src/upload.ts")).context).toEqual([HANDED]);
  expect((await edit($, "/shop/src/upload.ts")).context).toBeUndefined();
  expect(
    (
      await $.tool.call({
        tool: "Write",
        file_path: "/shop/src/upload.ts",
        content: "",
      })
    ).context
  ).toBeUndefined();
});

for (const [tool, input] of [
  ["Write", { file_path: "/shop/src/upload.ts", content: "" }],
  ["MultiEdit", { file_path: "/shop/src/upload.ts", edits: [] }],
  ["NotebookEdit", { notebook_path: "/shop/src/upload.ts", new_source: "" }],
] as const) {
  test(`${tool} hands the nodes over too`, async ($, on) => {
    shop(on);
    // MultiEdit is a tool of some builds, not of this one's types: its call goes by name
    expect(
      (
        await $.tool.call({ tool, ...input } as Parameters<
          typeof $.tool.call
        >[0])
      ).context
    ).toEqual([HANDED]);
  });
}

test("a file no node names gets a nudge to name it in its flow, once; a new folder too, but not Markdown or tests", async ($, on) => {
  shop(on);
  expect((await edit($, "/shop/src/log.ts")).context).toEqual([
    nudge("src/log.ts"),
  ]);
  expect((await edit($, "/shop/src/log.ts")).context).toBeUndefined();
  expect(
    (
      await $.tool.call({
        tool: "Write",
        file_path: "/shop/src/jobs/retry.ts",
        content: "",
      })
    ).context
  ).toEqual([nudge("src/jobs/retry.ts")]);
  expect((await edit($, "/shop/docs/upload.md")).context).toBeUndefined();
  expect(
    (
      await $.tool.call({
        tool: "Write",
        file_path: "/shop/test/upload.test.ts",
        content: "",
      })
    ).context
  ).toBeUndefined();
});

test("an edit the user refuses uses up nothing: the next try hands the nodes over", async ($, on) => {
  let refused = 1;
  shop(on, {}, () => refused-- > 0);
  expect((await edit($, "/shop/src/upload.ts")).deny).toBe("The user said no");
  expect((await edit($, "/shop/src/upload.ts")).context).toEqual([HANDED]);
});

test("a /clear starts a new session: the next edit of a file hands its nodes over again, and what came before is not checked", async ($, on) => {
  shop(on, { head: "fix" });
  await edit($, "/shop/src/log.ts");
  expect((await edit($, "/shop/src/upload.ts")).context).toEqual([HANDED]);
  await $.session.end({
    reason: "clear",
    sessionId: "s1",
    resume: { id: "s1" },
  });
  expect((await stop($)).block).toBeUndefined();
  expect((await edit($, "/shop/src/upload.ts")).context).toEqual([HANDED]);
});

test("outside a repo with tree docs an edit hands nothing over, and its stop goes through", async ($, on) => {
  shop(on, { head: "fix", plain: true });
  expect((await edit($, "/elsewhere/notes.txt")).context).toBeUndefined();
  expect((await edit($, "/shop/src/log.ts")).context).toBeUndefined();
  expect((await stop($)).block).toBeUndefined();
});

test("a stop with no file changed this session goes through, whatever the branch holds", async ($, on) => {
  shop(on, { head: "fix" });
  expect((await stop($)).block).toBeUndefined();
});

test("on a branch, open flags hold the stop once, and a missing tour starts its writer: the next stop goes through, and so does a later one with nothing new", async ($, on) => {
  const s: Shop = { head: "fix" };
  shop(on, s);
  await edit($, "/shop/src/log.ts");
  expect((await stop($)).block).toBe(FLAGS);
  expect(s.spawned).toEqual([writer("branch:fix")]);
  expect((await stop($, true)).block).toBeUndefined();
  expect((await stop($)).block).toBeUndefined();
});

test("on a branch with no flags, a missing tour starts its writer once and lets the stop go; a saved one starts none", async ($, on) => {
  const s: Shop = { head: "tidy" };
  shop(on, s);
  await edit($, "/shop/src/upload.ts");
  expect((await stop($)).block).toBeUndefined();
  // While it writes, another stop starts no second writer
  await edit($, "/shop/src/upload.ts");
  expect((await stop($)).block).toBeUndefined();
  expect(s.spawned).toEqual([writer("branch:tidy")]);
  s.tours = ["/shop/.git/treefy/tours/branch%3Atidy.json"];
  await edit($, "/shop/src/upload.ts");
  expect((await stop($)).block).toBeUndefined();
  expect(s.spawned).toHaveLength(1);
});

test("a tour writer the engine won't start leaves the tour to the main agent: the stop asks it, with the tool", async ($, on) => {
  shop(on, { head: "tidy", noSpawn: true });
  await edit($, "/shop/src/upload.ts");
  expect((await stop($)).block).toBe(asked("branch:tidy"));
});

test("on a branch with nothing of its own, its work pushed to main, a stop asks no tour of an empty change; one with changes again does", async ($, on) => {
  const s: Shop = { head: "pushed" };
  shop(on, s);
  await edit($, "/shop/src/log.ts");
  expect((await stop($)).block).toBeUndefined();
  s.dirty = true;
  await edit($, "/shop/src/log.ts");
  expect((await stop($)).block).toBe(FLAGS);
  expect(s.spawned).toEqual([writer("worktree:/shop")]);
});

test("on the default branch flags alone count: they hold the stop, and with none it goes through", async ($, on) => {
  const s: Shop = { dirty: true };
  shop(on, s);
  await edit($, "/shop/src/log.ts");
  expect((await stop($)).block).toBe(FLAGS);
  delete s.dirty;
  await edit($, "/shop/src/log.ts");
  expect((await stop($)).block).toBeUndefined();
});

test("the default branch is the one origin names: there a clean change stops with no tour", async ($, on) => {
  shop(on, { head: "fix", origin: "fix" });
  await edit($, "/shop/src/upload.ts");
  expect((await stop($)).block).toBeUndefined();
});

test("a stop another hook holds too keeps that hook's reason, ours after it", async ($, on) => {
  shop(on, { dirty: true, held: "Run the tests first." });
  await edit($, "/shop/src/log.ts");
  expect((await stop($)).block).toBe(`Run the tests first.\n\n${FLAGS}`);
});
