import type { On } from "claude-code";
import { expect, test } from "claude-code/testing";
import type { Engine } from "claude-code/testing";

import { TREEFY } from "./guard";

const t = (...lines: string[]) => lines.join("\n");

/**
 * Where the shop at /shop stands, as the installed treefy answers in it: what `treefy docs <file>` prints for each file, whether it
 * has tree docs at all, the flags of its change, whether treefy is installed, and why a settings hook holds the stop, if one does.
 */
type Shop = {
  plain?: true;
  flags?: string[];
  none?: true;
  /** What `treefy --version` prints: 0.25.0, the first with every verb the guard names, unless given. */
  version?: string;
  held?: string;
  /** Every treefy run, its words and folder. */
  ran?: string[];
  /** Every tool that ran, and its file. */
  tools?: string[];
  /** What `treefy ready` lists for the branch wt/pay; unset, the change isn't committed, and ready names no branch. */
  left?: string[];
  /** Agents reviewed it with treefy before: its store holds a tour. */
  toured?: true;
  /** The repo the next shell command commits in, by its top. */
  commits?: string;
  /** How many commits each repo has had: its HEAD. */
  heads?: Record<string, number>;
  /** /shop and /plain are repos of one workspace, on one branch. */
  one?: true;
  /** Repos whose folder is gone, as a worktree removed once merged: git fails there. */
  gone?: string[];
  /** What `treefy notes` prints of the open notes the person left in the app; none open when unset. */
  notes?: string;
  /** On Windows: no sh, its installer's treefy.exe, and the store's folders listed. */
  windows?: true;
  /** More files to read, by their path. */
  files?: Record<string, string>;
};

/** The shop's tree doc, and a Markdown file that isn't one. */
const UPLOAD = t(
  "# Uploads",
  "",
  "```tree",
  "Upload job",
  "└── send it → src/upload.ts#send",
  "```",
  ""
);
const FILES: Record<string, string> = {
  "/shop/docs/upload.md": UPLOAD,
  "/shop/docs/notes.md": "# Notes\n\nWords, no tree.\n",
  // A repo that doesn't use treefy, its README read as a tree doc: a title, a layout tree, a section
  "/plain/README.md": t(
    "# plain",
    "",
    "```tree",
    "plain",
    "└── src/ → the code",
    "```",
    "",
    "## Setup",
    "",
    "Run it.",
    ""
  ),
};

/** The folders there are, a link among them: /shop/notes leads to the store's sessions. */
const DIRS = [
  "/shop",
  "/shop/src",
  "/shop/docs",
  "/shop/notes",
  "/shop/.git",
  "/shop/.git/treefy",
  "/shop/.git/treefy/sessions",
  "/plain",
  "/plain/docs",
  "/plain/.git",
];
const LINKS: Record<string, string> = {
  "/shop/notes": "/shop/.git/treefy/sessions",
};

/** Where a path lands, its . and .. folded and its links followed. */
const landing = (path: string) => {
  const out: string[] = [];
  for (const p of path.split("/")) {
    if (p === "..") {
      out.pop();
    } else if (p !== ".") {
      out.push(p);
    }
  }
  const folded = out.join("/");
  const link = Object.keys(LINKS).find(
    (l) => folded === l || folded.startsWith(`${l}/`)
  );
  return link ? LINKS[link] + folded.slice(link.length) : folded;
};

const DOCS: Record<string, string> = {
  "src/upload.ts": t(
    "docs/upload.md: Uploads",
    "- pick the batch (src/upload.ts#nextBatch)",
    "- send it (src/upload.ts#send)",
    ""
  ),
  "src/pay.ts": t(
    "docs/pay.md: Pay",
    "- charge the card (src/pay.ts#charge), must read",
    ""
  ),
};

