import { existsSync, readFileSync } from "node:fs";

import { t } from "@treefy/core/test/shape";
import { expect, test } from "vitest";

import { samples, treefy, scratch, repo } from "../shared/fixture";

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

test("a word that starts with - is a path or a revision, never one of git's options", () => {
  const dir = repo({ "job.ts": "a\n" }, { "job.ts": "b\n" });
  treefy(["diff", `--output=${dir}/out.txt`, `${samples}/flow.txt`], dir);
  expect(existsSync(`${dir}/out.txt`)).toBe(false);
});
