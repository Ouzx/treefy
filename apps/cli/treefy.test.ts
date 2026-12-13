import { execFileSync, spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
  symlinkSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join } from "node:path";
import { setTimeout as sleep } from "node:timers/promises";
import { pathToFileURL } from "node:url";

import type { Tour, TourStep } from "@treefy/core";
import * as fx from "@treefy/core/test/fixture";
import { t } from "@treefy/core/test/shape";
import type { Note } from "@treefy/local/app/types";
import { io } from "@treefy/local/shared/io";
import {
  activate,
  doubts,
  notes,
  prereview,
  saveNote,
  savePrereview,
  saveTour,
  tour,
} from "@treefy/local/shared/notes";
import { afterAll, describe, expect, test } from "vitest";

import pkg from "./package.json";

const samples = `${import.meta.dirname}/../../packages/core/test/samples`;

/** Runs the CLI in a folder; gives back what it prints, errors included. */
const treefy = (args: string[], cwd?: string) => {
  const run = spawnSync("bun", [`${import.meta.dirname}/treefy.ts`, ...args], {
    cwd,
    encoding: "utf-8",
  });
  return run.stdout.toString() + run.stderr.toString();
};

/** Writes files into a folder; null deletes one. */
const write = (dir: string, files: Record<string, string | null>) => {
  for (const [name, text] of Object.entries(files)) {
    if (text === null) {
      rmSync(join(dir, name));
    } else {
      mkdirSync(dirname(join(dir, name)), { recursive: true });
      writeFileSync(join(dir, name), text);
    }
  }
  return dir;
};

const made: string[] = [];

afterAll(() => {
  for (const dir of made) {
    rmSync(dir, { recursive: true, force: true });
  }
});
const scratch = (files: Record<string, string>) => {
  const dir = mkdtempSync(join(tmpdir(), "treefy-"));
  made.push(dir);
  return write(dir, files);
};

/** A Git repo: main commits `base`, and the checked-out feature branch commits `head` on top. */
const repo = (
  base: Record<string, string>,
  head: Record<string, string | null>
) => {
  const dir = scratch(base);
  const git = (...args: string[]) =>
    execFileSync(
      "git",
      ["-c", "user.name=t", "-c", "user.email=t@t", ...args],
      { cwd: dir }
    );
  git("init", "-qb", "main");
  git("add", "-A");
  git("commit", "-qm", "base");
  git("checkout", "-qb", "feature");
  write(dir, head);
  git("add", "-A");
  git("commit", "-qm", "head");
  return dir;
};

test("treefy --version prints the CLI's version, the one its package.json holds", () => {
  const { version } = JSON.parse(
    readFileSync(`${import.meta.dirname}/package.json`, "utf-8")
  );
  expect(version).toMatch(/^\d+\.\d+\.\d+$/);
  expect(treefy(["--version"])).toBe(`${version}\n`);
});

test("treefy diff marks the lines that changed between two versions of a flow", () => {
  expect(
    treefy(["diff", `${samples}/flow.before.txt`, `${samples}/flow.txt`])
  ).toBe(readFileSync(`${samples}/flow.diff.md`, "utf-8"));
});

test("in Markdown docs, treefy diff compares the trees that changed, one diff block each", () => {
  const dir = scratch({
    "before.md": t(
      "# Backups",
      "",
      "How a backup runs.",
      "",
      "```text",
      "Upload job",
      "├── 1. success → mark files copied",
      "└── 2. failed → alert",
      "```",
      "",
      "```ts",
      "const retries = 3",
      "```",
      "",
      "```text",
      "Nightly run",
      "└── retry while W is open",
      "```",
      ""
    ),
    "after.md": t(
      "# Backups",
      "",
      "How a backup runs, and what a failure sends.",
      "",
      "```text",
      "Upload job",
      "├── 1. success → mark files copied",
      "└── 2. failed → alert",
      "    └── nothing sent → slots handed back",
      "```",
      "",
      "```text",
      "Restore check",
      "└── a stale volume → back up now",
      "```",
      "",
      "```ts",
      "const retries = 5",
      "```",
      "",
      "```text",
      "Nightly run",
      "└── retry while W is open",
      "```",
      ""
    ),
  });
  expect(treefy(["diff", `${dir}/before.md`, `${dir}/after.md`])).toBe(
    t(
      "```diff",
      " Upload job",
      " ├── 1. success → mark files copied",
      " └── 2. failed → alert",
      "+    └── nothing sent → slots handed back",
      "```",
      "",
      "```diff",
      "+Restore check",
      "+└── a stale volume → back up now",
      "```",
      ""
    )
  );
  expect(treefy(["diff", `${dir}/after.md`, `${dir}/after.md`])).toBe("");
});

test("treefy diff reads a doc's base version from Git as <rev>:<path>", () => {
  const dir = repo(
    {
      "docs/flow.md": t(
        "# Flow",
        "",
        "```text",
        "Upload job",
        "└── 2. failed → alert",
        "```",
        ""
      ),
    },
    {
      "docs/flow.md": t(
        "# Flow",
        "",
        "```text",
        "Upload job",
        "└── 2. failed → alert",
        "    └── nothing sent → slots handed back",
        "```",
        ""
      ),
    }
  );
  expect(treefy(["diff", "main:docs/flow.md", "docs/flow.md"], dir)).toBe(
    t(
      "```diff",
      " Upload job",
      " └── 2. failed → alert",
      "+    └── nothing sent → slots handed back",
      "```",
      ""
    )
  );
});

test("treefy files lists the changed files as a tree with lines added and removed, each linked to its first hunk", () => {
  const ten = Array.from({ length: 10 }, (_, i) => `line ${i + 1}\n`).join("");
  const dir = repo(
    { "README.md": "treefy\n", "src/job.ts": ten, "src/old.ts": "a\nb\n" },
    {
      "README.md": "treefy\nPlain-text trees.\n",
      "src/job.ts": ten
        .replace("line 3", "line three")
        .replace("line 9", "line nine"),
      "src/old.ts": null,
      "cli/treefy.ts": "one\ntwo\nthree\n",
      "docs/how it works.md": "a doc\n",
      "docs/logo.png": "\0PNG",
    }
  );
  // GitHub anchors a file's diff at diff-<sha256 of its path>, and a line at R<new line> or L<old line>
  const link = (path: string, line = "") =>
    `<a href="https://github.com/o/r/pull/1/files#diff-${createHash("sha256").update(path).digest("hex")}${line}">`;
  expect(
    treefy(["files", "main", "https://github.com/o/r/pull/1/files"], dir)
  ).toBe(
    t(
      "<pre>",
      "Changed files ... +7 −4",
      `├── ${link("README.md", "R2")}README.md</a> ... +1 −0`,
      "├── cli",
      `│   └── ${link("cli/treefy.ts", "R1")}treefy.ts</a> ... +3 −0`,
      "├── docs",
      `│   ├── ${link("docs/how it works.md", "R1")}how it works.md</a> ... +1 −0`,
      `│   └── ${link("docs/logo.png")}logo.png</a> .......... binary`,
      "└── src",
      `    ├── ${link("src/job.ts", "R3")}job.ts</a> ... +2 −2`,
      `    └── ${link("src/old.ts", "L1")}old.ts</a> ... +0 −2`,
      "</pre>",
      ""
    )
  );
});

test('given a PR body, treefy files writes the tree under its "## Changed files" heading, above the closing lines', () => {
  const dir = repo({ "job.ts": "a\n" }, { "job.ts": "b\n" });
  const body = `${scratch({ "body.md": t("Summary.", "", "## Changed files", "", "Closes #12", "") })}/body.md`;
  expect(
    treefy(["files", "main", "https://github.com/o/r/pull/1/files", body], dir)
  ).toBe("");
  const link = `<a href="https://github.com/o/r/pull/1/files#diff-${createHash("sha256").update("job.ts").digest("hex")}R1">`;
  expect(readFileSync(body, "utf-8")).toBe(
    t(
      "Summary.",
      "",
      "## Changed files",
      "",
      "<pre>",
      "Changed files ... +1 −1",
      `└── ${link}job.ts</a> ... +1 −1`,
      "</pre>",
      "",
      "Closes #12",
      ""
    )
  );
  writeFileSync(body, "Summary.\n");
  expect(
    treefy(["files", "main", "https://github.com/o/r/pull/1/files", body], dir)
  ).toContain(`${body} has no "## Changed files" heading`);
});

test("treefy files links a file whose name holds $& or a quote, and escapes the link", () => {
  const dir = repo({ 'x$&y".ts': "a\n" }, { 'x$&y".ts': "b\n" });
  const anchor = `diff-${createHash("sha256").update('x$&y".ts').digest("hex")}R1`;
  expect(
    treefy(
      ["files", "main", 'https://github.com/o/r/pull/1/files?w="1"&x'],
      dir
    )
  ).toContain(
    `└── <a href="https://github.com/o/r/pull/1/files?w=&quot;1&quot;&amp;x#${anchor}">x$&amp;y&quot;.ts</a> ... +1 −1`
  );
});

test("treefy diff pairs changed trees by their root line, and leaves out examples in longer fences", () => {
  const upload = ["```text", "Upload job", "└── 2. failed → alert"];
  const example = (leaf: string) => [
    "````markdown",
    "```text",
    "Example",
    `└── ${leaf}`,
    "```",
    "````",
  ];
  const nightly = [
    "```text",
    "Nightly run",
    "└── retry while W is open",
    "```",
  ];
  const dir = scratch({
    "before.md": t(...upload, "```", "", ...example("one"), "", ...nightly, ""),
    "after.md": t(
      "```text",
      "Restore check",
      "└── a stale volume → back up now",
      "```",
      "",
      ...upload,
      "    └── nothing sent → slots handed back",
      "```",
      "",
      ...example("two"),
      "",
      ...nightly,
      ""
    ),
  });
  expect(treefy(["diff", `${dir}/before.md`, `${dir}/after.md`])).toBe(
    t(
      "```diff",
      "+Restore check",
      "+└── a stale volume → back up now",
      "```",
      "",
      "```diff",
      " Upload job",
      " └── 2. failed → alert",
      "+    └── nothing sent → slots handed back",
      "```",
      ""
    )
  );
});

test("treefy diff reads CRLF docs, and trees in fences indented under a list item", () => {
  const doc = (...leaf: string[]) =>
    t(
      "1. The flow:",
      "   ```text",
      "   Legend: ① first",
      "   Upload job",
      "   └── 2. failed → alert",
      ...leaf,
      "   ```",
      ""
    ).replaceAll("\n", "\r\n");
  const dir = scratch({
    "before.md": doc(),
    "after.md": doc("       └── nothing sent"),
  });
  expect(treefy(["diff", `${dir}/before.md`, `${dir}/after.md`])).toBe(
    t(
      "```diff",
      " Legend: ① first",
      " Upload job",
      " └── 2. failed → alert",
      "+    └── nothing sent",
      "```",
      ""
    )
  );
  expect(treefy(["diff", `${dir}/after.md`, `${dir}/after.md`])).toBe("");
});

test("treefy docs lists the tree docs here; given files, the ones whose nodes name them, with those nodes", () => {
  const dir = fx.repo({
    "src/job.ts":
      "export function send(batch: string[]) {\n  return batch.length\n}\n",
    "src/retry.ts": "export const again = 3\n",
    "docs/job.md": t(
      "# Uploads",
      "",
      "```text",
      "Upload job (src/job.ts)",
      "├── pick the batch",
      "│     the oldest first, by src/job.ts:2",
      "└── send it → job.ts#send",
      "```",
      "",
      "## send it",
      "",
      "A failure retries by `../src/retry.ts#again`.",
      ""
    ),
    "docs/notes.md": t(
      "# Notes",
      "",
      "Words come first, so this is no tree doc.",
      "",
      "```text",
      "Upload job",
      "└── send it → src/job.ts#send",
      "```",
      ""
    ),
    "docs/restore.md": t(
      "# Restores",
      "",
      "```text",
      "Restore check",
      "└── a stale volume → back up now (/src/retry.ts)",
      "```",
      ""
    ),
  });
  expect(treefy(["docs"], dir)).toBe(
    t("docs/job.md: Uploads", "docs/restore.md: Restores", "")
  );
  expect(treefy(["docs", "src/job.ts"], dir)).toBe(
    t(
      "docs/job.md: Uploads",
      "- Upload job (src/job.ts)",
      "- pick the batch (src/job.ts:2)",
      "- send it (job.ts#send)",
      ""
    )
  );
  // Paths from the folder it runs in; a reference names a file from the repo's top, the doc's folder, or as the one file whose path ends with it
  expect(treefy(["docs", "retry.ts"], `${dir}/src`)).toBe(
    t(
      "docs/job.md: Uploads",
      "- send it (../src/retry.ts#again)",
      "docs/restore.md: Restores",
      "- a stale volume (/src/retry.ts)",
      ""
    )
  );
  expect(treefy(["docs", "src/other.ts"], dir)).toBe("");
});

