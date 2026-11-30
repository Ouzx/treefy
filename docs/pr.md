# A pull request's flow

```tree
A pull request's flow: every PR carries the flows it changes, their changes marked, every flag answered, and its changed files (skills/treefy/SKILL.md, apps/cli/treefy.ts)
├── 1. The flows and the flags → `treefy review --body` → apps/cli/body.ts#body
│   ├── Each tree doc the change touches or that explains its code → its tree diff, then each section it changed → apps/cli/body.ts#flows
│   ├── Each flag on a line of its own, to answer → apps/cli/body.ts#flagged
│   └── No tree doc touched → no `## Flow`
├── 2. The body → what changed and why on top, an answer after each flag, the closing lines last
│   ├── A flag left unanswered → no PR → apps/cli/body.ts#unanswered
│   └── A PR stacked on another → checked against its own base: treefy check <body> commit:<base>..<head> → apps/cli/verbs.ts#folder
├── 3. Open the PR → `gh pr create`
└── 4. The changed files as a tree, each linked to its first hunk → apps/cli/treefy.ts#files
      written under the body's `## Changed files` heading (apps/cli/treefy.ts#into)
```

## The flows and the flags

The review compares the branch against where it left `main`, its merge base: changes `main` got since are not the PR's. A flag that points at a mistake is fixed before the PR ([[docs/change]]); the rest are answered in the body, each on its line as `- <flag> → <answer>`.
