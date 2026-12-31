import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync, symlinkSync } from "node:fs";
import { join } from "node:path";

import * as fx from "@treefy/core/test/fixture";
import { t } from "@treefy/core/test/shape";
import { io } from "@treefy/local/shared/io";
import { describe, expect, test, vi } from "vitest";

import { CLI, treefy } from "../shared/fixture";
import { data, say, workspace } from "../shared/workspace";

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
        "<details>",
        "<summary>1 flow: Uploads</summary>",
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
        "</details>",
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

  test("flows past half a PR body's room continue in comments (ADR-128): --body names them, --comments <folder> writes each and prints its path", () => {
    const dir = fx.repo({ "src/job.ts": job });
    // Two flows of some 24,000 characters each: the body holds one
    const long = (name: string) =>
      `# ${name}\n\n\`\`\`text\n${name}\n${Array.from({ length: 900 }, (_, i) => `├── step ${i} of the flow`).join("\n")}\n└── the end\n\`\`\`\n`;
    fx.branch(dir, "wt/big", {
      "docs/a.md": long("A"),
      "docs/b.md": long("B"),
    });
    const body = treefy(["review", "--body", "wt/big"], dir);
    expect(body).toContain(
      "## Flow\n\n_The flows of `docs/b.md` are in the comments below, each headed Flow, continued: a PR body holds at most 65,536 characters._\n\n<details>\n<summary>1 flow: A</summary>\n\n### docs/a.md: A (added)"
    );
    expect(body).not.toContain("### docs/b.md");
    const out = fx.scratch();
    expect(treefy(["review", "--comments", out, "wt/big"], dir)).toBe(
      `${out}/flow-1.md\n`
    );
    const comment = readFileSync(`${out}/flow-1.md`, "utf-8");
    expect(comment).toMatch(
      /^## Flow, continued \(1\/1\)\n\n### docs\/b\.md: B \(added\)\n/
    );
    // None when the body holds them all
    fx.branch(dir, "wt/small", {
      "docs/c.md": "# C\n\n```text\nC\n└── one\n```\n",
    });
    expect(treefy(["review", "--comments", out, "wt/small"], dir)).toBe("");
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
      const run = spawnSync("bun", [`${CLI}`, "check", body], {
        cwd: dir,
        encoding: "utf-8",
      });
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

  test("run by git, from a hook, an alias or rebase --exec, a submodule reads as itself, not as the repo git names", () => {
    const dir = fx.repo({ "a.ts": "a\n" });
    fx.git(
      dir,
      "submodule",
      "add",
      "-q",
      fx.repo({ "src/job.ts": job }),
      "lib"
    );
    fx.git(dir, "commit", "-qm", "lib");
    fx.branch(dir, "wt/send", { "a.ts": "b\n" });
    fx.git(`${dir}/lib`, "checkout", "-qb", "wt/send");
    fx.commit(`${dir}/lib`, { "src/job.ts": SEND });
    const alone = treefy(["review", "wt/send"], dir);
    expect(alone).toContain("- lib/src/job.ts: 1 hunk no node explains");
    // As git sets them where it runs in a worktree: whole paths
    vi.stubEnv("GIT_DIR", `${dir}/.git`);
    vi.stubEnv("GIT_INDEX_FILE", `${dir}/.git/index`);
    try {
      expect(treefy(["review", "wt/send"], dir)).toBe(alone);
    } finally {
      vi.unstubAllEnvs();
    }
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

  test("from a workspace's top, a submodule's worktree by its path, a folder in it, or its name: the review and the check read its branch, as run there", () => {
    const { ws } = workspace();
    for (const word of [
      "./worktrees/wt-lib-send",
      "./worktrees/wt-lib-send/src",
      "wt-lib-send",
    ]) {
      expect(treefy(["review", word], ws)).toMatch(
        /^Review of the branch wt\/send,/
      );
      expect(treefy(["check", "/dev/null", word], ws)).toBe("");
    }
  });
});

test("treefy review says which nodes behind a change are must-read, in words and as data", async () => {
  const doc = t(
    "# Pay",
    "",
    "```tree",
    "Legend: ① must read",
    "Pay",
    "├── ① charge → src/pay.ts",
    "└── log → src/log.ts",
    "```",
    ""
  );
  const dir = fx.repo({
    "docs/pay.md": doc,
    "src/pay.ts": "a\n",
    "src/log.ts": "a\n",
  });
  fx.write(dir, { "src/pay.ts": "b\n", "src/log.ts": "b\n" });
  const said = await say(dir, ["review"]);
  expect(said).toContain("→ docs/pay.md › charge (src/pay.ts), must read\n");
  expect(said).toContain("→ docs/pay.md › log (src/log.ts)\n");
  expect((await data(dir, ["review"])).must).toEqual(["docs/pay.md#charge"]);
});