test("treefy docs <file> says which of the nodes that name it are must-read", () => {
  const dir = fx.repo({
    "src/pay.ts": "export function charge() {}\n",
    "docs/pay.md": t(
      "# Pay",
      "",
      "```tree",
      "Legend: ① must read",
      "Pay",
      "└── charge the card ① → src/pay.ts#charge",
      "```",
      ""
    ),
  });
  expect(treefy(["docs", "src/pay.ts"], dir)).toBe(
    "docs/pay.md: Pay\n- charge the card (src/pay.ts#charge), must read\n"
  );
});

describe("treefy review", () => {
  const job =
    "export function send(batch: string[]) {\n  return batch.length\n}\n";
  const doc = (tail = "") =>
    `# Uploads\n\n\`\`\`text\nUpload job (src/job.ts)\n└── send it → src/job.ts#send\n\`\`\`\n${tail}`;
  const SEND = job.replace("batch.length", "batch.length > 0");

  test("an untracked file it didn't read says why, in the code's list", () => {
    const dir = fx.repo({ "src/job.ts": job, "docs/job.md": doc() });
    writeFileSync(join(dir, "dump.txt"), "x".repeat(1_100_000));
    expect(treefy(["review"], dir)).toContain("not read: over 1 MB");
  });

  test("prints the flows a branch changes, their sections, the flags and the code with its links", () => {
    const dir = fx.repo({ "src/job.ts": job, "docs/job.md": doc() });
    fx.branch(dir, "wt/send", {
      "src/job.ts": SEND,
      "src/other.ts": "x\n",
      "docs/job.md": doc("\n## send it\n\nOne upload.\n"),
    });
    expect(treefy(["review", "wt/send"], dir)).toBe(
      t(
        `Review of the branch wt/send, since ${fx.git(dir, "rev-parse", "--short", "main").trim()}`,
        "",
        "## docs/job.md: Uploads (modified)",
        "",
        "```diff",
        " Upload job (src/job.ts)",
        " └── send it → src/job.ts#send",
        "```",
        "",
        "#### send it (added)",
        "",
        "```diff",
        "+One upload.",
        "```",
        "",
        "## Flags",
        "",
        "- src/other.ts: 1 hunk no node explains",
        "",
        "## Code",
        "",
        "- src/job.ts (modified)",
        "  - @@ -1,3 +1,3 @@ → docs/job.md › send it (src/job.ts#send)",
        "- src/other.ts (added)",
        "  - @@ -0,0 +1 @@",
        ""
      )
    );
  });

  test("--body prints a PR body: the flows under ## Flow, the flags to answer, and the heading treefy files writes under", () => {
    const dir = fx.repo({
      "src/job.ts": job,
      "docs/job.md": doc(),
      "README.md": "treefy\n",
    });
    fx.branch(dir, "wt/send", {
      "src/job.ts": SEND,
      "src/other.ts": "x\n",
      "docs/job.md": doc("\n## send it\n\nOne upload.\n"),
    });
    expect(treefy(["review", "wt/send", "--body"], dir)).toBe(
      t(
        "## Flow",
        "",
        "### docs/job.md: Uploads (modified)",
        "",
        "```diff",
        " Upload job (src/job.ts)",
        " └── send it → src/job.ts#send",
        "```",
        "",
        "#### send it (added)",
        "",
        "```diff",
        "+One upload.",
        "```",
        "",
        "## Flags",
        "",
        "- src/other.ts: 1 hunk no node explains",
        "",
        "## Changed files",
        ""
      )
    );
    // A change that touches no flow has no ## Flow
    fx.branch(dir, "typo", { "README.md": "treefy, fixed\n" });
    expect(treefy(["review", "typo", "--body"], dir)).toBe(
      t("## Flags", "", "None.", "", "## Changed files", "")
    );
  });

  test("treefy check passes a PR body that answers every flag of the branch here, and fails naming each one it leaves unanswered", () => {
    const dir = fx.repo({ "src/job.ts": job, "docs/job.md": doc() });
    fx.branch(dir, "wt/send", {
      "src/job.ts": SEND,
      "src/more.ts": "y\n",
      "src/other.ts": "x\n",
    });
    fx.git(dir, "checkout", "-q", "wt/send");
    const body = `${fx.scratch()}/body.md`;
    const check = (...flags: string[]) => {
      writeFileSync(
        body,
        t(
          "Sends only full batches.",
          "",
          "## Flags",
          "",
          ...flags,
          "",
          "## Changed files",
          ""
        )
      );
      const run = spawnSync(
        "bun",
        [`${import.meta.dirname}/treefy.ts`, "check", body],
        { cwd: dir, encoding: "utf-8" }
      );
      return [run.status, run.stdout.toString() + run.stderr.toString()];
    };
    expect(
      check(
        "- src/more.ts: 1 hunk no node explains → a fixture, not code",
        "- src/other.ts: 1 hunk no node explains →"
      )
    ).toEqual([
      1,
      t(
        `treefy: ${body} leaves these flags unanswered; answer each as "- <flag> → <answer>":`,
        "- src/other.ts: 1 hunk no node explains",
        ""
      ),
    ]);
    expect(
      check(
        "- src/more.ts: 1 hunk no node explains → a fixture, not code",
        "- src/other.ts: 1 hunk no node explains → one too"
      )
    ).toEqual([0, ""]);
  });

  test("treefy check lists 40 flags at most, then how many more, so a folder git should ignore doesn't flood the agent's stop", () => {
    const dir = fx.repo({ "src/job.ts": job, "docs/job.md": doc() });
    for (let i = 0; i < 60; i++) {
      writeFileSync(join(dir, `dump${i}.txt`), `${i}\n`);
    }
    const out = treefy(["check", "/dev/null"], dir);
    expect(out.split("\n").filter((l) => l.startsWith("- dump"))).toHaveLength(
      40
    );
    expect(out).toContain("- …and 20 more");
  });

  test("treefy check <body> <word> checks the body against what the word names: a stacked branch against its own base", () => {
    const dir = fx.repo({ "src/job.ts": job, "docs/job.md": doc() });
    fx.branch(dir, "part1", { "src/one.ts": "1\n" });
    fx.git(dir, "checkout", "-qb", "part2", "part1");
    fx.commit(dir, { "src/two.ts": "2\n" }, "part2");
    const body = `${fx.scratch()}/body.md`;
    writeFileSync(
      body,
      t("## Flags", "", "- src/two.ts: 1 hunk no node explains → a fixture", "")
    );
    // Against main, part1's file is part2's too, and the body leaves it unanswered
    expect(treefy(["check", body], dir)).toBe(
      t(
        `treefy: ${body} leaves these flags unanswered; answer each as "- <flag> → <answer>":`,
        "- src/one.ts: 1 hunk no node explains",
        ""
      )
    );
    expect(treefy(["check", body, "commit:part1..part2"], dir)).toBe("");
    expect(treefy(["check", body, "nope"], dir)).toMatch(/^treefy: .*nope/);
  });

  test("a changed section's diff block is fenced longer than the fences inside it, so they can't close it", () => {
    const dir = fx.repo({
      "src/job.ts": job,
      "docs/job.md": doc("\n## send it\n\n```ts\nsend([])\n```\n"),
    });
    fx.branch(dir, "wt/send", {
      "docs/job.md": doc(
        "\n## send it\n\n```ts\nsend([])\n```\n\nOne upload.\n"
      ),
    });
    expect(treefy(["review", "wt/send"], dir)).toContain(
      t(
        "#### send it (changed)",
        "",
        "````diff",
        " ```ts",
        " send([])",
        " ```",
        "+",
        "+One upload.",
        "````",
        ""
      )
    );
  });

  test("--json prints the review, and what else there is to review here", () => {
    const dir = fx.repo({ "src/job.ts": job, "docs/job.md": doc() });
    fx.write(dir, { "src/job.ts": SEND });
    const out = JSON.parse(treefy(["review", "--json"], dir));
    expect(out.target).toEqual({ kind: "worktree", path: dir });
    expect(out.links).toEqual([
      {
        file: "src/job.ts",
        hunk: 0,
        doc: "docs/job.md",
        node: "0.0",
        ref: "src/job.ts#send",
        by: "symbol",
        lines: { side: "+", first: 1, last: 3 },
      },
    ]);
    expect(out.root).toBe("docs/job.md");
    expect(out.flows.map(({ tree: _, ...f }: { tree: string }) => f)).toEqual([
      { path: "docs/job.md", title: "Uploads", attach: [], variants: [] },
    ]);
  });

  test("a PR body mentions no one: an @ outside code is written @<!-- -->, and check asks for the line as the body holds it", () => {
    const dir = fx.repo({ "src/job.ts": job, "docs/job.md": doc() });
    fx.branch(dir, "wt/at", {
      "docs/job.md": doc()
        .replace("# Uploads", "# Uploads for @alice, with `@backoff`")
        .replace("└── send it", "└── send it, @bob"),
    });
    const body = treefy(["review", "--body", "wt/at"], dir);
    const flag =
      "- docs/job.md › send it, @<!-- -->bob: changed, with no code change behind it";
    expect(body).toContain(
      "### docs/job.md: Uploads for @<!-- -->alice, with `@backoff` (modified)"
    );
    expect(body).toContain(flag);
    expect(
      body
        .split("\n")
        .filter(
          (l) =>
            !/^[ +-]/.test(l) &&
            /@(?!<!-- -->)/.test(l.replaceAll(/`[^`]*`/g, ""))
        )
    ).toEqual([]);
    const file = `${fx.scratch()}/body.md`;
    writeFileSync(file, body);
    fx.git(dir, "checkout", "-q", "wt/at");
    expect(treefy(["check", file], dir)).toContain(`\n${flag}`);
    writeFileSync(file, body.replace(flag, `${flag} → only words`));
    expect(treefy(["check", file], dir)).toBe("");
  });

  test("the CLI reads only regular files: a link to a device reads as no file", async () => {
    const dir = fx.scratch();
    symlinkSync("/dev/zero", `${dir}/zero.ts`);
    expect(await io.read(dir, "zero.ts")).toBeUndefined();
  });

  test("a name that is no branch, worktree or commit is an error", () => {
    expect(treefy(["review", "nope"], fx.repo({ "a.ts": "a\n" }))).toContain(
      "no branch, worktree or commit named nope"
    );
  });

  test("a word names a branch even where a folder has its name; a path to a worktree starts with . or /", () => {
    const dir = fx.repo({ "src/job.ts": job, "docs/job.md": doc() });
    fx.branch(dir, "docs", { "src/job.ts": SEND });
    expect(treefy(["review", "docs"], dir)).toMatch(
      /^Review of the branch docs,/
    );
    fx.git(dir, "worktree", "add", "-q", "-b", "wt/x", `${dir}/wt-x`, "main");
    fx.write(`${dir}/wt-x`, { "src/job.ts": SEND });
    expect(treefy(["review", "./wt-x"], dir).split("\n")[0]).toMatch(
      `Review of the uncommitted changes in ${dir}/wt-x,`
    );
  });
});

describe("treefy link", () => {
  const PAY = t("# Pay", "", "```tree", "Pay", "└── charge it", "```", "");
  const NONE =
    "No repos linked to this project: link one with treefy link <name> <path>.\n";

  test("lists the repos linked to the project here; <name> <path> links one, its path from here or absolute; --remove <name> unlinks it; kept in its store, out of the repo", () => {
    const dir = fx.repo({ "src/a.ts": "export const a = 1\n" });
    const billing = fx.repo({ "docs/pay.md": PAY });
    expect(treefy(["link"], dir)).toBe(NONE);
    expect(treefy(["link", "billing", `../${basename(billing)}`], dir)).toBe(
      `Linked billing → ${billing}: a link whose first folder is billing opens a tree doc there.\n`
    );
    expect(treefy(["link"], `${dir}/src`)).toBe(`billing → ${billing}\n`);
    expect(
      JSON.parse(readFileSync(`${dir}/.git/treefy/linked.json`, "utf-8"))
    ).toEqual({ repos: { billing } });
    expect(treefy(["link", "a/b", billing], dir)).toMatch(
      /^treefy: a name is one folder's name/
    );
    const plain = fx.scratch();
    expect(treefy(["link", "ledger", plain], dir)).toBe(
      `treefy: ${plain} is not a folder in a git repo\n`
    );
    expect(treefy(["link", "ledger"], dir)).toMatch(/^usage: /);
    expect(treefy(["link", "--remove", "billing", "x"], dir)).toMatch(
      /^usage: /
    );
    expect(treefy(["link", "--remove", "billing"], dir)).toBe(
      "Unlinked billing.\n"
    );
    expect(treefy(["link", "--remove", "billing"], dir)).toBe(
      "treefy: no repo linked as billing\n"
    );
    expect(treefy(["link"], dir)).toBe(NONE);
  });

  test("treefy review and treefy check read a link whose first folder names a linked repo there", () => {
    const billing = fx.repo({ "docs/pay.md": PAY });
    const doc = (tail: string) =>
      t(
        "# Uploads",
        "",
        "```text",
        "Upload job (src/job.ts)",
        `└── send it → src/job.ts${tail}`,
        "```",
        ""
      );
    const dir = fx.repo({ "src/job.ts": "x\n", "docs/job.md": doc("") });
    fx.branch(dir, "wt/far", {
      "docs/job.md": doc(" ← see [[billing/docs/pay#charge it]]"),
    });
    const flag =
      "docs/job.md › send it: [[billing/docs/pay#charge it]]: no tree doc billing/docs/pay";
    expect(treefy(["review", "wt/far"], dir)).toContain(`- ${flag}\n`);
    expect(treefy(["check", "/dev/null", "wt/far"], dir)).toContain(
      `- ${flag}\n`
    );
    treefy(["link", "billing", billing], dir);
    expect(treefy(["review", "wt/far"], dir)).not.toContain(flag);
    expect(treefy(["check", "/dev/null", "wt/far"], dir)).not.toContain(
      "billing"
    );
  });

  test("treefy review names each repo the change's links lead into that isn't linked, the docs those links are in, and the command that links it; a folder here, the repo itself or a linked repo never", () => {
    const billing = fx.repo({ "docs/pay.md": PAY });
    const doc = (tail: string) =>
      t(
        "# Uploads",
        "",
        "```text",
        "Upload job (src/job.ts)",
        `└── send it → src/job.ts${tail}`,
        "```",
        ""
      );
    const dir = fx.repo({ "src/job.ts": "x\n", "docs/job.md": doc("") });
    fx.branch(dir, "wt/far", {
      "docs/job.md": doc(
        ` ← see [[billing/docs/pay]], [[billing/docs/gone|gone]], [[ledger/docs/book#Pay]], [[src/gone]] and [[${basename(dir)}/docs/gone]]`
      ),
    });
    const hint = (...repos: string[]) =>
      t(
        "## Repos to link",
        "",
        "These tree docs link into repos not linked to this project, so those links name nothing here. Link each to its folder on this machine, found beside this repo or among its workspace's submodules, never a guessed path; then review again:",
        "",
        ...repos.map(
          (r) => `- ${r}, from docs/job.md: treefy link ${r} <its folder>`
        ),
        "",
        "## Code"
      );
    expect(treefy(["review", "wt/far"], dir)).toContain(
      hint("billing", "ledger")
    );
    treefy(["link", "billing", billing], dir);
    expect(treefy(["review", "wt/far"], dir)).toContain(hint("ledger"));
    // Dismissed in the app, as a repo you don't have, it's named no more
    writeFileSync(
      `${dir}/.git/treefy/linked.json`,
      JSON.stringify({ repos: { billing }, dismissed: ["ledger"] })
    );
    expect(treefy(["review", "wt/far"], dir)).not.toContain("## Repos to link");
  });

  test("treefy review lists no folder of the repo a stale link names: a node renamed in a doc there, a folder at the top of the doc's own repo, not the workspace's", () => {
    const body = (link: string) =>
      t(
        "# Job",
        "",
        "```text",
        "Upload job (src/job.ts)",
        `└── send it → src/job.ts ← see ${link}`,
        "```",
        ""
      );
    const dir = fx.repo({
      "src/job.ts": "x\n",
      "docs/flows/pay.md": PAY,
      "docs/job.md": body("[[flows/pay#charge it]]"),
    });
    fx.branch(dir, "wt/far", {
      "docs/job.md": body("[[flows/pay#Refund money]]"),
    });
    const out = treefy(["review", "wt/far"], dir);
    expect(out).toContain("no Refund money in docs/flows/pay.md");
    expect(out).not.toContain("## Repos to link");
    // A workspace with no scripts folder, its submodule with one
    const lib = fx.repo({
      "scripts/a.ts": "x\n",
      "src/job.ts": "x\n",
      "docs/job.md": body("[[docs/job]]"),
    });
    const ws = fx.repo({ "README.md": "x\n" });
    fx.git(ws, "submodule", "add", "-q", lib, "lib");
    fx.commit(ws, {}, "add lib");
    fx.branch(`${ws}/lib`, "wt/x", {
      "docs/job.md": body("[[scripts/gone]] [[zzz/gone]]"),
    });
    const far = treefy(["review", "wt/x"], ws);
    expect(far).toContain("- zzz, from lib/docs/job.md");
    expect(far).not.toContain("- scripts,");
  });
});

describe("treefy notes and treefy tour", () => {
  const JOB =
    "export function send(batch: string[]) {\n  return batch.length\n}\n";
  const SEND = JOB.replace("batch.length", "batch.length > 0");
  const DOC = t(
    "# Uploads",
    "",
    "```text",
    "Upload job (src/job.ts)",
    "└── send it → src/job.ts#send",
    "```",
    ""
  );
  const ISO = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/;

  /** Runs the CLI in a folder: its exit code, and what it prints, errors included. */
  const run = (args: string[], cwd: string) => {
    const done = spawnSync(
      "bun",
      [`${import.meta.dirname}/treefy.ts`, ...args],
      { cwd, encoding: "utf-8" }
    );
    return [
      done.status,
      done.stdout.toString() + done.stderr.toString(),
    ] as const;
  };

  /**
   * A workspace with a map of its own and a lib submodule; lib has a worktree under worktrees/ on wt/send, which commits a change.
   * The agent works in that worktree; the notes and tours are kept in the workspace's store.
   */
  const workspace = () => {
    const lib = fx.repo({
      "src/job.ts": JOB,
      "scripts/job.ts": "send([])\n",
      "docs/job.md": DOC,
      "docs/index.md": t(
        "# Lib",
        "",
        "```text",
        "Lib",
        "└── jobs → [[docs/job]]",
        "```",
        ""
      ),
    });
    const ws = fx.repo({
      ".gitignore": "worktrees/\n",
      "docs/index.md": t(
        "# Workspace",
        "",
        "```text",
        "Workspace",
        "└── uploads → [[lib/docs/job]]",
        "```",
        ""
      ),
    });
    fx.git(ws, "submodule", "add", "-q", lib, "lib");
    fx.commit(ws, {}, "add lib");
    const wt = `${ws}/worktrees/wt-lib-send`;
    fx.git(`${ws}/lib`, "worktree", "add", "-q", "-b", "wt/send", wt);
    fx.commit(wt, { "src/job.ts": SEND }, "send only a full batch");
    return { ws, wt, store: `${ws}/.git/treefy` };
  };

  const note = (
    id: string,
    session: string,
    minute: number,
    more: Partial<Note> = {}
  ): Note => ({
    id,
    session,
    entry: "branch:wt/send",
    at: {},
    text: `${id}.`,
    created: `2026-11-25T10:${String(minute).padStart(2, "0")}:00.000Z`,
    ...more,
  });

  test("treefy notes prints the open notes of the review session open in treefy app; --session names another, --all every one, --json as JSON, --sessions lists them", () => {
    const { ws, wt, store } = workspace();
    expect(run(["notes"], wt)).toEqual([
      0,
      "No review session yet: leave notes in the treefy app.\n",
    ]);
    const branch = note("n-branch", "s1", 1, {
      at: {
        doc: "lib/docs/job.md",
        node: "send it",
        file: "lib/src/job.ts",
        lines: [1, 3],
      },
      text: "Send only full batches.\n\nAnd say so in the log.\n",
    });
    const tree = note("n-tree", "s1", 2, {
      entry: `worktree:${wt}`,
      at: { file: "lib/src/job.ts", symbol: "send" },
    });
    const done = note("n-done", "s1", 3, {
      resolved: "2026-11-25T11:00:00.000Z",
      reply: "Done.",
    });
    // A question with no change and no place: written straight into the session
    const free = note("n-free", "s1", 4, {
      entry: undefined,
      text: "Why a batch of 50?",
    });
    const old = note("n-old", "s0", 0, { at: { doc: "docs/index.md" } });
    for (const n of [branch, tree, done, free, old]) {
      saveNote(store, n);
    }
    activate(store, "s1");

    const how = `Resolve each once it's done: treefy notes --resolve <id> --reply "<what you did>"`;
    expect(run(["notes"], wt)).toEqual([
      0,
      t(
        `Review session s1, open in the app: 3 open of 4 (${store}/sessions/s1.json)`,
        "",
        "- n-branch on branch:wt/send, at lib/docs/job.md › send it, lib/src/job.ts:1-3",
        "  Send only full batches.",
        "",
        "  And say so in the log.",
        "",
        `- n-tree on worktree:${wt}, at lib/src/job.ts#send`,
        "  n-tree.",
        "",
        "- n-free",
        "  Why a batch of 50?",
        "",
        how,
        ""
      ),
    ]);
    expect(run(["notes", "--session", "s0"], ws)).toEqual([
      0,
      t(
        `Review session s0: 1 open of 1 (${store}/sessions/s0.json)`,
        "",
        "- n-old on branch:wt/send, at docs/index.md",
        "  n-old.",
        "",
        how,
        ""
      ),
    ]);
    // Newest session first, each one's notes oldest first
    expect(
      JSON.parse(run(["notes", "--all", "--json"], ws)[1]).map(
        (n: Note) => n.id
      )
    ).toEqual(["n-branch", "n-tree", "n-free", "n-old"]);
    expect(JSON.parse(run(["notes", "--json"], wt)[1])).toEqual(
      JSON.parse(JSON.stringify([branch, tree, free]))
    );
    expect(run(["notes", "--sessions"], ws)).toEqual([
      0,
      t(
        "- s1, open in the app: 3 open of 4. Send only full batches.",
        "- s0: 1 open of 1. n-old.",
        ""
      ),
    ]);
    expect(run(["notes", "main"], ws)).toEqual([
      1,
      "treefy: too many words: main\n",
    ]);
  });

  test("a note on several places lists each, and the words picked there quoted under it", () => {
    const { wt, store } = workspace();
    saveNote(
      store,
      note("n-many", "s1", 1, {
        at: {
          file: "lib/src/job.ts",
          lines: [1, 2],
          quote:
            "export function send(batch: string[]) {\n  return batch.length",
        },
        refs: [{ doc: "lib/docs/job.md", node: "send it" }, { pr: "pr:7" }],
        text: "Is this the same rule?",
      })
    );
    activate(store, "s1");
    expect(run(["notes"], wt)[1]).toContain(
      t(
        "- n-many on branch:wt/send, at lib/src/job.ts:1-2, lib/docs/job.md › send it, pr:7",
        "  > export function send(batch: string[]) {",
        "  >   return batch.length",
        "  Is this the same rule?",
        ""
      )
    );
  });

  test("a note's disposition follows its id: a must-fix, a question or an FYI", () => {
    const { wt, store } = workspace();
    saveNote(
      store,
      note("n-must", "s1", 1, {
        kind: "must-fix",
        at: { file: "lib/src/job.ts", lines: [2, 2] },
        text: "Keep the guard.",
      })
    );
    saveNote(store, note("n-fyi", "s1", 2, { kind: "fyi", entry: undefined }));
    saveNote(store, note("n-btw", "s1", 3, { kind: "btw", entry: undefined }));
    activate(store, "s1");
    const out = run(["notes"], wt)[1];
    expect(out).toContain(
      "\n- n-must (must-fix) on branch:wt/send, at lib/src/job.ts:2\n  Keep the guard.\n"
    );
    expect(out).toContain("\n- n-fyi (FYI)\n  n-fyi.\n");
    expect(out).toContain("\n- n-btw (BTW)\n  n-btw.\n");
  });

  test("a note's suggestion is printed as a diff of the lines it names", () => {
    const { wt, store } = workspace();
    saveNote(
      store,
      note("n-sug", "s1", 1, {
        at: { file: "lib/src/job.ts", lines: [2, 2] },
        text: "Guard it.",
        suggest: {
          from: "  return batch.length",
          to: "  if (!batch.length) return 0\n  return batch.length",
        },
      })
    );
    activate(store, "s1");
    expect(run(["notes"], wt)[1]).toContain(
      t(
        "- n-sug on branch:wt/send, at lib/src/job.ts:2",
        "  Guard it.",
        "  Suggested for lib/src/job.ts:2:",
        "  ```diff",
        "  -  return batch.length",
        "  +  if (!batch.length) return 0",
        "  +  return batch.length",
        "  ```",
        ""
      )
    );
  });

  test("treefy notes --resolve marks a note resolved now, with the reply; it no longer shows as open", () => {
    const { wt, store } = workspace();
    saveNote(store, note("n-1", "s1", 1));
    saveNote(store, note("n-2", "s1", 2));
    expect(
      run(
        ["notes", "--resolve", "n-1", "--reply", "Made the size a setting."],
        wt
      )
    ).toEqual([0, ""]);
    const [resolved] = notes(store, "s1");
    expect(resolved).toEqual({
      ...note("n-1", "s1", 1),
      resolved: expect.stringMatching(ISO),
      reply: "Made the size a setting.",
    });
    expect(run(["notes"], wt)[1]).toContain("\n- n-2 on branch:wt/send\n");
    expect(run(["notes"], wt)[1]).not.toContain("n-1");
    expect(run(["notes", "--resolve", "nope"], wt)).toEqual([
      1,
      "treefy: no note nope\n",
    ]);
    // A reply left unquoted would be cut short: the words past it are refused
    expect(
      run(["notes", "--resolve", "n-2", "--reply", "made", "it"], wt)
    ).toEqual([1, "treefy: too many words: it\n"]);
    expect(notes(store, "s1")[1]!.resolved).toBeUndefined();
    // A reply may start with a dash
    expect(
      run(["notes", "--resolve", "n-2", "--reply", "-1 was wrong"], wt)
    ).toEqual([0, ""]);
    expect(notes(store, "s1")[1]!.reply).toBe("-1 was wrong");
  });

  test("a doubt's reason may hold a word that looks like an option, and --port must be a number", () => {
    const { wt, store } = workspace();
    fx.commit(wt, { "src/job.ts": "a\nb\nc\n" }, "job");
    expect(
      run(
        ["doubt", "src/job.ts:2", "retry", "--retry", "is", "a", "guess"],
        wt
      )[1]
    ).toMatch(/^Saved the doubt/);
    expect(doubts(store).at(-1)!.why).toBe("retry --retry is a guess");
    expect(
      run(["doubt", "src/job.ts:2", "from a folder"], `${wt}/src`)[1]
    ).toMatch(/^Saved the doubt/);
    expect(run(["app", "--port", "abc"], wt)).toEqual([
      1,
      "treefy: --port abc: a port is a number from 0 to 65535\n",
    ]);
  });

  const TOUR = t(
    "# Send only full batches",
    "",
    "The job sent empty batches; now it doesn't.",
    "",
    "## The job's flow",
    "at: docs/job.md › send it",
    "code: src/job.ts#send",
    "",
    "`send` returns early on an empty batch:",
    "",
    "```markdown",
    "## not a step: a fence holds it",
    "```",
    "",
    "## Where it hangs",
    "at: docs/index.md › uploads",
    "",
    "The workspace's map: a path from the workspace's top is its own, before lib's that ends with it.",
    "",
    "## A line to check",
    "code: src/job.ts:2",
    "",
    "The guard.",
    ""
  );

  test("treefy tour --write checks the tour against the review and saves it; treefy tour prints it back, to edit and write again", () => {
    const { ws, wt, store } = workspace();
    expect(run(["tour"], wt)).toEqual([
      1,
      "treefy: no tour for branch:wt/send: write one with treefy tour --write <tour.md>\n",
    ]);
    const file = `${fx.scratch()}/tour.md`;
    writeFileSync(file, TOUR);
    expect(run(["tour", "--write", file], wt)).toEqual([0, ""]);
    const saved = tour(store, "branch:wt/send");
    expect(saved).toEqual({
      entry: "branch:wt/send",
      title: "Send only full batches",
      intro: "The job sent empty batches; now it doesn't.",
      steps: [
        {
          title: "The job's flow",
          at: {
            doc: "lib/docs/job.md",
            node: "send it",
            file: "lib/src/job.ts",
            symbol: "send",
          },
          text: t(
            "`send` returns early on an empty batch:",
            "",
            "```markdown",
            "## not a step: a fence holds it",
            "```"
          ),
        },
        {
          title: "Where it hangs",
          at: { doc: "docs/index.md", node: "uploads" },
          text: "The workspace's map: a path from the workspace's top is its own, before lib's that ends with it.",
        },
        {
          title: "A line to check",
          at: { file: "lib/src/job.ts", lines: [2, 2] },
          text: "The guard.",
        },
      ],
      written: expect.stringMatching(ISO),
    });

    // Printed with each path from the workspace's top, which reads back the same, here or at the top, where a word names the branch
    const printed = run(["tour"], wt);
    expect(printed).toEqual([
      0,
      TOUR.replace("docs/job.md ›", "lib/docs/job.md ›").replaceAll(
        "code: src/",
        "code: lib/src/"
      ),
    ]);
    writeFileSync(file, printed[1]);
    expect(run(["tour", "wt/send", "--write", file], ws)).toEqual([0, ""]);
    expect({ ...tour(store, "branch:wt/send"), written: "" }).toEqual({
      ...saved!,
      written: "",
    });
  });

  test("treefy tour --write lists every problem and saves nothing: no title, an unknown doc, node or path, an ambiguous path", () => {
    const { wt, store } = workspace();
    const file = `${fx.scratch()}/tour.md`;
    writeFileSync(
      file,
      t(
        "Words before the title.",
        "",
        "# Broken",
        "",
        "## Unknown doc",
        "at: docs/nope.md › send it",
        "",
        "## Unknown node",
        "at: docs/job.md › nope",
        "",
        "## Unknown path",
        "code: src/nope.ts",
        "",
        "## Ambiguous path",
        "code: job.ts",
        "",
        "## Two places",
        "at: docs/job.md › send it",
        "at: docs/job.md › send it",
        "",
        "## Lines backwards",
        "code: src/job.ts:3-1",
        ""
      )
    );
    expect(run(["tour", "--write", file], wt)).toEqual([
      1,
      t(
        "treefy: the tour has problems, so it isn't saved:",
        '- it starts with no "# <title>" line',
        "- step 1 (Unknown doc): at: no tree doc docs/nope.md in the review or the catalog",
        '- step 2 (Unknown node): at: no node "nope" in lib/docs/job.md',
        "- step 3 (Unknown path): code: no file src/nope.ts in the review or at its head",
        "- step 4 (Ambiguous path): code: job.ts could be lib/scripts/job.ts or lib/src/job.ts",
        "- step 5 (Two places): two at: lines",
        "- step 6 (Lines backwards): code: lines run first-last from 1, not 3-1",
        ""
      ),
    ]);
    expect(tour(store, "branch:wt/send")).toBeUndefined();
    writeFileSync(file, "No steps at all.\n");
    expect(run(["tour", "--write", file], wt)[1]).toBe(
      t(
        "treefy: the tour has problems, so it isn't saved:",
        '- it starts with no "# <title>" line',
        '- it has no steps: each starts with a "## <title>" line',
        ""
      )
    );
  });

  test("treefy doubt <file>:<lines> <why> keeps the lines as they read and why; treefy doubt lists the change's; --drop removes one", () => {
    const { wt, store } = workspace();
    expect(run(["doubt"], wt)).toEqual([0, "No doubts in branch:wt/send.\n"]);
    // The words after the place are why, quoted or not
    const said = run(
      [
        "doubt",
        "src/job.ts:2",
        "I",
        "guessed an empty batch is the only bad one",
      ],
      wt
    );
    expect(said).toEqual([
      0,
      expect.stringMatching(/^Saved the doubt \S+\.\n$/),
    ]);
    const [d] = doubts(store);
    expect(d).toEqual({
      id: expect.stringMatching(/^[\w-]+$/),
      file: "src/job.ts",
      line: 2,
      lines: ["  return batch.length > 0"],
      why: "I guessed an empty batch is the only bad one",
      created: expect.stringMatching(ISO),
    });
    expect(said[1]).toContain(d!.id);
    expect(run(["doubt"], wt)).toEqual([
      0,
      t(
        "Doubts in branch:wt/send:",
        `- ${d!.id} lib/src/job.ts:2: I guessed an empty batch is the only bad one`,
        ""
      ),
    ]);
    // Lines the change doesn't add are kept, and it says where they'll show
    expect(run(["doubt", "./src/job.ts:1", "the shape"], wt)[1]).toMatch(
      /^Saved the doubt \S+\. The change doesn't add those lines, so its review shows it once it does\.\n$/
    );
    expect(doubts(store)[1]).toMatchObject({
      line: 1,
      lines: ["export function send(batch: string[]) {"],
    });
    // The PR body carries the ones the change adds, for whoever reviews it on GitHub
    expect(run(["review", "--body"], wt)[1]).toContain(
      t(
        "## Doubts",
        "",
        "- `src/job.ts:2`: I guessed an empty batch is the only bad one",
        "",
        "## Changed files"
      )
    );
    expect(run(["doubt", "--drop", d!.id], wt)).toEqual([
      0,
      `Dropped the doubt ${d!.id}.\n`,
    ]);
    expect(doubts(store).map((x) => x.id)).not.toContain(d!.id);
    expect(run(["doubt", "--drop", "nope"], wt)).toEqual([
      1,
      "treefy: no doubt nope\n",
    ]);
    expect(run(["doubt", "src/nope.ts:1", "why"], wt)).toEqual([
      1,
      "treefy: no file src/nope.ts\n",
    ]);
    expect(run(["doubt", "src/job.ts:2-9", "why"], wt)).toEqual([
      1,
      "treefy: src/job.ts has 3 lines: lines run first-last from 1, not 2-9\n",
    ]);
    expect(run(["doubt", "src/job.ts:2"], wt)).toEqual([
      1,
      "treefy: say where and why: treefy doubt <file>:<first>[-<last>] <why>\n",
    ]);
    expect(run(["doubt", "../x.ts:1", "why"], wt)).toEqual([
      1,
      "treefy: ../x.ts is outside the repo\n",
    ]);
  });

  const PRE = t(
    "# Ready but for the guard",
    "",
    "## ✗ The guard",
    "at: docs/job.md › send it",
    "",
    "A batch of one is still sent.",
    "",
    "## ? The return",
    "code: src/job.ts#send",
    "",
    "Callers read a count.",
    ""
  );

  test("treefy prereview --write saves a pre-review, a tour whose every step judges its place ✓, ? or ✗; treefy prereview prints it back", () => {
    const { wt, store } = workspace();
    expect(run(["prereview"], wt)).toEqual([
      1,
      "treefy: no pre-review for branch:wt/send: write one with treefy prereview --write <prereview.md>\n",
    ]);
    const file = `${fx.scratch()}/pre.md`;
    writeFileSync(file, PRE);
    expect(run(["prereview", "--write", file], wt)).toEqual([0, ""]);
    expect(prereview(store, "branch:wt/send")).toEqual({
      entry: "branch:wt/send",
      title: "Ready but for the guard",
      steps: [
        {
          title: "The guard",
          call: "✗",
          at: { doc: "lib/docs/job.md", node: "send it" },
          text: "A batch of one is still sent.",
        },
        {
          title: "The return",
          call: "?",
          at: { file: "lib/src/job.ts", symbol: "send" },
          text: "Callers read a count.",
        },
      ],
      written: expect.stringMatching(ISO),
    });
    expect(tour(store, "branch:wt/send")).toBeUndefined();
    expect(run(["prereview"], wt)).toEqual([
      0,
      PRE.replace("docs/job.md ›", "lib/docs/job.md ›").replace(
        "code: src/",
        "code: lib/src/"
      ),
    ]);
    writeFileSync(
      file,
      t(
        "# Two faults",
        "",
        "## The guard",
        "at: docs/job.md › send it",
        "",
        "## ✓ All of it",
        "",
        "Fine.",
        ""
      )
    );
    expect(run(["prereview", "--write", file], wt)).toEqual([
      1,
      t(
        "treefy: the pre-review has problems, so it isn't saved:",
        "- step 1 (The guard): no ✓, ? or ✗ before its title",
        "- step 2 (All of it): no at: or code: line for the place it judges",
        ""
      ),
    ]);
  });

  /** gh, faked: a repo's PR for wt/send is what <bin>/<its folder>.json holds, none without it; and treefy ready, run with it from `cwd`. */
  const faked = (cwd: string) => {
    const bin = fx.scratch();
    writeFileSync(
      `${bin}/gh`,
      `#!/bin/sh\n[ "$*" = "pr view wt/send --json baseRefName,body,state" ] && cat "${bin}/$(basename "$(pwd -P)").json" 2>/dev/null || exit 1\n`,
      { mode: 0o755 }
    );
    const ready = (words: string[] = [], at = cwd) => {
      const done = spawnSync(
        "bun",
        [`${import.meta.dirname}/treefy.ts`, "ready", ...words],
        {
          cwd: at,
          encoding: "utf-8",
          env: { ...process.env, PATH: `${bin}:${process.env.PATH}` },
        }
      );
      return [done.status, done.stdout + done.stderr];
    };
    return { bin, ready };
  };

  test("treefy ready lists at once what's left before a change is ready to merge: open flags, its PR body's flows, its tour and pre-review, their ✗ calls and its open notes; a worktree named by its path reads as treefy run in it", () => {
    const { ws, wt, store } = workspace();
    // A script no node names: a flag
    fx.commit(wt, { "scripts/job.ts": "send([1])\n" }, "send one");
    const { bin, ready } = faked(wt);
    const pr = `${bin}/lib.json`;
    const FLAG = "scripts/job.ts: 1 hunk no node explains";
    const flagged = [
      '- 1 open flag: fix what each points at, or answer it in the PR body as "- <flag> → <answer>"',
      `  - ${FLAG}`,
    ];
    const NONE = [
      "- No tour: write one with treefy tour --write <tour.md>",
      "- No pre-review: have a fresh agent write one with treefy prereview --write <prereview.md>",
    ];
    expect(ready()).toEqual([
      1,
      t("Left in branch:wt/send:", ...flagged, ...NONE, ""),
    ]);
    // Named by its path, from lib's own checkout, the worktree reads as treefy run in it: its branch, which has commits of its own;
    // worktree:<path> still names its uncommitted changes, none here
    const PATH = "../worktrees/wt-lib-send";
    expect(ready([PATH], `${ws}/lib`)).toEqual(ready());
    expect(ready([`worktree:${wt}`])).toEqual([
      1,
      t(`Left in worktree:${wt}:`, ...NONE, ""),
    ]);

    const file = `${fx.scratch()}/tour.md`;
    writeFileSync(file, TOUR);
    run(["tour", "--write", file, PATH], `${ws}/lib`);
    writeFileSync(file, PRE);
    run(["prereview", "--write", file], wt);
    saveNote(
      store,
      note("n-open", "s1", 1, { text: "Log the skipped batch.\n\nOnce." })
    );
    saveNote(
      store,
      note("n-done", "s1", 2, { resolved: "2026-11-25T11:00:00.000Z" })
    );
    saveNote(store, note("n-other", "s2", 3, { entry: "branch:main" }));
    const NOTED = [
      '- 1 open note on it: act on each, then treefy notes --resolve <id> --reply "<what you did>"',
      "  - n-open: Log the skipped batch.",
    ];
    expect(ready()).toEqual([
      1,
      t(
        "Left in branch:wt/send:",
        ...flagged,
        "- 1 place the pre-review calls ✗: fix each and pre-review again, or say why in the PR body",
        "  - The guard (lib/docs/job.md › send it)",
        ...NOTED,
        ""
      ),
    ]);

    // A commit after them: both are older than the change, and the old pre-review's calls no longer count
    const before = (x: Tour): Tour => ({
      ...x,
      written: "2000-01-01T00:00:00.000Z",
    });
    saveTour(store, before(tour(store, "branch:wt/send")!));
    savePrereview(store, before(prereview(store, "branch:wt/send")!));
    expect(ready()).toEqual([
      1,
      t(
        "Left in branch:wt/send:",
        ...flagged,
        "- The tour is older than the change's last commit: check it still holds, then write it again with treefy tour --write <tour.md>",
        "- The pre-review is older than the change's last commit: have a fresh agent pre-review it again",
        ...NOTED,
        ""
      ),
    ]);

    // Its PR answers the flag, but its flows are out of date; then the body as treefy review --body writes it now
    const body = run(["review", "--body"], wt)[1].replace(
      `- ${FLAG}`,
      `- ${FLAG} → the script only calls it`
    );
    const opened = (text: string, base = "main") =>
      writeFileSync(
        pr,
        JSON.stringify({ baseRefName: base, body: text, state: "OPEN" })
      );
    opened(body.replace("send it", "send"));
    writeFileSync(file, TOUR);
    run(["tour", "--write", file], wt);
    writeFileSync(
      file,
      t("# Fine", "", "## ✓ The guard", "at: docs/job.md › send it", "")
    );
    run(["prereview", "--write", file], wt);
    run(["notes", "--resolve", "n-open"], wt);
    expect(ready()).toEqual([
      1,
      t(
        "Left in branch:wt/send:",
        "- The PR body's flows are out of date: write it again with treefy review --body, keep the answers that still hold, then gh pr edit",
        ""
      ),
    ]);
    opened(body.replaceAll("\n", "\r\n"));
    const NOTHING = [
      0,
      "Nothing left in branch:wt/send: no open flag, its tour and pre-review current, no open note.\n",
    ];
    expect(ready()).toEqual(NOTHING);
    // One tour and one pre-review cover the branch in every repo of the workspace: written by another repo's agent with no step in lib,
    // they miss lib's part
    const [whole, judged] = [
      tour(store, "branch:wt/send")!,
      prereview(store, "branch:wt/send")!,
    ];
    const map = { doc: "docs/index.md", node: "uploads" };
    saveTour(store, {
      ...whole,
      steps: [{ title: "The map", at: map, text: "" }],
    });
    savePrereview(store, {
      ...judged,
      steps: [{ title: "The map", at: map, text: "", call: "✓" }],
    });
    expect(ready()).toEqual([
      1,
      t(
        "Left in branch:wt/send:",
        "- The tour has no step in lib: one tour covers the whole change, so print it with treefy tour, add steps there, and write it again",
        "- The pre-review has no step in lib: one covers the whole change, so have a fresh agent add its calls there",
        ""
      ),
    ]);
    saveTour(store, whole);
    savePrereview(store, judged);
    // A PR stacked on another branch is read since that branch, as treefy check reads its body: here only the script, no flow. Since
    // origin's, which GitHub compares against: the local one is behind
    fx.git(wt, "branch", "wt/base", "HEAD~2");
    fx.git(wt, "update-ref", "refs/remotes/origin/wt/base", "HEAD~1");
    const answers = t(
      "## Flags",
      "",
      `- ${FLAG} → the script only calls it`,
      ""
    );
    opened(answers, "wt/base");
    expect(ready()).toEqual(NOTHING);
    // Its remedy names the PR's base, so the body it writes is the one ready compares
    fx.git(wt, "branch", "wt/old", "main");
    fx.git(wt, "update-ref", "refs/remotes/origin/wt/old", "main");
    opened(answers, "wt/old");
    expect(ready()[1]).toContain(
      "write it again with treefy review --body commit:origin/wt/old..wt/send, keep"
    );
    opened(answers);
    expect(ready()).toEqual([
      1,
      t(
        "Left in branch:wt/send:",
        "- The PR body's flows are out of date: write it again with treefy review --body, keep the answers that still hold, then gh pr edit",
        ""
      ),
    ]);
    // A closed PR answers nothing
    writeFileSync(pr, JSON.stringify({ body, state: "CLOSED" }));
    expect(ready()).toEqual([1, t("Left in branch:wt/send:", ...flagged, "")]);
  });

  test("treefy ready covers the whole change: every repo its branch is in, each one's flags answered by that repo's own PR, one tour and one pre-review with a step in each", () => {
    const { ws, wt, store } = workspace();
    // app, a second repo of the workspace, on the same branch: a file no node explains
    fx.git(
      ws,
      "submodule",
      "add",
      "-q",
      fx.repo({ "src/app.ts": "run()\n" }),
      "app"
    );
    fx.commit(ws, {}, "add app");
    fx.git(`${ws}/app`, "checkout", "-qb", "wt/send");
    fx.commit(`${ws}/app`, { "src/app.ts": "run(1)\n" }, "run one");
    const { bin, ready } = faked(wt);
    const APP = "src/app.ts: 1 hunk no node explains";
    expect(ready()).toEqual([
      1,
      t(
        "Left in branch:wt/send:",
        '- 1 open flag in app: fix what each points at, or answer it in the PR body as "- <flag> → <answer>"',
        `  - ${APP}`,
        "- No tour: write one with treefy tour --write <tour.md>",
        "- No pre-review: have a fresh agent write one with treefy prereview --write <prereview.md>",
        ""
      ),
    ]);
    // From the workspace's top, by the branch's name: the same change
    expect(ready(["wt/send"], ws)).toEqual(ready());

    // app's own PR answers its flag; a tour and a pre-review with a step in lib only miss app
    writeFileSync(
      `${bin}/app.json`,
      JSON.stringify({
        baseRefName: "main",
        body: `- ${APP} → a call only`,
        state: "OPEN",
      })
    );
    const lib = {
      title: "Send",
      at: { doc: "lib/docs/job.md", node: "send it" },
      text: "",
    };
    const app = { title: "Run", at: { file: "app/src/app.ts" }, text: "" };
    const both = (steps: TourStep[]) => {
      const written = new Date().toISOString();
      saveTour(store, {
        entry: "branch:wt/send",
        title: "Send",
        steps,
        written,
      });
      savePrereview(store, {
        entry: "branch:wt/send",
        title: "Send",
        steps: steps.map((s) => ({ ...s, call: "✓" as const })),
        written,
      });
    };
    both([lib]);
    expect(ready()).toEqual([
      1,
      t(
        "Left in branch:wt/send:",
        "- The tour has no step in app: one tour covers the whole change, so print it with treefy tour, add steps there, and write it again",
        "- The pre-review has no step in app: one covers the whole change, so have a fresh agent add its calls there",
        ""
      ),
    ]);
    both([lib, app]);
    expect(ready()).toEqual([
      0,
      "Nothing left in branch:wt/send: no open flag, its tour and pre-review current, no open note.\n",
    ]);
  });

  test("treefy mcp serves the same verbs over stdio, each on the repo it names: notes, resolve, tour, review and docs", () => {
    const { ws, wt, store } = workspace();
    saveNote(store, note("n-1", "s1", 1, { text: "Say why." }));
    activate(store, "s1");
    const calls: [string, Record<string, unknown>][] = [
      ["notes", { repo: wt }],
      ["resolve", { repo: wt, id: "n-1", reply: "Said why." }],
      ["notes", { repo: ws }],
      ["tour", { repo: wt, markdown: TOUR }],
      ["tour", { repo: wt }],
      ["tour", { repo: wt, markdown: "No title.\n" }],
      ["review", { repo: wt }],
      ["docs", { repo: wt, paths: ["src/job.ts"] }],
      ["docs", { repo: `${wt}/src` }],
      ["nope", { repo: wt }],
      ["notes", {}],
      ["doubt", { repo: wt }],
      ["prereview", { repo: wt, markdown: PRE }],
      ["link", { repo: wt, name: "lib", path: `${ws}/lib` }],
      ["link", { repo: wt }],
    ];
    const lines = [
      {
        jsonrpc: "2.0",
        id: 0,
        method: "initialize",
        params: {
          protocolVersion: "2025-06-18",
          capabilities: {},
          clientInfo: { name: "t", version: "1" },
        },
      },
      { jsonrpc: "2.0", method: "notifications/initialized" },
      { jsonrpc: "2.0", id: 1, method: "tools/list" },
      ...calls.map(([name, args], i) => ({
        jsonrpc: "2.0",
        id: i + 2,
        method: "tools/call",
        params: { name, arguments: args },
      })),
      { jsonrpc: "2.0", id: 99, method: "resources/list" },
    ];
    const done = spawnSync("bun", [`${import.meta.dirname}/treefy.ts`, "mcp"], {
      input: lines.map((l) => JSON.stringify(l)).join("\n"),
      encoding: "utf-8",
    });
    expect(done.stderr).toBe("");
    const out = done.stdout
      .trimEnd()
      .split("\n")
      .map((l) => JSON.parse(l));
    expect(out.map((r) => r.id)).toEqual([
      0,
      1,
      ...calls.map((_, i) => i + 2),
      99,
    ]);
    expect(out[0].result).toEqual({
      protocolVersion: "2025-06-18",
      capabilities: { tools: {} },
      serverInfo: { name: "treefy", version: expect.any(String) },
    });
    expect(out[1].result.tools.map((x: { name: string }) => x.name)).toEqual([
      "notes",
      "resolve",
      "tour",
      "review",
      "docs",
      "doubt",
      "prereview",
      "link",
    ]);
    const text = (i: number) => out[i + 2].result.content[0].text as string;
    const failed = (i: number) => out[i + 2].result.isError === true;
    expect(text(0)).toBe(
      t(
        `Review session s1, open in the app: 1 open of 1 (${store}/sessions/s1.json)`,
        "",
        "- n-1 on branch:wt/send",
        "  Say why.",
        "",
        `Resolve each once it's done: treefy's resolve tool, with the note's id and what you did`,
        ""
      )
    );
    expect(text(1)).toBe("Resolved n-1.");
    expect(notes(store, "s1")[0]).toMatchObject({
      reply: "Said why.",
      resolved: expect.stringMatching(ISO),
    });
    expect(text(2)).toBe(
      `Review session s1, open in the app: 0 open of 1 (${store}/sessions/s1.json)\n\nNo open notes.\n`
    );
    expect(text(3)).toBe("Saved the tour for branch:wt/send.");
    expect(tour(store, "branch:wt/send")?.title).toBe("Send only full batches");
    expect(text(4)).toBe(run(["tour"], wt)[1]);
    expect([failed(5), text(5)]).toEqual([
      true,
      expect.stringMatching(
        /^the tour has problems, so it isn't saved:\n- it starts with no "# <title>" line/
      ),
    ]);
    expect([failed(6), text(6)]).toEqual([false, run(["review"], wt)[1]]);
    expect(text(7)).toBe(run(["docs", "src/job.ts"], wt)[1]);
    expect(text(8)).toBe(run(["docs"], wt)[1]);
    expect([failed(9), text(9)]).toEqual([true, "no tool nope"]);
    expect([failed(10), text(10)]).toEqual([
      true,
      "repo: the absolute path of a folder in a repo",
    ]);
    expect(text(11)).toBe("No doubts in branch:wt/send.\n");
    expect(text(12)).toBe("Saved the pre-review for branch:wt/send.");
    expect(text(13)).toBe(
      `Linked lib → ${ws}/lib: a link whose first folder is lib opens a tree doc there.\n`
    );
    expect(text(14)).toBe(`lib → ${ws}/lib\n`);
    expect(out.at(-1).error.code).toBe(-32_601);
  });
});

test("treefy app prints its address with the run's key once it listens", async () => {
  const { spawn } = await import("node:child_process");
  const { createServer } = await import("node:net");
  const dir = fx.repo({ "src/a.ts": "export const a = 1\n" });
  const config = mkdtempSync(join(tmpdir(), "treefy-config-"));
  // A port nothing listens on
  const port = await new Promise<number>((done) => {
    const s = createServer().listen(0, "127.0.0.1", () => {
      const p = (s.address() as { port: number }).port;
      s.close(() => done(p));
    });
  });
  const server = spawn(
    "bun",
    [
      `${import.meta.dirname}/treefy.ts`,
      "app",
      "--no-open",
      "--port",
      String(port),
    ],
    {
      cwd: dir,
      env: { ...process.env, XDG_CONFIG_HOME: config, XDG_DATA_HOME: config },
    }
  );
  try {
    const url = await new Promise<string>((done, fail) => {
      let out = "";
      server.stdout.on("data", (d: Buffer) => {
        out += d.toString();
        if (out.includes("\n")) {
          done(out.trim());
        }
      });
      server.on("exit", (code) => fail(new Error(`exited ${code}`)));
    });
    // Its address with the run's key, which the API asks for, as the file only you can read holds it
    const key = readFileSync(`${config}/treefy/keys/${port}`, "utf-8");
    expect(url).toBe(`http://127.0.0.1:${port}/?key=${key}`);
    const base = `http://127.0.0.1:${port}/`;
    expect((await fetch(`${base}api/projects`)).status).toBe(401);
    expect(
      await (
        await fetch(`${base}api/projects`, {
          headers: { authorization: `Bearer ${key}` },
        })
      ).json()
    ).toEqual([dir.split("/").at(-1)]);
  } finally {
    server.kill();
    rmSync(config, { recursive: true, force: true });
  }
});

test.skipIf(process.platform !== "linux")(
  "with no Chromium-family browser, treefy app opens the app in the default one through a page only you can read, never the key: a browser's command line is there for others on the machine to read; a snap browser, which can't read a hidden folder, gets the bare address",
  async () => {
    const { spawn } = await import("node:child_process");
    const dir = fx.repo({ "src/a.ts": "export const a = 1\n" });
    // What opens an HTML file: a browser installed as a package, then one installed as a snap
    for (const exec of [
      "/usr/bin/firefox %u",
      "env BAMF_DESKTOP_FILE_HINT=/var/lib/snapd/desktop/applications/firefox_firefox.desktop /snap/bin/firefox %u",
    ]) {
      const config = mkdtempSync(join(tmpdir(), "treefy-config-"));
      mkdirSync(`${config}/applications`);
      writeFileSync(
        `${config}/applications/web.desktop`,
        `[Desktop Entry]\nType=Application\nName=Web\nExec=${exec}\n`
      );
      // The opener, a script that writes down what it was asked to open, and xdg-mime naming the browser
      const bin = mkdtempSync(join(tmpdir(), "treefy-bin-"));
      writeFileSync(
        `${bin}/xdg-open`,
        `#!/bin/sh\nprintf '%s' "$1" > ${bin}/opened\n`,
        { mode: 0o755 }
      );
      writeFileSync(`${bin}/xdg-mime`, "#!/bin/sh\necho web.desktop\n", {
        mode: 0o755,
      });
      const server = spawn(
        "bun",
        [`${import.meta.dirname}/treefy.ts`, "app", "--port", "0"],
        {
          cwd: dir,
          env: {
            ...process.env,
            PATH: `${bin}:${process.env.PATH}`,
            TREEFY_BROWSER: "",
            XDG_CONFIG_HOME: config,
            XDG_DATA_HOME: config,
            XDG_DATA_DIRS: `${config}/none`,
          },
        }
      );
      try {
        const printed = await new Promise<string>((done, fail) => {
          let out = "";
          server.stdout.on("data", (d: Buffer) => {
            out += d.toString();
            if (out.includes("\n")) {
              done(out.trim());
            }
          });
          server.on("exit", (code) => fail(new Error(`exited ${code}`)));
        });
        const was = () =>
          existsSync(`${bin}/opened`) && readFileSync(`${bin}/opened`, "utf-8");
        for (let i = 0; i < 100 && !was(); i++) {
          await new Promise((done) => setTimeout(done, 50));
        }
        const opened = readFileSync(`${bin}/opened`, "utf-8");
        const key = printed.slice(printed.indexOf("=") + 1);
        expect(opened).not.toContain(key);
        if (exec.includes("/snap/")) {
          // The address alone, whose page says to open the printed link
          expect(opened).toBe(printed.slice(0, printed.indexOf("?")));
          continue;
        }
        // A file only you can read, in a folder only you can open, that sends the browser on to the printed address
        const page = `${config}/treefy/keys/${new URL(printed).port}.html`;
        expect(opened).toBe(pathToFileURL(page).href);
        expect(statSync(page).mode & 0o777).toBe(0o600);
        expect(statSync(dirname(page)).mode & 0o777).toBe(0o700);
        expect(readFileSync(page, "utf-8")).toContain(
          `<meta http-equiv="refresh" content="0;url=${printed}">`
        );
      } finally {
        server.kill();
        rmSync(config, { recursive: true, force: true });
        rmSync(bin, { recursive: true, force: true });
      }
    }
  }
);

/** treefy app started in a folder: the process, and the line it prints once it listens (its address with the run's key). */
async function web(cwd: string, args: string[], env: NodeJS.ProcessEnv) {
  const { spawn } = await import("node:child_process");
  const server = spawn(
    "bun",
    [`${import.meta.dirname}/treefy.ts`, "app", ...args],
    {
      cwd,
      env,
    }
  );
  const printed = await new Promise<string>((done, fail) => {
    let out = "";
    server.stdout.on("data", (d: Buffer) => {
      out += d.toString();
      if (out.includes("\n")) {
        done(out.trim());
      }
    });
    server.on("exit", (code) => fail(new Error(`exited ${code}`)));
  });
  return { printed, server };
}

/** A folder of scripts named as a Chromium-family browser and xdg-open are, each writing down the arguments it was started with. */
function browsers() {
  const bin = mkdtempSync(join(tmpdir(), "treefy-bin-"));
  for (const name of ["google-chrome-stable", "xdg-open"]) {
    writeFileSync(
      `${bin}/${name}`,
      `#!/bin/sh\nprintf '%s\\n' "$@" >> ${bin}/opened\n`,
      { mode: 0o755 }
    );
  }
  // The pages opened; the window's profile flags, the same for each (ADR-076), apart in `profiles`
  const lines = () =>
    existsSync(`${bin}/opened`)
      ? readFileSync(`${bin}/opened`, "utf-8").trim().split("\n")
      : [];
  const flag = (l: string) => l.startsWith("--") && !l.startsWith("--app=");
  const profiles = () => lines().filter(flag);
  const opened = async (n = 1) => {
    const read = () => lines().filter((l) => !flag(l));
    for (let i = 0; i < 100 && read().length < n; i++) {
      await sleep(50);
    }
    return read();
  };
  return { bin, opened, profiles };
}

test.skipIf(process.platform !== "linux")(
  "treefy app opens the app in a window of its own when a Chromium-family browser is on the PATH: --app with the opener page, never the key",
  async () => {
    const dir = fx.repo({ "src/a.ts": "export const a = 1\n" });
    const config = mkdtempSync(join(tmpdir(), "treefy-config-"));
    const { bin, opened, profiles } = browsers();
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      XDG_CONFIG_HOME: config,
      XDG_DATA_HOME: config,
    };
    delete env.TREEFY_BROWSER;
    const { printed, server } = await web(dir, ["--port", "0"], env);
    try {
      const page = `${config}/treefy/keys/${new URL(printed).port}.html`;
      expect(await opened()).toEqual([
        `--app=${pathToFileURL(page).href}?app=1`,
      ]);
      // In a profile of treefy's own beside its keys, its folder Default, so its Wayland app id is the one the menu entry names
      expect(profiles()).toEqual([
        `--user-data-dir=${config}/treefy/chrome`,
        "--profile-directory=Default",
        "--no-first-run",
        "--no-default-browser-check",
      ]);
    } finally {
      server.kill();
      rmSync(config, { recursive: true, force: true });
      rmSync(bin, { recursive: true, force: true });
    }
  }
);

test.skipIf(process.platform !== "linux")(
  "a second treefy app on a port treefy app already serves hands its repo to that one, which opens it in a window, and ends",
  async () => {
    const { createServer } = await import("node:net");
    const first = fx.repo({ "src/a.ts": "export const a = 1\n" });
    const second = fx.repo({ "src/b.ts": "export const b = 1\n" });
    const config = mkdtempSync(join(tmpdir(), "treefy-config-"));
    const { bin, opened } = browsers();
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      XDG_CONFIG_HOME: config,
      XDG_DATA_HOME: config,
    };
    delete env.TREEFY_BROWSER;
    const port = await new Promise<number>((done) => {
      const s = createServer().listen(0, "127.0.0.1", () => {
        const p = (s.address() as { port: number }).port;
        s.close(() => done(p));
      });
    });
    const { printed, server } = await web(
      first,
      ["--no-open", "--port", String(port)],
      env
    );
    try {
      const again = spawnSync(
        "bun",
        [`${import.meta.dirname}/treefy.ts`, "app", "--port", String(port)],
        {
          cwd: second,
          encoding: "utf-8",
          env,
          timeout: 20_000,
        }
      );
      // The same address and key: the run already going
      expect([again.status, again.stdout.trim()]).toEqual([0, printed]);
      const key = readFileSync(`${config}/treefy/keys/${port}`, "utf-8");
      const names = await (
        await fetch(`http://127.0.0.1:${port}/api/projects`, {
          headers: { authorization: `Bearer ${key}` },
        })
      ).json();
      const name = second.split("/").at(-1)!;
      expect(names).toEqual([first.split("/").at(-1), name]);
      const page = pathToFileURL(`${config}/treefy/keys/${port}.html`).href;
      expect(await opened()).toEqual([
        `--app=${page}?project=${encodeURIComponent(name)}&app=1`,
      ]);
    } finally {
      server.kill();
      rmSync(config, { recursive: true, force: true });
      rmSync(bin, { recursive: true, force: true });
    }
  }
);

