/** The hunks GitHub shows on a PR's files: git's defaults, whatever the user's config says, and hunks a line apart joined into one. */
const OPTIONS = [
  "--no-color",
  "--no-ext-diff",
  "--no-textconv",
  "--submodule=short",
  "--diff-algorithm=myers",
  "--indent-heuristic",
  "--unified=3",
  "--inter-hunk-context=1",
  "--full-index",
  "-M",
  "--src-prefix=a/",
  "--dst-prefix=b/",
];
export const DIFF = ["-c", "core.quotePath=false", "diff", ...OPTIONS];
/**
 * A worktree against a commit: diff-index, as git diff would refresh the worktree's index, under its lock, while an agent may be
 * committing there. The app's server diffs one file of a worktree with it too, so its hunks are the review's.
 */
export const LIVE = [
  "--no-optional-locks",
  "-c",
  "core.quotePath=false",
  "diff-index",
  "-p",
  ...OPTIONS,
];
