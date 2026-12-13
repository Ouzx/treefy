// The PRs' tests' fixture: git as a test author's, and gh's list of PRs
import type { Gh } from "./prs";

// A restack makes commits: as a test author, unsigned and with no hooks, whatever this machine's own git config says
Object.assign(process.env, {
  GIT_CONFIG_COUNT: "4",
  GIT_CONFIG_KEY_0: "user.name",
  GIT_CONFIG_VALUE_0: "t",
  GIT_CONFIG_KEY_1: "user.email",
  GIT_CONFIG_VALUE_1: "t@t",
  GIT_CONFIG_KEY_2: "commit.gpgsign",
  GIT_CONFIG_VALUE_2: "false",
  GIT_CONFIG_KEY_3: "core.hooksPath",
  GIT_CONFIG_VALUE_3: "/dev/null",
});

/** What `gh pr list --json …` prints, for the PRs given. */
export const gh =
  (prs: object[]): Gh =>
  async () =>
    JSON.stringify(prs);
export const pr = (
  number: number,
  head: string,
  base: string,
  more: object = {}
) => ({
  number,
  title: `PR ${number}`,
  state: "OPEN",
  isDraft: false,
  baseRefName: base,
  headRefName: head,
  author: { login: "sam" },
  createdAt: `2026-11-2${number}T10:00:00Z`,
  mergedAt: null,
  closedAt: null,
  url: `https://example.com/pull/${number}`,
  additions: 3,
  deletions: 1,
  files: [{ path: "src/job.ts" }],
  body: "",
  ...more,
});