test.skipIf(process.platform !== "linux")(
  "treefy draw hands a tree, from a file or what comes in, to the treefy app serving the port, which shows it on a page of its own; with none, it serves the app itself",
  async () => {
    const { createServer } = await import("node:net");
    const { spawn } = await import("node:child_process");
    const dir = fx.repo({ "src/a.ts": "export const a = 1\n" });
    const config = mkdtempSync(join(tmpdir(), "treefy-config-"));
    const { bin, opened } = browsers();
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      XDG_CONFIG_HOME: config,
      XDG_DATA_HOME: config,
    };
    delete env.TREEFY_BROWSER;
    const free = () =>
      new Promise<number>((done) => {
        const s = createServer().listen(0, "127.0.0.1", () => {
          const p = (s.address() as { port: number }).port;
          s.close(() => done(p));
        });
      });
    const tree = t("```tree Why uploads retry", "Root", "└── a", "```", "");
    const draw = (port: number, args: string[] = [], input = tree) =>
      spawnSync(
        "bun",
        [
          `${import.meta.dirname}/treefy.ts`,
          "draw",
          ...args,
          "--port",
          String(port),
        ],
        { cwd: dir, encoding: "utf-8", env, input, timeout: 20_000 }
      );
    const textOf = async (port: number, printed: string) => {
      const key = readFileSync(`${config}/treefy/keys/${port}`, "utf-8");
      const id = /#draw\?id=([\w-]+)$/.exec(printed)![1]!;
      return (
        (await (
          await fetch(`http://127.0.0.1:${port}/api/draw?id=${id}`, {
            headers: { authorization: `Bearer ${key}` },
          })
        ).json()) as { text: string }
      ).text;
    };
    // No tree in it: nothing starts
    const none = draw(await free(), [], "just words\n");
    expect([none.status, none.stderr.trim()]).toEqual([
      1,
      "treefy: no tree in it: a tree's lines start with ├── or └──, fenced or not",
    ]);
    const port = await free();
    const { printed, server } = await web(
      dir,
      ["--no-open", "--port", String(port)],
      env
    );
    try {
      // One serving the port takes it, shows it, and this one ends, printing where it is
      const handed = draw(port);
      expect(handed.status).toBe(0);
      expect(handed.stdout.trim()).toMatch(
        new RegExp(
          `^${printed.replaceAll(/[.?]/g, "\\$&")}#draw\\?id=[\\w-]{16}$`
        )
      );
      expect(await textOf(port, handed.stdout.trim())).toBe(tree);
      const page = pathToFileURL(`${config}/treefy/keys/${port}.html`).href;
      const id = handed.stdout.trim().split("#draw?id=")[1];
      expect(await opened()).toEqual([`--app=${page}?app=1#draw?id=${id}`]);
      // A file outside any repo too: its trees draw
      const away = mkdtempSync(join(tmpdir(), "treefy-reply-"));
      writeFileSync(`${away}/reply.md`, t("Words", "", tree));
      const file = draw(port, [`${away}/reply.md`], "");
      expect(await textOf(port, file.stdout.trim())).toBe(t("Words", "", tree));
      rmSync(away, { recursive: true, force: true });
    } finally {
      server.kill();
    }
    // None serving it: this one serves the app, shows the tree and stays
    const other = await free();
    const own = spawn(
      "bun",
      [`${import.meta.dirname}/treefy.ts`, "draw", "--port", String(other)],
      { cwd: dir, env }
    );
    try {
      own.stdin.end(tree);
      const line = await new Promise<string>((done, fail) => {
        let out = "";
        own.stdout.on("data", (d: Buffer) => {
          out += d.toString();
          if (out.includes("\n")) {
            done(out.trim());
          }
        });
        own.on("exit", (code) => fail(new Error(`exited ${code}`)));
      });
      expect(await textOf(other, line)).toBe(tree);
      const page = pathToFileURL(`${config}/treefy/keys/${other}.html`).href;
      expect((await opened(3)).at(-1)).toBe(
        `--app=${page}?app=1#draw?id=${line.split("#draw?id=")[1]}`
      );
    } finally {
      own.kill();
      rmSync(config, { recursive: true, force: true });
      rmSync(bin, { recursive: true, force: true });
    }
  }
);

