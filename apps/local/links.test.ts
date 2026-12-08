import { readFileSync } from "node:fs";
import { join } from "node:path";

import { repo, scratch } from "@treefy/core/test/fixture";
import { expect, test } from "vitest";

import { linkedRepos, linkRepo, nameFlaw, unlinkRepo } from "./links";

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
