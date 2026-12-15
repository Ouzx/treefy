import { chmodSync, readFileSync } from "node:fs";
import { join } from "node:path";

import { branch, git, repo, scratch, write } from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import { fetchRemote } from "./sync";

/** A repo cloned from a bare one, its origin, as a clone of GitHub's is: no network, the remote a folder. */
const cloned = () => {
  const from = repo({ "a.txt": "a\n" });
  branch(from, "wt/old", { "b.txt": "b\n" });
  const origin = join(scratch(), "origin.git");
  git(from, "clone", "-q", "--bare", from, origin);
  const here = join(scratch(), "here");
  git(from, "clone", "-q", origin, here);
  return { origin, here };
};

/** A stand-in git that writes what it was asked, and with what prompt, to a file, then answers nothing for 30 s. */
const stalled = () => {
  const dir = scratch();
  const said = join(dir, "said");
  write(dir, {
    git: `#!/bin/sh\necho "$GIT_TERMINAL_PROMPT $*" > "${said}"\nexec sleep 30\n`,
  });
  chmodSync(join(dir, "git"), 0o755);
  return { git: join(dir, "git"), said };
};

describe("fetchRemote: the remote's branches brought in, by itself (ADR-117)", () => {
  test("origin fetched, a branch new there brought in and one gone from it pruned; a repo with no remote left alone", async () => {
    const { origin, here } = cloned();
    git(origin, "branch", "wt/new", "main");
    git(origin, "branch", "-D", "wt/old");
    expect(await fetchRemote(here)).toBe(true);
    expect(
      git(here, "branch", "-r", "--format=%(refname:short)")
        .split("\n")
        .filter(Boolean)
        .sort()
    ).toEqual(["origin", "origin/main", "origin/wt/new"]);
    expect(await fetchRemote(repo({ "a.txt": "a\n" }))).toBe(false);
  });

  test("git asked with no prompt for a password, and ended after the time limit, saying the remote didn't answer", async () => {
    const { here } = cloned();
    const { git: fake, said } = stalled();
    const start = Date.now();
    await expect(fetchRemote(here, { git: fake, limit: 300 })).rejects.toThrow(
      "origin didn't answer in 0.3 s"
    );
    expect(Date.now() - start).toBeLessThan(5000);
    expect(readFileSync(said, "utf-8")).toMatch(
      /^0 .*fetch --prune --quiet origin$/m
    );
  });

  test("a remote git can't fetch says why, in git's words", async () => {
    const { here } = cloned();
    git(here, "remote", "set-url", "origin", join(scratch(), "gone.git"));
    await expect(fetchRemote(here)).rejects.toThrow(/gone\.git/);
  });
});