test.skipIf(process.platform !== "linux")(
  "treefy draw given a path, or a lone tree its fence names by a path or as review, opens the app there: a tree doc in Docs, any other file in Files, a change in Review; a name that points at nothing draws the tree",
  async () => {
    const { createServer } = await import("node:net");
    const doc = t(
      "# Uploads",
      "",
      "```tree",
      "Upload job",
      "└── send it",
      "```",
      ""
    );
    const dir = fx.repo({
      "src/a.ts": "export const a = 1\n",
      "docs/up.md": doc,
    });
    fx.branch(dir, "wt/send", { "src/a.ts": "export const a = 2\n" });
    mkdirSync(`${dir}/src/deep`, { recursive: true });
    const config = mkdtempSync(join(tmpdir(), "treefy-config-"));
    const { bin, opened } = browsers();
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      XDG_CONFIG_HOME: config,
      XDG_DATA_HOME: config,
    };
    delete env.TREEFY_BROWSER;
    const port = await new Promise<number>((done) => {
      const s = createServer().listen(0, "127.0.0.1", () => {
        const p = (s.address() as { port: number }).port;
        s.close(() => done(p));
      });
    });
    const draw = (args: string[], input = "", cwd = dir) =>
      spawnSync(
        "bun",
        [
          `${import.meta.dirname}/treefy.ts`,
          "draw",
          ...args,
          "--port",
          String(port),
        ],
        { cwd, encoding: "utf-8", env, input, timeout: 20_000 }
      );
    const { printed, server } = await web(
      dir,
      ["--no-open", "--port", String(port)],
      env
    );
    try {
      const page = pathToFileURL(`${config}/treefy/keys/${port}.html`).href;
      const name = encodeURIComponent(dir.split("/").at(-1)!);
      // A lone tree named by a tree doc's path, from a folder below the repo's top: the doc, in Docs
      const named = draw(
        [],
        t("```tree docs/up.md", "Upload job", "└── send it", "```", ""),
        `${dir}/src/deep`
      );
      expect([named.status, named.stdout.trim()]).toEqual([
        0,
        `${printed}#docs?doc=docs%2Fup.md`,
      ]);
      // A path given: a file that is no tree doc, in Files
      const code = draw(["src/a.ts"]);
      expect(code.stdout.trim()).toBe(`${printed}#files?file=src%2Fa.ts`);
      expect(await opened(2)).toEqual([
        `--app=${page}?project=${name}&app=1#docs?doc=docs%2Fup.md`,
        `--app=${page}?project=${name}&app=1#files?file=src%2Fa.ts`,
      ]);
      // A name that is no file here is a tree's title: the tree draws on a page of its own
      const plain = draw(
        [],
        t("```tree docs/gone.md", "Root", "└── a", "```", "")
      );
      expect(plain.stdout.trim()).toMatch(/#draw\?id=[\w-]{16}$/);
      // A tree named review: the change treefy review reads here, its review in the app; review and a word: that branch's, worktree's or commit's
      const review = (name: string) =>
        draw(
          [],
          t(`\`\`\`tree ${name}`, "Root", "└── a", "```", "")
        ).stdout.trim();
      expect(review("review")).toBe(
        `${printed}#review?entry=${encodeURIComponent(`worktree:${dir}`)}`
      );
      expect(review("review wt/send")).toBe(
        `${printed}#review?entry=branch%3Awt%2Fsend`
      );
      // A diff tree too, named after diff
      expect(
        draw(
          [],
          t("```diff review wt/send", " Root", "+└── a", "```", "")
        ).stdout.trim()
      ).toBe(`${printed}#review?entry=branch%3Awt%2Fsend`);
      expect((await opened(6)).slice(3, 5)).toEqual([
        `--app=${page}?project=${name}&app=1#review?entry=${encodeURIComponent(`worktree:${dir}`)}`,
        `--app=${page}?project=${name}&app=1#review?entry=branch%3Awt%2Fsend`,
      ]);
      // A word that names no change is a title too, and so is Review with a capital: a name as people write one
      expect(review("review nosuch")).toMatch(/#draw\?id=[\w-]{16}$/);
      expect(review("Review wt/send")).toMatch(/#draw\?id=[\w-]{16}$/);
    } finally {
      server.kill();
      rmSync(config, { recursive: true, force: true });
      rmSync(bin, { recursive: true, force: true });
    }
  }
);

describe.runIf(process.platform === "linux")(
  "a treefy app ended by a signal leaves no key files",
  () => {
    test.each(["SIGINT", "SIGTERM", "SIGHUP"] as const)("%s", async (sig) => {
      const config = mkdtempSync(join(tmpdir(), "treefy-config-"));
      const env = {
        ...process.env,
        XDG_CONFIG_HOME: config,
        XDG_DATA_HOME: config,
      };
      const repo = fx.repo({ "src/a.ts": "export const a = 1\n" });
      const { printed, server } = await web(
        repo,
        ["--no-open", "--port", "0"],
        env
      );
      try {
        const port = new URL(printed).port;
        const key = `${config}/treefy/keys/${port}`;
        expect(existsSync(key)).toBe(true);
        const gone = new Promise((done) => server.once("exit", done));
        server.kill(sig);
        await gone;
        expect(existsSync(key)).toBe(false);
        expect(existsSync(`${key}.html`)).toBe(false);
      } finally {
        server.kill();
        rmSync(config, { recursive: true, force: true });
      }
    });
  }
);

describe.runIf(process.platform === "linux")(
  "a treefy app of another version steps aside, so a launch after an update shows the version installed",
  () => {
    const setup = async () => {
      const { createServer } = await import("node:net");
      const config = mkdtempSync(join(tmpdir(), "treefy-config-"));
      const env: NodeJS.ProcessEnv = {
        ...process.env,
        XDG_CONFIG_HOME: config,
        XDG_DATA_HOME: config,
      };
      const port = await new Promise<number>((done) => {
        const s = createServer().listen(0, "127.0.0.1", () => {
          const p = (s.address() as { port: number }).port;
          s.close(() => done(p));
        });
      });
      const version = async (printed: string) => {
        const key = readFileSync(`${config}/treefy/keys/${port}`, "utf-8");
        return (
          (await (
            await fetch(new URL("/api/version", printed), {
              headers: { authorization: `Bearer ${key}` },
            })
          ).json()) as { version: string }
        ).version;
      };
      return { config, env, port, version };
    };

    test("one that can be asked, as from 0.7.0 on, quits when asked, and this one serves", async () => {
      const { spawn } = await import("node:child_process");
      const { config, env, port, version } = await setup();
      const repo = fx.repo({ "src/a.ts": "export const a = 1\n" });
      // A server of another version: the same code, told it is 0.0.1
      const older = `${config}/older.ts`;
      writeFileSync(
        older,
        `import { serve } from ${JSON.stringify(`${import.meta.dirname}/../local/server.ts`)};\n` +
          `const s = await serve({ root: ${JSON.stringify(repo)}, port: ${port}, version: "0.0.1", warm: false });\nconsole.log(s.url);\n`
      );
      const old = spawn("bun", [older], { cwd: repo, env });
      await new Promise((done) => old.stdout.once("data", done));
      const gone = new Promise((done) => old.once("exit", done));
      const { printed, server } = await web(
        repo,
        ["--no-open", "--port", String(port)],
        env
      );
      try {
        await gone;
        expect(await version(printed)).toBe(pkg.version);
      } finally {
        server.kill();
        old.kill();
        rmSync(config, { recursive: true, force: true });
      }
    });

    test("one from before, which can't be asked (0.5.0, 0.6.0), is stopped: the treefy app listening on the port, yours", async () => {
      const { spawn } = await import("node:child_process");
      const { config, env, port, version } = await setup();
      const repo = fx.repo({ "src/a.ts": "export const a = 1\n" });
      // As 0.6.0 answers: its key kept, and no /api/version, as every route but the project list names a project
      mkdirSync(`${config}/treefy/keys`, { recursive: true });
      writeFileSync(`${config}/treefy/keys/${port}`, "old-key");
      const bin = mkdtempSync(join(tmpdir(), "treefy-old-"));
      writeFileSync(
        `${bin}/treefy`,
        `#!/usr/bin/env node\nrequire("node:http").createServer((q, r) => r.writeHead(400).end("project is required")).listen(${port}, "127.0.0.1", () => console.log("up"));\n`,
        { mode: 0o755 }
      );
      const old = spawn(`${bin}/treefy`, ["app", "--port", String(port)]);
      await new Promise((done) => old.stdout.once("data", done));
      const gone = new Promise((done) => old.once("exit", done));
      const { printed, server } = await web(
        repo,
        ["--no-open", "--port", String(port)],
        env
      );
      try {
        await gone;
        expect(await version(printed)).toBe(pkg.version);
      } finally {
        server.kill();
        old.kill();
        rmSync(config, { recursive: true, force: true });
        rmSync(bin, { recursive: true, force: true });
      }
    });

    test("a treefy app that refuses this key (a stale key file, 401) is never stopped: its version is unknown", async () => {
      const { spawn } = await import("node:child_process");
      const { config, env, port } = await setup();
      const repo = fx.repo({ "src/a.ts": "export const a = 1\n" });
      mkdirSync(`${config}/treefy/keys`, { recursive: true });
      writeFileSync(`${config}/treefy/keys/${port}`, "stale-key");
      const bin = mkdtempSync(join(tmpdir(), "treefy-other-config-"));
      writeFileSync(
        `${bin}/treefy`,
        `#!/usr/bin/env node\nrequire("node:http").createServer((q, r) => r.writeHead(401).end()).listen(${port}, "127.0.0.1", () => console.log("up"));\n`,
        { mode: 0o755 }
      );
      const other = spawn(`${bin}/treefy`, ["app", "--port", String(port)]);
      await new Promise((done) => other.stdout.once("data", done));
      try {
        spawnSync(
          "bun",
          [
            `${import.meta.dirname}/treefy.ts`,
            "app",
            "--no-open",
            "--port",
            String(port),
          ],
          { cwd: repo, encoding: "utf-8", env, timeout: 20_000 }
        );
        expect(other.exitCode).toBeNull();
        expect(other.signalCode).toBeNull();
      } finally {
        other.kill();
        rmSync(config, { recursive: true, force: true });
        rmSync(bin, { recursive: true, force: true });
      }
    });

    test("another program on the port is never stopped: it says so, and this one doesn't start", async () => {
      const { spawn } = await import("node:child_process");
      const { config, env, port } = await setup();
      const repo = fx.repo({ "src/a.ts": "export const a = 1\n" });
      mkdirSync(`${config}/treefy/keys`, { recursive: true });
      writeFileSync(`${config}/treefy/keys/${port}`, "old-key");
      const bin = mkdtempSync(join(tmpdir(), "treefy-other-"));
      writeFileSync(
        `${bin}/other`,
        `#!/usr/bin/env node\nrequire("node:http").createServer((q, r) => r.writeHead(400).end()).listen(${port}, "127.0.0.1", () => console.log("up"));\n`,
        { mode: 0o755 }
      );
      const other = spawn(`${bin}/other`, ["app"]);
      await new Promise((done) => other.stdout.once("data", done));
      try {
        const run = spawnSync(
          "bun",
          [
            `${import.meta.dirname}/treefy.ts`,
            "app",
            "--no-open",
            "--port",
            String(port),
          ],
          { cwd: repo, encoding: "utf-8", env, timeout: 20_000 }
        );
        expect(run.stderr).toContain(
          `treefy app of an older version serves port ${port} and couldn't be stopped`
        );
        expect(other.exitCode).toBeNull();
      } finally {
        other.kill();
        rmSync(config, { recursive: true, force: true });
        rmSync(bin, { recursive: true, force: true });
      }
    });
  }
);

test("outside a git repo, treefy app serves the repos connected before; with none, it serves none, and the app asks for one", async () => {
  const away = mkdtempSync(join(tmpdir(), "treefy-away-"));
  const repo = fx.repo({ "src/a.ts": "export const a = 1\n" });
  const config = mkdtempSync(join(tmpdir(), "treefy-config-"));
  const env: NodeJS.ProcessEnv = {
    ...process.env,
    XDG_CONFIG_HOME: config,
    XDG_DATA_HOME: config,
  };
  const projects = async (printed: string) => {
    const key = readFileSync(
      `${config}/treefy/keys/${new URL(printed).port}`,
      "utf-8"
    );
    return (
      await fetch(new URL("/api/projects", printed), {
        headers: { authorization: `Bearer ${key}` },
      })
    ).json();
  };
  const none = await web(away, ["--no-open", "--port", "0"], env);
  try {
    expect(await projects(none.printed)).toEqual([]);
  } finally {
    none.server.kill();
  }
  mkdirSync(`${config}/treefy`, { recursive: true });
  writeFileSync(
    `${config}/treefy/repos.json`,
    JSON.stringify([`${away}/gone`, repo])
  );
  const { printed, server } = await web(
    away,
    ["--no-open", "--port", "0"],
    env
  );
  try {
    const key = readFileSync(
      `${config}/treefy/keys/${new URL(printed).port}`,
      "utf-8"
    );
    const names = await (
      await fetch(new URL("/api/projects", printed), {
        headers: { authorization: `Bearer ${key}` },
      })
    ).json();
    expect(names).toEqual([repo.split("/").at(-1)]);
  } finally {
    server.kill();
    rmSync(config, { recursive: true, force: true });
  }
});

test.skipIf(process.platform !== "linux")(
  "outside a git repo, a second treefy app only shows the running one's app, at the project it had open",
  async () => {
    const { createServer } = await import("node:net");
    const first = fx.repo({ "src/a.ts": "export const a = 1\n" });
    const away = mkdtempSync(join(tmpdir(), "treefy-away-"));
    const config = mkdtempSync(join(tmpdir(), "treefy-config-"));
    const { bin, opened } = browsers();
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      XDG_CONFIG_HOME: config,
      XDG_DATA_HOME: config,
    };
    delete env.TREEFY_BROWSER;
    const port = await new Promise<number>((done) => {
      const s = createServer().listen(0, "127.0.0.1", () => {
        const p = (s.address() as { port: number }).port;
        s.close(() => done(p));
      });
    });
    const { printed, server } = await web(
      first,
      ["--no-open", "--port", String(port)],
      env
    );
    try {
      const again = spawnSync(
        "bun",
        [`${import.meta.dirname}/treefy.ts`, "app", "--port", String(port)],
        { cwd: away, encoding: "utf-8", env, timeout: 20_000 }
      );
      expect([again.status, again.stdout.trim()]).toEqual([0, printed]);
      const page = pathToFileURL(`${config}/treefy/keys/${port}.html`).href;
      expect(await opened()).toEqual([`--app=${page}?app=1`]);
    } finally {
      server.kill();
      rmSync(config, { recursive: true, force: true });
      rmSync(bin, { recursive: true, force: true });
    }
  }
);

test.skipIf(process.platform !== "linux")(
  "treefy app --review opens the app at the change treefy review would read: a branch's own commits, else the uncommitted changes; handed over the same way",
  async () => {
    const { createServer } = await import("node:net");
    const dir = fx.repo({ "src/a.ts": "export const a = 1\n" });
    fx.branch(dir, "topic", { "src/a.ts": "export const a = 2\n" });
    fx.git(dir, "checkout", "-q", "topic");
    const config = mkdtempSync(join(tmpdir(), "treefy-config-"));
    const { bin, opened } = browsers();
    const env: NodeJS.ProcessEnv = {
      ...process.env,
      PATH: `${bin}:${process.env.PATH}`,
      XDG_CONFIG_HOME: config,
      XDG_DATA_HOME: config,
    };
    delete env.TREEFY_BROWSER;
    const port = await new Promise<number>((done) => {
      const s = createServer().listen(0, "127.0.0.1", () => {
        const p = (s.address() as { port: number }).port;
        s.close(() => done(p));
      });
    });
    const name = dir.split("/").at(-1)!;
    const page = pathToFileURL(`${config}/treefy/keys/${port}.html`).href;
    const at = (entry: string) =>
      `--app=${page}?project=${encodeURIComponent(name)}&app=1#review?entry=${encodeURIComponent(entry)}`;
    const { server } = await web(
      dir,
      ["--review", "--port", String(port)],
      env
    );
    try {
      expect(await opened()).toEqual([at("branch:topic")]);
      // Back on main, with nothing of its own but a file changed: the uncommitted changes, through the run already going
      fx.git(dir, "checkout", "-q", "main");
      writeFileSync(`${dir}/src/a.ts`, "export const a = 3\n");
      const again = spawnSync(
        "bun",
        [
          `${import.meta.dirname}/treefy.ts`,
          "app",
          "--review",
          "--port",
          String(port),
        ],
        { cwd: dir, encoding: "utf-8", env, timeout: 20_000 }
      );
      expect(again.status).toBe(0);
      expect(await opened(2)).toEqual([
        at("branch:topic"),
        at(`worktree:${dir}`),
      ]);
    } finally {
      server.kill();
      rmSync(config, { recursive: true, force: true });
      rmSync(bin, { recursive: true, force: true });
    }
  }
);
