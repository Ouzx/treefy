import { spawnSync } from "node:child_process";
import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";

import * as fx from "@treefy/core/test/fixture";
import { expect, test } from "vitest";

import { run } from "../shared/workspace";

const doc = (...lines: string[]) =>
  `# Jobs\n\n\`\`\`tree\nJobs\n${lines.join("\n")}\n\`\`\`\n`;

/** A repo stopped in a merge: `docs/a.md` where each side drew a node last, and `docs/b.md` where both renamed one, each its own way. */
const stopped = () => {
  const dir = fx.repo({
    "docs/a.md": doc("└── send"),
    "docs/b.md": doc("├── log", "└── send"),
    "docs/words.md": "one\n",
  });
  fx.branch(dir, "wt/theirs", {
    "docs/a.md": doc("├── send", "└── retry"),
    "docs/b.md": doc("├── log", "└── send → twice"),
    "docs/words.md": "theirs\n",
  });
  fx.commit(dir, {
    "docs/a.md": doc("├── send", "└── stop"),
    "docs/b.md": doc("├── log", "└── send → once"),
    "docs/words.md": "ours\n",
  });
  expect(
    spawnSync("git", ["-C", dir, "merge", "wt/theirs"], { env: process.env })
      .status
  ).toBe(1);
  return dir;
};
const open = (dir: string) =>
  fx.git(dir, "diff", "--name-only", "--diff-filter=U").trim().split("\n");

test("treefy doc merge settles the tree docs in conflict by their nodes and stages them; what both sides changed is left, named", () => {
  const dir = stopped();
  const [code, out] = run(["doc", "merge"], dir);
  expect(code).toBe(1);
  expect(out).toMatch(/^docs\/b\.md: both sides changed .*send/m);
  expect(out).toContain("docs/words.md: left as it is, it isn't a tree doc");
  expect(out).toContain("docs/a.md: merged and staged\n");
  expect(open(dir)).toEqual(["docs/b.md", "docs/words.md"]);
  const merged = readFileSync(join(dir, "docs/a.md"), "utf-8");
  expect(merged).toContain("send");
  expect(merged).toContain("stop");
  expect(merged).toContain("retry");
  expect(merged).not.toContain("<<<<");
  expect(readFileSync(join(dir, "docs/b.md"), "utf-8")).toContain("<<<<<<<");
});

test("a doc whose name reads as a pattern stages itself alone, and one both sides added is left, said so", () => {
  const dir = fx.repo({
    "docs/[ab].md": doc("└── send"),
    "docs/a.md": doc("└── send"),
  });
  fx.branch(dir, "wt/theirs", {
    "docs/[ab].md": doc("├── send", "└── retry"),
    "docs/a.md": doc("└── send → twice"),
    "docs/new.md": doc("└── one"),
  });
  fx.commit(dir, {
    "docs/[ab].md": doc("├── send", "└── stop"),
    "docs/a.md": doc("└── send → once"),
    "docs/new.md": doc("└── two"),
  });
  spawnSync("git", ["-C", dir, "merge", "wt/theirs"], { env: process.env });
  const [, out] = run(["doc", "merge"], dir);
  expect(out).toContain("docs/[ab].md: merged and staged");
  expect(out).toContain("docs/new.md: left as it is, both sides added it");
  expect(open(dir)).toEqual(["docs/a.md", "docs/new.md"]);
});

test("a doc settled by hand is never written over, and one in no conflict is refused", () => {
  const dir = stopped();
  const mine = doc("├── send", "├── stop", "└── retry, by hand");
  // Begun, with a marker still in it
  const begun = `${readFileSync(join(dir, "docs/a.md"), "utf-8")}\nA word of mine.\n`;
  writeFileSync(join(dir, "docs/a.md"), begun);
  expect(run(["doc", "merge", "docs/a.md"], dir)[1]).toContain(
    "someone has begun to settle it"
  );
  expect(readFileSync(join(dir, "docs/a.md"), "utf-8")).toBe(begun);
  writeFileSync(join(dir, "docs/a.md"), mine);
  expect(run(["doc", "merge", "docs/a.md"], dir)[1]).toContain(
    "someone has settled it"
  );
  expect(readFileSync(join(dir, "docs/a.md"), "utf-8")).toBe(mine);
  fx.git(dir, "add", "docs/a.md");
  expect(run(["doc", "merge", "docs/a.md"], dir)[0]).toBe(1);
  const clean = fx.repo({ "docs/a.md": doc("└── send") });
  expect(run(["doc", "merge"], clean)).toEqual([
    0,
    "No tree doc is in conflict.\n",
  ]);
});
