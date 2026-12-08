import { parse } from "@treefy/core";
import { expect, test } from "vitest";

import { unlinkedIn, whereTo } from "./linked";

const DOCS = ["docs/index.md", "docs/job.md", "lib/docs/pay.md"];
const LINKED = {
  repos: { billing: "/r/billing" },
  folders: ["docs", "lib", "src"],
};

test("a wikilink leads to a doc here first; else, by its first folder, into a linked repo, or to a repo not linked; one into a folder here, or with no folder, to nothing", () => {
  expect(whereTo("docs/job", DOCS, LINKED)).toEqual({
    kind: "here",
    doc: "docs/job.md",
  });
  expect(whereTo("job", DOCS, LINKED)).toEqual({
    kind: "here",
    doc: "docs/job.md",
  });
  expect(whereTo("billing/docs/pay", DOCS, LINKED)).toEqual({
    kind: "linked",
    repo: "billing",
    path: "/r/billing",
    rest: "docs/pay",
  });
  expect(whereTo("ledger/docs/book", DOCS, LINKED)).toEqual({
    kind: "unlinked",
    repo: "ledger",
  });
  expect(whereTo("src/gone", DOCS, LINKED)).toBeUndefined();
  expect(whereTo("gone", DOCS, LINKED)).toBeUndefined();
});

test("the repos a tree's links lead into without a link to them: each once, in the order the tree draws them", () => {
  const tree = parse(
    [
      "Flow → [[ledger/docs/book]]",
      "├── a ← see [[billing/docs/pay]]",
      "├── b ← see [[ledger/docs/other]] and [[ops/run]]",
      "│     more → [[src/nothing]]",
      "└── c → [[docs/job]]",
    ].join("\n")
  );
  expect(unlinkedIn(tree, DOCS, LINKED)).toEqual(["ledger", "ops"]);
});