/** Hooks beneath the mod that stand for the engine: git and treefy in the shop, its folders, the tools, a stop and a session's end. */
function shop(on: On, s: Shop = {}) {
  on("env.get", (_, e) => ({
    value:
      s.windows && e.name === "LOCALAPPDATA"
        ? String.raw`C:\Users\me\AppData\Local`
        : undefined,
  }));
  on("fs.list", (_, e) => ({
    value:
      s.toured && e.path.endsWith("/tours")
        ? [
            {
              name: "a.json",
              kind: "file" as const,
              size: 1,
              mtimeMs: 0,
              isLink: false,
            },
          ]
        : [],
  }));
  on("process.run", (_, e) => {
    const done = (exitCode: number, stdout = "") => ({
      value: {
        exitCode,
        stdout,
        stderr: "",
        isStdoutTruncated: false,
        isStderrTruncated: false,
      },
    });
    const [cmd, ...rest] = e.argv;
    // Whether the store holds a tour, and where home is
    if (cmd === "sh" && rest[1]?.startsWith("for d in tours")) {
      return done(s.toured ? 0 : 1);
    }
    if (cmd === "sh" && rest[1]?.startsWith("printf")) {
      return done(0, "/home/me");
    }
    if (cmd === "git") {
      // A path as git resolves it: ~/shop is linked to the shop here
      const dir = rest[1]!
        .replace(/^\/home\/me/, "")
        .replaceAll(/\/[^/]+\/\.\./g, "");
      const top = ["/shop", "/plain"].find(
        (r) => dir === r || dir.startsWith(`${r}/`)
      );
      if (!top || s.gone?.includes(top)) {
        return done(128);
      }
      // Where the store is: the repo's git folder, and no superproject around it
      if (rest.includes("--git-common-dir")) {
        return done(0, `${s.one ? "/shop" : top}/.git\n`);
      }
      if (rest.includes("symbolic-ref")) {
        return done(0, "wt/pay\n");
      }
      if (rest.includes("HEAD")) {
        return done(0, `${s.heads?.[top] ?? 0}\n`);
      }
      if (rest.includes("--show-superproject-working-tree")) {
        return done(0);
      }
      const prefix = `${dir.slice(top.length + 1)}${dir === top ? "" : "/"}`;
      return done(
        0,
        rest.includes("--show-prefix") ? `${top}\n${prefix}\n` : `${top}\n`
      );
    }
    if (s.windows ? cmd !== "treefy" : cmd !== "sh" || rest[1] !== TREEFY) {
      return done(1);
    }
    const words = s.windows ? rest : rest.slice(3);
    (s.ran ??= []).push(`${words.join(" ")} in ${e.init?.cwd}`);
    if (s.none) {
      return done(127);
    }
    if (words[0] === "--version") {
      return done(0, `${s.version ?? "0.25.0"}\n`);
    }
    if (words[0] === "notes") {
      return done(
        0,
        words[1] === "--json"
          ? JSON.stringify(s.notes ? [{ id: "n1" }] : [])
          : (s.notes ??
              "No review session yet: leave notes in the treefy app.\n")
      );
    }
    if (words[0] === "docs") {
      return done(
        0,
        words[1]
          ? (DOCS[words[1]] ?? "")
          : s.plain
            ? ""
            : "docs/upload.md: Uploads\n"
      );
    }
    if (words[0] === "ready") {
      return s.left
        ? done(
            s.left.length ? 1 : 0,
            s.left.length
              ? `Left in branch:wt/pay:\n${s.left.join("\n")}\n`
              : "Nothing left in branch:wt/pay: no open flag.\n"
          )
        : done(1, "Left in worktree:/shop:\n- No tour: write one\n");
    }
    // treefy check on an empty body: every flag unanswered, on stderr, else nothing
    const open = s.flags ?? [];
    return open.length
      ? {
          value: {
            exitCode: 1,
            stdout: "",
            stderr: `treefy: /dev/null leaves these flags unanswered; answer each as "- <flag> → <answer>":\n${open.map((f) => `- ${f}`).join("\n")}\n`,
            isStdoutTruncated: false,
            isStderrTruncated: false,
          },
        }
      : done(0);
  });
  on("fs.exists", (_, e) => ({ value: DIRS.includes(e.path) }));
  on("session.cwd", () => ({ value: "/shop" }));
  on("fs.stat", (_, e) => {
    const real = landing(e.path);
    const file = real in FILES || real in (s.files ?? {});
    if (!file && !DIRS.includes(real)) {
      throw new Error(`stat ${e.path} failed: ENOENT`);
    }
    return {
      value: {
        kind: file ? "file" : "dir",
        size: 0,
        mtimeMs: 0,
        isLink: e.path in LINKS,
        ...(e.resolve && { realPath: real }),
      },
    };
  });
  on("fs.read", (_, e) => {
    const text = { ...FILES, ...s.files }[e.path];
    if (text === undefined) {
      throw new Error(`ENOENT: ${e.path}`);
    }
    return { value: text };
  });
  on("tool.call", (_, e) => {
    (s.tools ??= []).push(
      `${e.tool} ${"notebook_path" in e ? e.notebook_path : "file_path" in e ? e.file_path : ""}`
    );
    if (e.tool === "Bash" && s.commits) {
      s.heads = { ...s.heads, [s.commits]: (s.heads?.[s.commits] ?? 0) + 1 };
      s.commits = undefined;
    }
    return { result: {} };
  });
  on("classic.Stop", () => (s.held ? { block: s.held } : {}));
  on("classic.SessionStart", () => ({}));
  on("session.end", (_, e) => ({ sessionId: e.sessionId }));
}

