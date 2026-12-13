import { expect, test } from "vitest";

import type { Pr, PrGraph } from "../../types";
import { prsGraph } from "./graphs";

const item = (more: Partial<Pr>): Pr => ({
  id: "pr:1",
  title: "a title",
  state: "open",
  base: "main",
  head: "wt/x",
  created: "2026-11-30T10:00:00Z",
  additions: 1,
  deletions: 0,
  files: [],
  mentions: [],
  ...more,
});

test("a branch with no PR yet sits in the PR atlas beside the PRs, on its base, said so, with no number", () => {
  const g: PrGraph = {
    base: "main",
    source: "github",
    prs: [
      item({
        id: "pr:12",
        number: 12,
        title: "Pour a second cup",
        head: "wt/pour",
        author: "robin",
      }),
      item({
        id: "branch:wt/wide",
        state: "local",
        title: "feat: a wider chime",
        head: "wt/wide",
        author: "Robin Ash",
      }),
    ],
  };
  const { nodes } = prsGraph(g, [], () => undefined);
  const [pr, branch] = nodes;
  expect([pr!.label, pr!.sub]).toEqual([
    "#12 Pour a second cup",
    "robin · wt/pour",
  ]);
  expect([branch!.label, branch!.sub, branch!.state, branch!.base]).toEqual([
    "wt/wide",
    "no PR yet · feat: a wider chime",
    "local",
    "main",
  ]);
});
