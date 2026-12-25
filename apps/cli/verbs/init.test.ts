import { execFileSync, spawnSync } from "node:child_process";
import {
  existsSync,
  readdirSync,
  readFileSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { basename, delimiter, join } from "node:path";

import * as fx from "@treefy/core/test/fixture";
import { t } from "@treefy/core/test/shape";
import { STORE } from "@treefy/local/shared/notes";
import { describe, expect, test } from "vitest";

import { CLI } from "../shared/fixture";
import { run } from "../shared/workspace";

/** What a fake claude prints for claude plugin list --json: the treefy plugin installed, on or off. */
const listed = (enabled: boolean) =>
  JSON.stringify([
    { id: "other@shop", enabled: true },
    { id: "treefy@treefy", enabled },
  ]);

/**
 * The environment the CLI runs in: a PATH that finds bun and git, and a claude only when one is given, a fake that answers
 * claude plugin list --json; the machine's own claude never runs.
 */
const env = (claude?: string) => {
  const bin = fx.scratch();
  for (const tool of ["bun", "git"]) {
    symlinkSync(
      execFileSync("sh", ["-c", `command -v ${tool}`], {
        encoding: "utf-8",
      }).trim(),
      join(bin, tool)
    );
  }
  if (claude !== undefined) {
    writeFileSync(
      join(bin, "claude"),
      `#!/bin/sh\n[ "$*" = "plugin list --json" ] || exit 2\necho '${claude}'\n`,
      { mode: 0o755 }
    );
  }
  const rest = (process.env.PATH ?? "")
    .split(delimiter)
    .filter((d) => d && !existsSync(join(d, "claude")));
  return { ...process.env, PATH: [bin, ...rest].join(delimiter) };
};

/** Runs treefy init in a folder, in an environment: its exit code, and what it prints, errors included. */
const init = (cwd: string, environment: NodeJS.ProcessEnv) => {
  const done = spawnSync("bun", [CLI, "init"], {
    cwd,
    encoding: "utf-8",
    env: environment,
  });
  return [done.status, done.stdout + done.stderr] as const;
};

const ON =
  "The treefy plugin is on in Claude Code: its guard has agents write tree docs and the store through treefy's verbs.\n";
const OFF =
  "The treefy plugin isn't on in Claude Code, and its guard has agents write tree docs and the store through treefy's verbs: add it with claude plugin install treefy --marketplace Ouzx/treefy, or turn it on with claude plugin enable treefy@treefy.\n";
const NONE =
  "Claude Code wasn't found (no claude command), so whether its treefy plugin is on wasn't checked: the plugin's guard has agents write tree docs and the store through treefy's verbs.\n";

const UNREAD =
  "What claude plugin list said couldn't be read, so whether the treefy plugin is on in Claude Code wasn't checked: its guard has agents write tree docs and the store through treefy's verbs.\n";

const NEXT = t(
  'Next, each flow a tree doc of its own: treefy doc add docs/<flow>.md <title>, its tree on stdin; then link it from the root: treefy node add docs/index.md# "<what the flow is> → [[docs/<flow>]]".',
  ""
);

const read = (dir: string, path: string) =>
  readFileSync(`${dir}/${path}`, "utf-8");

describe("treefy init", () => {
  test("in a repo with no tree doc, it writes the root tree linking a first flow, Overview, whose node's section names the README; makes the store; says what it wrote, what's next and that the plugin is on", () => {
    const dir = fx.repo({
      "README.md": "# Shop\n\nA made-up shop.\n",
      "src/cart.ts": "export const total = 0\n",
      "notes.md": "# Notes\n\nWords, no tree.\n",
    });
    const name = basename(dir);
    expect(init(dir, env(listed(true)))).toEqual([
      0,
      `Wrote docs/index.md, the root tree, and docs/overview.md, its first flow; made the store, ${dir}/.git/treefy.\n${NEXT}${ON}`,
    ]);
    expect(read(dir, "docs/index.md")).toBe(
      t(
        `# ${name}`,
        "",
        "```tree",
        name,
        "└── Overview → [[docs/overview]]",
        "```",
        ""
      )
    );
    expect(read(dir, "docs/overview.md")).toBe(
      t(
        "# Overview",
        "",
        "```tree",
        name,
        "└── What it does",
        "```",
        "",
        "## What it does",
        "",
        "As ./README.md says.",
        ""
      )
    );
    // The store made, stamped with its format's version
    expect(readFileSync(`${dir}/.git/treefy/version`, "utf-8")).toBe(
      `${STORE}\n`
    );
    expect(run(["docs", "README.md"], dir)[1]).toMatch(
      /^docs\/overview\.md: Overview\n- What it does \(\.\/README\.md\)/
    );
  });

  test("with no README, the first flow's node names nothing; run from a subfolder, the plugin installed but off", () => {
    const dir = fx.repo({ "src/cart.ts": "export const total = 0\n" });
    expect(init(`${dir}/src`, env(listed(false)))[1]).toMatch(
      new RegExp(`^Wrote docs/index\\.md.*\\n.*\\n${OFF}$`)
    );
    expect(read(dir, "docs/overview.md")).toBe(
      t(
        "# Overview",
        "",
        "```tree",
        basename(dir),
        "└── What it does",
        "```",
        ""
      )
    );
    expect(init(dir, env("[]"))[1]).toMatch(new RegExp(`\\n${OFF}$`));
  });

  test("a claude that answers with more than its list still leaves the docs written and what's next said", () => {
    const dir = fx.repo({ "README.md": "# Shop\n" });
    expect(init(dir, env("A new version is out\n[]"))).toEqual([
      0,
      `Wrote docs/index.md, the root tree, and docs/overview.md, its first flow; made the store, ${dir}/.git/treefy.\n${NEXT}${UNREAD}`,
    ]);
  });

  test("in a linked worktree the root tree is named after the repo, its main checkout's folder, not after the worktree's", () => {
    const dir = fx.repo({ "README.md": "# Shop\n" });
    const tree = `${fx.scratch()}/wt-shop-docs`;
    fx.git(dir, "worktree", "add", "-q", "-b", "wt/docs", tree);
    expect(init(tree, env(listed(true)))[0]).toBe(0);
    const name = basename(dir);
    expect(read(tree, "docs/index.md")).toBe(
      t(
        `# ${name}`,
        "",
        "```tree",
        name,
        "└── Overview → [[docs/overview]]",
        "```",
        ""
      )
    );
    expect(read(tree, "docs/overview.md")).toContain(`\n${name}\n└── `);
  });

  test("in a repo that has a tree doc, it writes nothing and says how many and the root; with no claude, that it wasn't found", () => {
    const doc = t("# Jobs", "", "```tree", "Jobs", "└── send it", "```", "");
    const dir = fx.repo({ "docs/index.md": doc, "docs/job.md": doc });
    expect(init(dir, env())).toEqual([
      0,
      `Nothing written: the repo has 2 tree docs, the root docs/index.md.\n${NONE}`,
    ]);
    const one = fx.repo({ "docs/job.md": doc });
    expect(init(one, env(listed(true)))).toEqual([
      0,
      `Nothing written: the repo has 1 tree doc, and no root tree (docs/index.md or index.md).\n${ON}`,
    ]);
    expect(existsSync(`${one}/.git/treefy`)).toBe(false);
    expect(existsSync(`${one}/docs/index.md`)).toBe(false);
  });

  test("a docs/index.md or docs/overview.md there already, not a tree doc, is never written over: nothing is written", () => {
    for (const path of ["docs/index.md", "docs/overview.md"]) {
      const dir = fx.repo({ [path]: "# Docs\n\nWords, no tree.\n" });
      expect(init(dir, env(listed(true)))).toEqual([
        1,
        `treefy: ${path} is there already and isn't a tree doc: nothing written\n`,
      ]);
      expect(read(dir, path)).toBe("# Docs\n\nWords, no tree.\n");
      expect(fx.git(dir, "status", "--porcelain")).toBe("");
      expect(existsSync(`${dir}/.git/treefy`)).toBe(false);
    }
  });

  test("a docs folder the repo holds as a link out of it is outside the repo by its real path: nothing written there", () => {
    const out = fx.scratch();
    const dir = fx.repo({ "README.md": "# Shop\n" });
    symlinkSync(out, join(dir, "docs"));
    expect(init(dir, env(listed(true)))).toEqual([
      1,
      `treefy: docs/index.md is outside the repo at ${dir}: nothing written\n`,
    ]);
    expect(readdirSync(out)).toEqual([]);
  });
});
