import { parse } from "@treefy/core";
import { expect, test } from "vitest";

import type { Entry } from "../types";
import { entryFor, unlinkedIn, whereTo } from "./linked";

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

test("a link whose first folder is the project's own name, or its top folder's, leads to a doc here, that folder dropped; one that names none leads nowhere, with no note", () => {
  const own = ["shop", "shop-main"];
  const here = { kind: "here", doc: "docs/job.md" };
  expect(whereTo("shop/docs/job", DOCS, LINKED, own)).toEqual(here);
  expect(whereTo("shop-main/job", DOCS, LINKED, own)).toEqual(here);
  expect(whereTo("shop/docs/gone", DOCS, LINKED, own)).toBeUndefined();
  // Linked by that name too, it is still the repo itself
  const also = { ...LINKED, repos: { ...LINKED.repos, shop: "/r/other" } };
  expect(whereTo("shop/docs/job", DOCS, also, own)).toEqual(here);
  expect(whereTo("shop/docs/job", DOCS, LINKED)).toEqual({
    kind: "unlinked",
    repo: "shop",
  });
  const tree = parse(
    [
      "Flow → [[shop/docs/job]]",
      "└── a ← see [[shop/docs/gone]] and [[ledger/docs/book]]",
    ].join("\n")
  );
  expect(unlinkedIn(tree, DOCS, LINKED, own)).toEqual(["ledger"]);
});

test("a linked repo opened from a branch's review opens its entry for that branch, else its worktree's on the branch; none for another branch, or for no branch", () => {
  const entry = (id: string, target: Entry["target"], branch?: string) => ({
    id,
    target,
    label: id,
    ...(branch && { branch }),
  });
  const entries: Entry[] = [
    entry("branch:wt/far", { kind: "branch", name: "wt/far" }),
    entry(
      "worktree:/r/billing-near",
      { kind: "worktree", path: "/r/billing-near" },
      "wt/near"
    ),
    entry("commit:abc", { kind: "commit", rev: "abc" }),
  ];
  expect(entryFor(entries, "wt/far")?.id).toBe("branch:wt/far");
  expect(entryFor(entries, "wt/near")?.id).toBe("worktree:/r/billing-near");
  expect(entryFor(entries, "wt/other")).toBeUndefined();
  expect(entryFor(entries, undefined)).toBeUndefined();
});
