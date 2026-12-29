# Pull requests

A PR carries its flows as diff trees, each flag with its answer, your doubts, and the changed files linked, so a reviewer sees it on GitHub with nothing installed. The app shows its message too.

Write your own words in a file outside the repo: in a few lines, what the reviewer should know first: what changed and why, where to start, what is risky. Then, with `git fetch origin main` run, the change and its docs committed and pushed, every flag left answered, in one shell call, `check` stopping it at any flag left unanswered:

```bash
words=/path/to/words.md body=/path/to/body.md
{ cat "$words"; echo; treefy review --body; } > "$body"   # a line that closes it, as an attribution, goes after
treefy check "$body" &&
url=$(gh pr create --base main --title "<title>" --body-file "$body") &&
treefy files origin/main "$url/files" "$body" &&
gh pr edit "$url" --body-file "$body" &&
for part in $(treefy review --comments /path/to/flows); do gh pr comment "$url" --body-file "$part"; done
```

- **After more commits,** the same again, with `url=$(gh pr view --json url --jq .url)` in place of `gh pr create`; the answers come along. Edit its `## Flow, continued` comments in place of the last line: `gh api -X PATCH "repos/{owner}/{repo}/issues/comments/<id>" -F body=@<part>`, the id the number its link ends in.
- **Stacked on another branch:** `--base <branch>`, `treefy files <branch> …`, and `commit:<branch>..HEAD` as the last word of `review --body`, `review --comments <folder>` and `check "$body"`.
- **In a workspace** a branch is one change across its repos, by one name in each (`treefy task set <branch> --with <the task's branch>` joins one named otherwise). Its own PR, run from its top with the branch's name, answers every repo's flags and links their PRs.

## For the reviewer

Once the PR is open, save each of these, on stdin; its `--help` has its shape:

- **A tour**, `treefy tour set`: a step for each node or change worth reading, in flow order, saying what to look at and why in a sentence or two. A call to something the change adds comes with that change, or after the step that shows it. In a workspace, add your repo's steps with `treefy tour add`, never write over the others'.
- **A pre-review**, `treefy prereview set`, by a fresh agent that didn't make the change (a subagent where you can; if it's yours, say so in its intro): a ✓, ? or ✗ on each place, with why. Fix what is ✗ and pre-review again, or leave it with why.
- **Its place in the merge order**, the list they merge from: `treefy task set --title "<the feature, two or three words>" --says "<what it does, one sentence>"`, the title in the person's own words from their prompt, as they'll look for it by those, with `--after <branch>` for each that has to merge before it, and `--repos <first>,<next>` with a PR in several; only your own branch's. With other PRs open, weigh it in `treefy order` against them (what others build on, what conflicts least, small and safe goes first) and give the whole list back, `treefy order set <branch> <branch> …`; again when a new PR, a merge or the person changes what goes first.

Then `treefy ready`, until nothing is left.
