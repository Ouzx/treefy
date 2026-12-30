import type { Catalog } from "@treefy/core";
import { expect, test } from "vitest";

import type { Entry, RepoCount } from "../../types";
import { parted, prShares, sharesHere, sharesOf } from "./split";

const flow = (path: string) => ({
  path,
  title: path,
  tree: path,
  attach: [],
  variants: [],
});
const branch = (name: string, repos: string[]) => {
  const target = { kind: "branch" as const, name };
  return { id: `branch:${name}`, target, label: name, repos, docs: [] };
};
const entry = (name: string, repos?: string[]): Entry => ({
  id: `branch:${name}`,
  target: { kind: "branch", name },
  label: name,
  ...(repos && { repos }),
});

test("a doc, its nodes and its code places are of the innermost repo that holds it; a change in two repos is one of each", () => {
  const cat: Catalog = {
    flows: [
      flow("docs/index.md"),
      flow("tea/docs/index.md"),
      flow("tea/cups/docs/index.md"),
      flow("teapot.md"),
    ],
    variants: [branch("wt/lid", ["tea", "tea/cups"]), branch("wt/top", [""])],
  };
  const byDoc = new Map(
    cat.flows.map((f, i) => [f.path, { nodes: i + 1, refs: 10 * i }])
  );
  const { docs, nodes, refs, changes } = sharesHere(
    ["", "tea", "tea/cups"],
    cat,
    // The last is on origin alone, in no variant: it says itself where
    [entry("wt/lid"), entry("wt/top"), entry("wt/far", ["tea"])],
    byDoc
  );
  const ns = (s?: { n: number }[]) => s?.map((x) => x.n);
  expect(docs.map((s) => s.repo)).toEqual(["", "tea", "tea/cups"]);
  expect([docs, nodes, refs, changes].map(ns)).toEqual([
    [2, 1, 1],
    [5, 2, 3],
    [30, 10, 20],
    [1, 2, 1],
  ]);
});

test("until the docs' nodes are counted there are no shares of them", () => {
  const some = sharesHere([""], { flows: [], variants: [] }, []);
  expect(some).not.toHaveProperty("nodes");
});

test("the repos with something first, by how much; the ones with nothing, and one gh can't read, apart", () => {
  const repo = (repo: string, open?: number): RepoCount => ({
    repo,
    commits: 1,
    branches: 1,
    worktrees: 0,
    days: [],
    ...(open !== undefined && { prs: { open, merged: 0, closed: 0 } }),
  });
  const shares = sharesOf(
    [repo("", 0), repo("tea", 2), repo("cups"), repo("pot", 9)],
    (r) => r.prs?.open
  );
  expect(parted(shares)).toEqual({
    some: [
      { repo: "pot", n: 9 },
      { repo: "tea", n: 2 },
    ],
    none: [""],
    unread: ["cups"],
  });
  // One counted in another's is said neither read nor not
  const twice = { ...repo("mug"), elsewhere: true as const };
  expect(prShares([repo("tea", 2), twice], "open")).toEqual([
    { repo: "tea", n: 2 },
  ]);
});
