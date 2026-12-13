import { expect, test } from "vitest";

import type { Entry } from "../../types";
import { entryFor, toLink, whereTo } from "./linked";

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

test("the repos a project's tree docs link into without a link to them, across every flow: each with its links, from which docs, the most links first", () => {
  const flows = [
    {
      path: "docs/index.md",
      tree: [
        "Flow → [[ledger/docs/book]]",
        "├── a ← see [[billing/docs/pay]]",
        "├── b ← see [[ledger/docs/other]] and [[ops/run]]",
        "│     more → [[src/nothing]]",
        "└── c → [[docs/job]]",
      ].join("\n"),
    },
    { path: "docs/job.md", tree: "Job\n└── d ← see [[ledger/docs/book#Pay]]" },
    { path: "lib/docs/pay.md", tree: "Pay\n└── e" },
  ];
  expect(toLink(flows, LINKED)).toEqual([
    {
      repo: "ledger",
      links: 3,
      from: [
        { doc: "docs/index.md", links: 2 },
        { doc: "docs/job.md", links: 1 },
      ],
    },
    { repo: "ops", links: 1, from: [{ doc: "docs/index.md", links: 1 }] },
  ]);
  // Linked, a repo is no longer one to link; with none left, the list is empty
  expect(
    toLink(flows, { ...LINKED, repos: { ...LINKED.repos, ledger: "/r/l" } })
  ).toEqual([
    { repo: "ops", links: 1, from: [{ doc: "docs/index.md", links: 1 }] },
  ]);
  expect(toLink(flows.slice(2), LINKED)).toEqual([]);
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
  const tree = [
    "Flow → [[shop/docs/job]]",
    "└── a ← see [[shop/docs/gone]] and [[ledger/docs/book]]",
  ].join("\n");
  expect(
    toLink([{ path: "docs/index.md", tree }], LINKED, own).map((r) => r.repo)
  ).toEqual(["ledger"]);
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
