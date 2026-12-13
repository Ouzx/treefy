import { readFileSync, writeFileSync } from "node:fs";
import { basename } from "node:path";

import * as fx from "@treefy/core/test/fixture";
import { t } from "@treefy/core/test/shape";
import { describe, expect, test } from "vitest";

import { treefy } from "../shared/fixture";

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
