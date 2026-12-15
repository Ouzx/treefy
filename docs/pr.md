# A pull request's flow

```tree
A pull request's flow: every PR carries the flows it changes, their changes marked, every flag answered, and its changed files (skills/treefy/SKILL.md, apps/cli/treefy.ts)
├── 1. The flows and the flags → `treefy review --body` → packages/core/src/body.ts#body
│   ├── Each tree doc the change touches or that explains its code → its tree diff, then each section it changed → packages/core/src/body.ts#flows
│   ├── Each flag on a line of its own, to answer → packages/core/src/body.ts#flagged
│   └── No tree doc touched → no `## Flow`
├── 2. The body → what changed and why on top, an answer after each flag, the closing lines last
│   ├── A flag left unanswered → no PR → packages/core/src/body.ts#unanswered
│   │     treefy check lists forty at most, then how many more, as many files no node explains is often a folder .gitignore should leave out (apps/cli/treefy.ts#SHOWN)
│   │     each answer read back by its flag, as the app's PR view shows it beside the flag (packages/core/src/body.ts#answered)
│   └── A PR stacked on another → written and checked against its own base: treefy review --body and treefy check <body> commit:<base>..<head>, the changed files listed against that base → apps/cli/shared/repo.ts#folder, apps/cli/verbs/ready.ts#readyOf
├── 3. Open the PR → `gh pr create`
│     before it, each commit: the commit-msg hook's treefy check --commit <message file>, the flags of what's staged, reviewed as the commit it makes, each fixed or answered → apps/cli/verbs/commit.ts#commitFlags
│     answered under a "Flags answered:" paragraph, a line naming the flag's place before its ": " as a token, a file or a doc › node, a doc's node by its label's words before " · " too; git's comment lines and what follows its scissors line answer nothing (apps/cli/verbs/commit.ts#answers, apps/cli/verbs/commit.ts#answeredIn, apps/cli/verbs/commit.ts#placeOf)
│     what's left unstaged doesn't count, and a doc the commit leaves alone does once the commit breaks its reference; a merge's commit goes through (apps/cli/verbs/commit.ts, apps/cli/treefy.ts)
├── 4. The changed files as a tree, each linked to its first hunk → apps/cli/verbs/files.ts#files
│     written under the body's `## Changed files` heading (apps/cli/verbs/files.ts#into)
└── 5. Ready to merge → `treefy ready`: what's left of the whole change, at once, each with its command; nothing left → exit 0 → apps/cli/verbs/ready.ts#readyOf
    ├── In each repo the branch is in: flags its own open PR's body doesn't answer, read by gh; a PR stacked on another branch read since it; with no open PR, every flag
    ├── In each repo: a body whose flows are out of date → write it again
    ├── No tour or pre-review, one older than the change's last commit, or one with no step in one of its repos
    ├── The places a current pre-review calls ✗
    └── The notes open on the change, in any session
```

## The flows and the flags

The review compares the branch against where it left `main`, its merge base: changes `main` got since are not the PR's. A flag that points at a mistake is fixed before the PR ([[docs/change]]); the rest are answered in the body, each on its line as `- <flag> → <answer>`.

## Ready to merge

The treefy skill has an agent run `treefy ready` each time it finishes a PR's work, after updating the tree docs, so the person never has to ask for the steps one by one: it lists what is left of them, each with the command that settles it, and exits 1 until nothing is. It reads the whole change, as the core reviews it from the workspace's top (packages/core/src/review.ts#review): a branch in every repo that has it, wherever `treefy ready` runs, and a worktree named by its path as `treefy ready` run in it, its branch once it has commits of its own, the entry the app shows for the PR. Each repo's part is checked against its own PR, as `treefy review --body` and `treefy check` read it there: the body is the one `gh pr view` reads for the branch's open PR in that repo; without `gh`, GitHub or an open PR, no flag counts as answered. A PR whose base isn't the integration branch is stacked, and is read as `treefy check` reads its body, `commit:<base>..<branch>`, origin's base, which GitHub compares against, or else the local one: a local base behind origin's would add commits the PR doesn't have. A tour or pre-review is older than the change when it was written before the newest commit of the change's repos; an uncommitted change has none. A branch across a workspace's repos is one change with one tour and one pre-review ([[docs/review]]), so each must have a step in every repo of it: an agent in another repo may have written over that repo's part. A ✗ left on purpose, with why in the body, stays listed.
