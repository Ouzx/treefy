import { existsSync, readdirSync, readFileSync } from "node:fs";

import * as fx from "@treefy/core/test/fixture";
import { describe, expect, test } from "vitest";

import { DOC, note, run } from "../shared/workspace";
import { removeOf } from "./clean";

/** A repo with a tree doc, whose branch wt/old is deleted; its store holds a tour of it, a session emptied, an open note and marks. */
function fixture() {
  const dir = fx.repo({ "src/job.ts": "a\n", "docs/job.md": DOC });
  fx.branch(dir, "wt/old", { "src/job.ts": "b\n" });
  fx.git(dir, "branch", "-qD", "wt/old");
  const store = `${dir}/.git/treefy`;
  fx.write(store, {
    version: "1\n",
    "tours/branch%3Awt%2Fold.json": "{}",
    "tours/branch%3Amain.json": "{}",
    "sessions/s1.json": JSON.stringify([note("a", "s1", 1)]),
    "sessions/s2.json": "[]",
    "sessions/active": "s1\n",
    "review.json": JSON.stringify({ version: 1, projects: {} }),
    "linked.json": "{}",
  });
  return { dir, store };
}

const STALE = [
  "- tours/branch%3Awt%2Fold.json: the tour of branch:wt/old, a branch that's gone",
  "- sessions/s2.json: a session with no note, not the active one",
];

describe("treefy clean", () => {
  test("lists what's stale, a line each with why, and deletes nothing; --yes deletes it and says so; the rest stays", () => {
    const { dir, store } = fixture();
    expect(run(["clean"], dir)).toEqual([
      0,
      [
        `Stale in ${store}:`,
        ...STALE,
        "2 stale: treefy clean --yes deletes them. Marks, notes, the active session and linked repos are never touched.",
        "",
      ].join("\n"),
    ]);
    expect(readdirSync(`${store}/tours`)).toHaveLength(2);
    expect(run(["clean", "--yes"], `${dir}/src`)).toEqual([
      0,
      [`Deleted from ${store}:`, ...STALE, ""].join("\n"),
    ]);
    expect(readdirSync(store).sort()).toEqual([
      "linked.json",
      "review.json",
      "sessions",
      "tours",
      "version",
    ]);
    expect(readdirSync(`${store}/tours`)).toEqual(["branch%3Amain.json"]);
    expect(readdirSync(`${store}/sessions`).sort()).toEqual([
      "active",
      "s1.json",
    ]);
    expect(run(["clean"], dir)).toEqual([0, `Nothing stale in ${store}.\n`]);
  });
});

describe("treefy remove", () => {
  test("with no terminal and no --yes it refuses, deleting nothing; --yes deletes the store whole, never a tree doc", () => {
    const { dir, store } = fixture();
    const what = `${store}, treefy's store for ${dir}, with its 1 open note, marks, tours, pre-reviews, doubts, linked repos and copies`;
    expect(run(["remove"], dir)).toEqual([
      1,
      `treefy: remove would delete ${what}: confirm with treefy remove --yes, or run it in a terminal to be asked\n`,
    ]);
    expect(existsSync(`${store}/sessions/s1.json`)).toBe(true);
    expect(run(["remove", "--yes"], dir)).toEqual([
      0,
      `Removed ${store}, treefy's store for ${dir}. No tree doc was touched.\n`,
    ]);
    expect(existsSync(store)).toBe(false);
    expect(readFileSync(`${dir}/docs/job.md`, "utf-8")).toBe(DOC);
    expect(fx.git(dir, "status", "--porcelain")).toBe("");
    expect(run(["remove", "--yes"], dir)).toEqual([
      0,
      `No store to remove: ${store} isn't there.\n`,
    ]);
  });

  test("on a terminal it asks, and only y or yes deletes", async () => {
    const { dir, store } = fixture();
    const asked: string[] = [];
    for (const answer of ["", "n", "no", "yes please"]) {
      expect(
        await removeOf(dir, false, async (question) => {
          asked.push(question);
          return answer;
        })
      ).toBe("Nothing removed.\n");
      expect(existsSync(store)).toBe(true);
    }
    expect(asked[0]).toBe(
      `Delete ${store}, treefy's store for ${dir}, with its 1 open note, marks, tours, pre-reviews, doubts, linked repos and copies? Tree docs stay. [y/N] `
    );
    for (const answer of ["y", " YES\n"]) {
      fx.write(store, { version: "1\n" });
      expect(await removeOf(dir, false, async () => answer)).toBe(
        `Removed ${store}, treefy's store for ${dir}. No tree doc was touched.\n`
      );
      expect(existsSync(store)).toBe(false);
    }
  });
});