const edit = ($: Engine, file_path: string) =>
  $.tool.call({ tool: "Edit", file_path, old_string: "a", new_string: "b" });
const stop = ($: Engine, stop_hook_active = false) =>
  $.classic.Stop({ stop_hook_active });
const bash = ($: Engine, command: string) =>
  $.tool.call({ tool: "Bash", command });

const HANDED = t(
  "treefy: tree docs in /shop name src/upload.ts. Read them before you change it further, and update their nodes and sections in the same change:",
  "docs/upload.md: Uploads",
  "- pick the batch (src/upload.ts#nextBatch)",
  "- send it (src/upload.ts#send)"
);
const FLAGS = t(
  'treefy: the change in /shop has open flags. Fix the docs or the code each one points at, or answer it in the PR body as "- <flag> → <answer>":',
  "- src/log.ts: 1 hunk no node explains"
);

test("the first edit of a file hands over the tree-doc nodes that name it, once, as the installed treefy lists them", async ($, on) => {
  const s: Shop = {};
  shop(on, s);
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
  expect(s.ran).toEqual(["docs src/upload.ts in /shop"]);
});

test("a Windows path, with backslashes, is handed over as the same file", async ($, on) => {
  shop(on);
  expect((await edit($, "/shop\\src\\upload.ts")).context).toEqual([HANDED]);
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

test("a must-read node's file asks for a doubt where the agent guesses", async ($, on) => {
  shop(on);
  expect((await edit($, "/shop/src/pay.ts")).context).toEqual([
    t(
      "treefy: tree docs in /shop name src/pay.ts. Read them before you change it further, and update their nodes and sections in the same change:",
      "docs/pay.md: Pay",
      "- charge the card (src/pay.ts#charge), must read",
      "Some are must-read: the person reads their changes first, and Check all leaves them out. Where you guess there, say so with treefy doubt <file>:<first>[-<last>] <why>."
    ),
  ]);
});

test("a file no node names gets a nudge to name it in its flow, once; a new folder's too, but not Markdown or tests", async ($, on) => {
  shop(on);
  const nudge = (path: string) =>
    `treefy: no tree-doc node in /shop names ${path}. If it belongs to a flow, name it in that flow's tree doc.`;
  expect((await edit($, "/shop/src/log.ts")).context).toEqual([
    nudge("src/log.ts"),
  ]);
  expect((await edit($, "/shop/src/log.ts")).context).toBeUndefined();
  expect(
    (
      await $.tool.call({
        tool: "Write",
        file_path: "/shop/src/new/deep.ts",
        content: "",
      })
    ).context
  ).toEqual([nudge("src/new/deep.ts")]);
  expect((await edit($, "/shop/docs/notes.md")).context).toBeUndefined();
  expect((await edit($, "/shop/src/log.test.ts")).context).toBeUndefined();
});

test("whether a repo has tree docs at all is asked once: the first edits of two files no node names list them once", async ($, on) => {
  const s: Shop = {};
  shop(on, s);
  await edit($, "/shop/src/log.ts");
  await edit($, "/shop/src/other.ts");
  expect(s.ran?.filter((r) => r === "docs in /shop")).toEqual([
    "docs in /shop",
  ]);
});

test("a repo treefy isn't used in is asked once, not at each new file, until a command or a Markdown file may have brought tree docs", async ($, on) => {
  const s: Shop = { plain: true };
  shop(on, s);
  const asked = async (act: () => unknown) => {
    s.ran = [];
    await act();
    return s.ran.length;
  };
  await bash($, "git switch other");
  expect(await asked(() => edit($, "/plain/a.ts"))).toBe(2);
  expect(await asked(() => edit($, "/plain/b.ts"))).toBe(0);
  await bash($, "ls");
  expect(await asked(() => edit($, "/plain/c.ts"))).toBe(0);
  await bash($, "git merge docs");
  expect(await asked(() => edit($, "/plain/d.ts"))).toBe(2);
  expect(await asked(() => edit($, "/plain/docs/new.md"))).toBe(2);
  await bash($, "treefy init");
  delete s.plain;
  expect((await edit($, "/plain/e.ts")).context).toHaveLength(1);
});

for (const [what, s] of [
  ["a repo with no tree docs", { plain: true }],
  ["no treefy installed", { none: true }],
] as [string, Shop][]) {
  test(`${what}: nothing handed over, and no stop held`, async ($, on) => {
    shop(on, { ...s, flags: ["src/log.ts: 1 hunk no node explains"] });
    expect((await edit($, "/shop/src/log.ts")).context).toBeUndefined();
    expect((await stop($)).block).toBeUndefined();
  });
}

test("a file outside any repo: nothing handed over, and no stop held", async ($, on) => {
  shop(on, { flags: ["src/log.ts: 1 hunk no node explains"] });
  expect((await edit($, "/elsewhere/a.ts")).context).toBeUndefined();
  expect((await stop($)).block).toBeUndefined();
});

test("a stop after an edit is held once while the change has open flags, the settings hooks' reason kept first", async ($, on) => {
  const s: Shop = { flags: ["src/log.ts: 1 hunk no node explains"] };
  shop(on, s);
  // No edit yet: nothing to check
  expect((await stop($)).block).toBeUndefined();
  await edit($, "/shop/src/log.ts");
  expect((await stop($)).block).toBe(FLAGS);
  // The stop that follows a hold goes through, and nothing changed since
  expect((await stop($, true)).block).toBeUndefined();
  expect((await stop($)).block).toBeUndefined();
  expect(s.ran?.filter((r) => r.startsWith("check"))).toEqual([
    "check /dev/null in /shop",
  ]);
  // The same flags after another edit: said already
  await edit($, "/shop/src/log.ts");
  expect((await stop($)).block).toBeUndefined();
  s.held = "Run the tests first.";
  s.flags = ["src/pay.ts: 1 hunk no node explains"];
  await edit($, "/shop/src/pay.ts");
  expect((await stop($)).block).toBe(
    `Run the tests first.\n\n${FLAGS.replace("src/log.ts", "src/pay.ts")}`
  );
});

const LEFT = (line: string, root = "/shop") =>
  t(
    `treefy: before you say wt/pay is done, settle what treefy ready lists for it in ${root}, then run treefy ready there again. If you stop on purpose with it unfinished, tell the person so, and what is left:`,
    line
  );

test("a branch with commits of its own: all treefy ready lists holds the stop once, said again only when it changed; nothing left, nothing said", async ($, on) => {
  const s: Shop = { left: ["- No tour: write one"] };
  shop(on, s);
  await edit($, "/shop/src/log.ts");
  expect((await stop($)).block).toBe(LEFT("- No tour: write one"));
  expect((await stop($, true)).block).toBeUndefined();
  await edit($, "/shop/src/log.ts");
  expect((await stop($)).block).toBeUndefined();
  s.left = ["- No pre-review: have a fresh agent write one"];
  await edit($, "/shop/src/log.ts");
  expect((await stop($)).block).toBe(
    LEFT("- No pre-review: have a fresh agent write one")
  );
  // How much isn't committed yet is told with what's left, and is no news by itself
  const late = (n: number) =>
    `Not read: ${n} files here not committed yet. treefy ready worktree:. reads what isn't.`;
  // What would only make it easier to read holds no stop, and what comes after it is still told
  s.left = [
    "- No message: write one",
    "Easier to read with, and nothing waits on it:",
    "- 1 case of docs/pay.md#Pay doesn't say where in src/pay.ts#pay",
    "  - Refused",
    late(2),
  ];
  await edit($, "/shop/src/log.ts");
  expect((await stop($)).block).toBe(
    LEFT(`- No message: write one\n${late(2)}`)
  );
  s.left = ["- No message: write one", late(3)];
  await edit($, "/shop/src/log.ts");
  expect((await stop($)).block).toBeUndefined();
  s.left = [];
  await edit($, "/shop/src/log.ts");
  expect((await stop($)).block).toBeUndefined();
  // Ready read the branch each time: its flags are among what it lists
  expect(s.ran?.some((r) => r.startsWith("check"))).toBe(false);
});

test("a commit or a PR through the shell is checked at the stop as an edit is, in the repo whose HEAD it moved, wherever the command went", async ($, on) => {
  const s: Shop = {};
  shop(on, s);
  let n = 0;
  for (const [command, commits, held] of [
    ["git commit -qm x", "/shop", "/shop"],
    ["cd /plain && cd docs && git add -A && git commit -qm x", "/plain"],
    ["(cd /plain && pnpm test) && git commit -qm x", "/shop"],
    ["pushd /plain && git commit -qm x", "/plain"],
    ["git -c user.name=x -C '/shop/src' commit --amend", "/shop"],
    ['cd "$HOME/plain" && git commit -qm x', "/plain"],
    ["cd ~/plain && git commit -qm x", "/plain"],
    ["gh pr create --fill", undefined, "/shop"],
    ["url=$(gh pr create --fill)", undefined, "/shop"],
    // Words about one, one that failed, one in no repo here
    ['grep -rn "git commit" docs', undefined, ""],
    ["git log --grep 'git commit'", undefined, ""],
    ["git commit --dry-run", undefined, ""],
    ["git -C /elsewhere commit -m x", undefined, ""],
    ['echo "then gh pr create"', undefined, ""],
    ["git log --oneline", undefined, ""],
  ] as [string, string | undefined, string?][]) {
    const line = `- ${++n} open flags`;
    Object.assign(s, { commits, left: [line] });
    await bash($, command);
    const at = held ?? commits!;
    expect([command, (await stop($)).block]).toEqual([
      command,
      at ? LEFT(line, at) : undefined,
    ]);
  }
});

test("a branch across a workspace's repos is asked about once, whichever of them changed, and not again for another", async ($, on) => {
  const s: Shop = { left: ["- No tour: write one"], one: true };
  shop(on, s);
  await edit($, "/shop/src/log.ts");
  Object.assign(s, { commits: "/plain" });
  await bash($, "git -C /plain commit -qm x");
  expect((await stop($)).block).toBe(LEFT("- No tour: write one"));
  expect(s.ran?.filter((r) => r.startsWith("ready"))).toHaveLength(1);
  Object.assign(s, { commits: "/plain" });
  await bash($, "git -C /plain commit -qm y");
  expect((await stop($)).block).toBeUndefined();
});

test("a branch with no tree doc in a repo reviewed with treefy: told to draw the flow, once a file, and the stop is held", async ($, on) => {
  shop(on, {
    left: ["- No flow explains its code"],
    plain: true,
    toured: true,
  });
  expect((await edit($, "/shop/src/log.ts")).context).toEqual([
    "treefy: /shop has no tree doc on this branch, so the person's review of src/log.ts would show empty trees. In this same change, draw the flow it's part of, naming this code: treefy init starts the docs, treefy doc edit writes the flow.",
  ]);
  expect((await edit($, "/shop/src/log.test.ts")).context).toBeUndefined();
  expect((await stop($)).block).toBe(LEFT("- No flow explains its code"));
});

test("on Windows, which may have no sh, treefy is run by itself: the flow handed over, the store looked in, the stop held", async ($, on) => {
  const s: Shop = {
    flags: ["src/log.ts: 1 hunk no node explains"],
    windows: true,
  };
  shop(on, s);
  expect((await edit($, "/shop/src/upload.ts")).context?.[0]).toContain(
    "- send it (src/upload.ts#send)"
  );
  expect((await stop($)).block).toBe(FLAGS);
  expect(s.ran?.at(-1)).toBe("check - in /shop");
  Object.assign(s, { plain: true, toured: true });
  expect((await edit($, "/plain/src/log.ts")).context?.[0]).toContain(
    "/plain has no tree doc on this branch"
  );
});

test("a repo whose folder is gone by the stop, a worktree removed once merged, leaves the others checked; alone, it holds nothing", async ($, on) => {
  const s: Shop = { flags: ["src/log.ts: 1 hunk no node explains"] };
  shop(on, s);
  await edit($, "/plain/src/a.ts");
  await edit($, "/shop/src/log.ts");
  s.gone = ["/plain"];
  expect((await stop($)).block).toBe(FLAGS);
  s.gone = ["/shop"];
  await edit($, "/shop/src/log.ts");
  expect((await stop($)).block).toBeUndefined();
});

test("a stop that waits for agents it started isn't held; the one after they're back is", async ($, on) => {
  shop(on, { left: ["- No tour: write one"] });
  await edit($, "/shop/src/log.ts");
  const task = { description: "", id: "a1", status: "running" };
  const wait = (type: string) =>
    $.classic.Stop({
      background_tasks: [{ ...task, type }],
      stop_hook_active: false,
    });
  expect((await wait("subagent")).block).toBeUndefined();
  // A dev server left running holds nothing back
  expect((await wait("shell")).block).toBe(LEFT("- No tour: write one"));
});

test("a change with no open flags stops at once", async ($, on) => {
  shop(on, { flags: [] });
  await edit($, "/shop/src/upload.ts");
  expect((await stop($)).block).toBeUndefined();
});

const DOC_NO = (file: string) =>
  `treefy: ${file} is a tree doc, written through treefy, not as a file: its tree with treefy doc edit ${file} (the tree on stdin; --title <title> for its title), a node's section with treefy section set ${file}#<label> (the words on stdin; no label for the root's words), a new doc with treefy doc add <path> <title>, one node alone with treefy node (treefy node --help); or the same through treefy's MCP tools.`;
const STORE_NO = (file: string) =>
  `treefy: ${file} is in treefy's store, which only treefy writes: use treefy notes, tour, prereview and doubt instead.`;

for (const [tool, input] of [
  [
    "Edit",
    { file_path: "/shop/docs/upload.md", old_string: "a", new_string: "b" },
  ],
  ["Write", { file_path: "/shop/docs/upload.md", content: "Plain words.\n" }],
  ["MultiEdit", { file_path: "/shop/docs/upload.md", edits: [] }],
  ["NotebookEdit", { notebook_path: "/shop/docs/upload.md", new_source: "" }],
] as const) {
  test(`an agent's ${tool} of a tree doc is refused before it runs, naming the doc verbs`, async ($, on) => {
    const s: Shop = {};
    shop(on, s);
    expect(
      await $.tool.call({ tool, ...input } as Parameters<typeof $.tool.call>[0])
    ).toEqual({ deny: DOC_NO("/shop/docs/upload.md") });
    expect(s.tools).toBeUndefined();
    // Only whether the installed treefy has the verbs it names
    expect(s.ran).toEqual(["--version in /shop/docs"]);
  });
}

test("a Write whose new text reads as a tree doc is refused, a new file's too; a Windows path's names the file with slashes", async ($, on) => {
  const s: Shop = {};
  shop(on, s);
  expect(
    await $.tool.call({
      tool: "Write",
      file_path: "/shop/docs/new.md",
      content: UPLOAD,
    })
  ).toEqual({ deny: DOC_NO("/shop/docs/new.md") });
  expect(await edit($, "/shop\\docs\\upload.md")).toEqual({
    deny: DOC_NO("/shop/docs/upload.md"),
  });
  expect(s.tools).toBeUndefined();
});

test("Markdown that isn't a tree doc, a Write of plain words, and a tree doc's text in a file that isn't Markdown pass as before", async ($, on) => {
  const s: Shop = {};
  shop(on, s);
  expect((await edit($, "/shop/docs/notes.md")).deny).toBeUndefined();
  for (const [file_path, content] of [
    ["/shop/docs/notes.md", "# Notes\n\nMore words.\n"],
    ["/shop/src/upload.ts", UPLOAD],
  ] as const) {
    expect(
      (await $.tool.call({ tool: "Write", file_path, content })).deny
    ).toBeUndefined();
  }
  expect(s.tools).toEqual([
    "Edit /shop/docs/notes.md",
    "Write /shop/docs/notes.md",
    "Write /shop/src/upload.ts",
  ]);
});

test("a file in the store, the outermost repo's .git/treefy/, is refused before it runs, naming the store's verbs; a new one in a new folder too", async ($, on) => {
  const s: Shop = {};
  shop(on, s);
  expect(await edit($, "/shop/.git/treefy/sessions/s1.json")).toEqual({
    deny: STORE_NO("/shop/.git/treefy/sessions/s1.json"),
  });
  expect(
    await $.tool.call({
      tool: "Write",
      file_path: "/shop/.git/treefy/tours/new/t.md",
      content: "# A tour\n",
    })
  ).toEqual({ deny: STORE_NO("/shop/.git/treefy/tours/new/t.md") });
  expect(s.tools).toBeUndefined();
});

test("a path into the store through .. or a linked folder is refused as the store, by where it lands", async ($, on) => {
  const s: Shop = {};
  shop(on, s);
  for (const file of [
    "/shop/src/../.git/treefy/sessions/s1.json",
    "/shop/src/new/../../.git/treefy/sessions/s1.json",
    "/shop/src/new/../../../../shop/.git/treefy/sessions/s1.json",
    "/shop/notes/s1.json",
  ]) {
    expect(await edit($, file)).toEqual({ deny: STORE_NO(file) });
  }
  expect(s.tools).toBeUndefined();
});

test("a tree doc in a repo that doesn't use treefy, with no store and no root doc, passes: its README is the agent's to edit; outside a repo too", async ($, on) => {
  const s: Shop = {};
  shop(on, s);
  expect((await edit($, "/plain/README.md")).deny).toBeUndefined();
  for (const file_path of ["/plain/README.md", "/elsewhere/README.md"]) {
    expect(
      (await $.tool.call({ tool: "Write", file_path, content: UPLOAD })).deny
    ).toBeUndefined();
  }
  expect(s.tools).toEqual([
    "Edit /plain/README.md",
    "Write /plain/README.md",
    "Write /elsewhere/README.md",
  ]);
});

test("a repo with a root doc uses treefy, store or not: its tree docs are refused", async ($, on) => {
  shop(on, { files: { "/plain/docs/index.md": UPLOAD } });
  expect(await edit($, "/plain/README.md")).toEqual({
    deny: DOC_NO("/plain/README.md"),
  });
});

test("a pre-release treefy has the verbs of its version: 0.30.0-rc.1 refuses as 0.30.0 does", async ($, on) => {
  shop(on, { version: "0.30.0-rc.1" });
  expect(await edit($, "/shop/docs/upload.md")).toEqual({
    deny: DOC_NO("/shop/docs/upload.md"),
  });
});

for (const [what, given] of [
  ["no treefy installed", { none: true }],
  ["a treefy older than the verbs the refusal names", { version: "0.24.0" }],
] as const) {
  test(`with ${what}, a tree doc's edit and the store's pass as before`, async ($, on) => {
    const s: Shop = { ...given };
    shop(on, s);
    expect((await edit($, "/shop/docs/upload.md")).deny).toBeUndefined();
    expect(
      (await edit($, "/shop/.git/treefy/sessions/s1.json")).deny
    ).toBeUndefined();
    expect(s.tools).toEqual([
      "Edit /shop/docs/upload.md",
      "Edit /shop/.git/treefy/sessions/s1.json",
    ]);
  });
}

test("a folder named treefy outside the store, and the rest of the git folder, pass as before", async ($, on) => {
  const s: Shop = {};
  shop(on, s);
  expect((await edit($, "/shop/src/treefy/a.ts")).deny).toBeUndefined();
  expect((await edit($, "/shop/.git/config")).deny).toBeUndefined();
  expect(s.tools).toEqual([
    "Edit /shop/src/treefy/a.ts",
    "Edit /shop/.git/config",
  ]);
});

const NOTES = t(
  "Review session s1, open in the app: 1 open of 1 (/shop/.git/treefy/sessions/s1.json)",
  "",
  "- n1 (must fix) on branch:wt/send, at src/upload.ts:1-3",
  "  Retry twice, not once.",
  "",
  'Resolve each once it\'s done: treefy notes --resolve <id> --reply "<what you did>"',
  ""
);
const start = (
  $: Engine,
  source: "startup" | "resume" | "clear" | "compact",
  cwd = "/shop/src"
) => $.classic.SessionStart({ source, cwd });

test("a session starting in a repo with treefy's store hands the agent the open notes the person left in the app, once, as treefy notes prints them", async ($, on) => {
  const s: Shop = { notes: NOTES };
  shop(on, s);
  const r = await start($, "startup");
  expect(r.additionalContext).toEqual([
    t(
      "treefy: the person left you open notes in the treefy app's review session; act on them as they ask:",
      NOTES.trimEnd()
    ),
  ]);
  // A compaction is the same session: nothing said again
  expect((await start($, "compact")).additionalContext ?? []).toEqual([]);
});

for (const [why, s, cwd] of [
  ["no open note", {}, "/shop"],
  ["outside a repo", { notes: NOTES }, "/elsewhere"],
  ["no treefy installed", { notes: NOTES, none: true }, "/shop"],
] as const) {
  test(`at a session's start, ${why}: nothing is said`, async ($, on) => {
    shop(on, { ...s });
    expect((await start($, "startup", cwd)).additionalContext ?? []).toEqual(
      []
    );
  });
}
