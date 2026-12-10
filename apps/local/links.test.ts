import { mkdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { git, repo, scratch } from "@treefy/core/test/fixture";
import { expect, test } from "vitest";

import {
  autoLink,
  dismissedRepos,
  dismissRepo,
  linkedRepos,
  linkRepo,
  nameFlaw,
  nearRepos,
  unlinkRepo,
} from "./links";

test("a repo is linked to a project by a name: its top folder kept in the project's store, linked.json, beside the review file", async () => {
  const store = join(scratch(), "treefy");
  const billing = repo({ "src/pay.ts": "export const pay = 1\n" });
  expect(linkedRepos(store)).toEqual({});
  // A folder inside it links the repo's top
  expect(await linkRepo(store, "billing", join(billing, "src"))).toEqual({
    billing,
  });
  const ledger = repo({ "a.md": "a\n" });
  await linkRepo(store, "ledger", ledger);
  expect(linkedRepos(store)).toEqual({ billing, ledger });
  expect(JSON.parse(readFileSync(join(store, "linked.json"), "utf-8"))).toEqual(
    { repos: { billing, ledger } }
  );
  // A name linked again moves to the new repo
  await linkRepo(store, "billing", ledger);
  expect(linkedRepos(store).billing).toBe(ledger);
  expect(unlinkRepo(store, "billing")).toBe(true);
  expect(unlinkRepo(store, "billing")).toBe(false);
  expect(linkedRepos(store)).toEqual({ ledger });
});

test("a name is one folder's name, as a link's first folder; the path an absolute one in a git repo; anything else is refused, and nothing kept", async () => {
  const store = join(scratch(), "treefy");
  const billing = repo({ "a.md": "a\n" });
  for (const bad of ["", "a/b", "a\\b", ".", "..", " pad", "x".repeat(101)]) {
    expect([bad, nameFlaw(bad)]).toEqual([bad, expect.any(String)]);
    await expect(linkRepo(store, bad, billing)).rejects.toThrow(/name/);
  }
  for (const good of ["billing", "purchase.v2", "my repo", "_x-1"]) {
    expect(nameFlaw(good)).toBeUndefined();
  }
  await expect(linkRepo(store, "billing", "billing")).rejects.toThrow(
    "billing is not an absolute path"
  );
  const plain = scratch();
  await expect(linkRepo(store, "billing", plain)).rejects.toThrow(
    `${plain} is not a folder in a git repo`
  );
  await expect(linkRepo(store, "billing", join(plain, "gone"))).rejects.toThrow(
    "is not a folder in a git repo"
  );
  expect(linkedRepos(store)).toEqual({});
});

test("a repo you don't have is dismissed by its name, kept beside the links in linked.json; linking and unlinking keep it, and it comes back undismissed", async () => {
  const store = join(scratch(), "treefy");
  const billing = repo({ "a.md": "a\n" });
  expect(dismissedRepos(store)).toEqual([]);
  expect(dismissRepo(store, "ledger", true)).toEqual(["ledger"]);
  expect(dismissRepo(store, "ledger", true)).toEqual(["ledger"]);
  dismissRepo(store, "ops", true);
  await linkRepo(store, "billing", billing);
  expect(unlinkRepo(store, "gone")).toBe(false);
  expect(JSON.parse(readFileSync(join(store, "linked.json"), "utf-8"))).toEqual(
    { repos: { billing }, dismissed: ["ledger", "ops"] }
  );
  expect(unlinkRepo(store, "billing")).toBe(true);
  expect(dismissRepo(store, "ledger", false)).toEqual(["ops"]);
  expect(JSON.parse(readFileSync(join(store, "linked.json"), "utf-8"))).toEqual(
    { repos: {}, dismissed: ["ops"] }
  );
  expect(() => dismissRepo(store, "a/b", true)).toThrow(/name/);
});

test("where a repo by a name likely is: a git repo of that name beside the project, or beside its main worktree, else one treefy serves; none for a plain folder or a name with neither", async () => {
  const around = scratch();
  const made = (path: string) => (mkdirSync(path, { recursive: true }), path);
  const shop = repo({ "a.md": "a\n" }, made(join(around, "shop")));
  const billing = repo({ "a.md": "a\n" }, made(join(around, "billing")));
  made(join(around, "notes"));
  const ledger = repo({ "a.md": "a\n" }, made(join(scratch(), "ledger")));
  const names = ["billing", "ledger", "notes", "ops", "shop", "a/b", ".."];
  // The project itself is never one: by its own name, nor served
  expect(await nearRepos(shop, names, [shop, ledger])).toEqual({
    billing,
    ledger,
  });
  expect(await nearRepos(shop, names, [])).toEqual({ billing });
  // From a worktree, beside the main one
  made(join(around, "wt"));
  git(shop, "worktree", "add", "-qb", "wt/x", join(around, "wt", "shop-x"));
  expect(await nearRepos(join(around, "wt", "shop-x"), names, [])).toEqual({
    billing,
  });
});

test("a repo the docs or a step name, beside the project with a worktree or its checkout on the branch under review, is linked with no press; one on another branch, one dismissed, or no branch, isn't", async () => {
  const around = scratch();
  const made = (path: string) => (mkdirSync(path, { recursive: true }), path);
  const shop = repo({ "a.md": "a\n" }, made(join(around, "shop")));
  const billing = repo({ "a.md": "a\n" }, made(join(around, "billing")));
  const ledger = repo({ "a.md": "a\n" }, made(join(around, "ledger")));
  const ops = repo({ "a.md": "a\n" }, made(join(around, "ops")));
  git(
    billing,
    "worktree",
    "add",
    "-qb",
    "wt/pay",
    join(around, "wt-billing-pay")
  );
  git(ledger, "checkout", "-qb", "wt/pay");
  git(ops, "worktree", "add", "-qb", "wt/other", join(around, "wt-ops-other"));
  const store = join(scratch(), "treefy");
  dismissRepo(store, "ledger", true);
  const names = ["billing", "ledger", "ops", "nowhere"];
  expect(await autoLink(store, shop, names, undefined, [])).toEqual([]);
  expect(await autoLink(store, shop, names, "wt/pay", [])).toEqual(["billing"]);
  // Linked at its own folder: the review follows the branch into its worktree (core review.ts#linkedDir)
  expect(linkedRepos(store)).toEqual({ billing });
  dismissRepo(store, "ledger", false);
  expect(await autoLink(store, shop, names, "wt/pay", [])).toEqual(["ledger"]);
  expect(linkedRepos(store)).toEqual({ billing, ledger });
});
