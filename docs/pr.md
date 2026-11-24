# A pull request's flow

```text
A pull request's flow: every PR carries the flow it changes, its changes marked, and its changed files (skills/treefy/SKILL.md, cli/treefy.ts)
├── 1. get the flow, its changes marked
│   ├── a doc the PR changes holds it → treefy diff of its base and PR versions → cli/treefy.ts#compare
│   │     each version a file, or `<rev>:<path>` from Git; /dev/null for a doc added or deleted (cli/treefy.ts#trees)
│   ├── no doc holds it → before and after trees written from the code, then treefy diff
│   └── nothing printed → no tree changed: check that the right doc or files were compared
├── 2. the body: what changed and why, `## Flow` with the diff blocks, then `## Changed files`
├── 3. open the PR → `gh pr create`
└── 4. the changed files as a tree, each linked to its first hunk → cli/treefy.ts#files
      written under the body's `## Changed files` heading (cli/treefy.ts#into)
```

## get the flow, its changes marked

Git compares against where the branch left `origin/main`, its merge base: changes `main` got since are not the PR's.
