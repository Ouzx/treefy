# Pull requests

A PR says in a few words what the reviewer should know first, and carries the rest folded: its flows as diff trees, each flag with its answer, your doubts, and the changed files linked. A reviewer sees it on GitHub with nothing installed, and the app shows your words.

Write your own words in a file outside the repo, 1,500 characters at most, in three parts and no more:

1. **What it does**, in a sentence or two, and why.
2. **Where to look first**: three places at most, a line each, with what could be wrong there.
3. **What was checked, and what wasn't.**

No list of what each commit did, and no history of the PR: the commits say that, and the app shows what's new since the reviewer last looked. Then, with the change and its docs committed and pushed and each flag answered:

```bash
treefy pr write --words /path/to/words.md --title "<title>"
```

It opens the PR, or writes the open one's text again, flows, answers, files and all, and sends nothing while a flag is unanswered. What stands under a last line `---` in your words closes the text, as an attribution does.

- **After more commits,** `treefy pr write` alone: it keeps your words. Give new ones once they're wrong.
- **Stacked on another branch:** `--base <branch>`.
- **In a workspace** a branch is one change across its repos, by one name in each (`treefy task set <branch> --with <the task's branch>` joins one named otherwise). Write each repo's PR from its folder. Its own PR, written from its top, answers every repo's flags and links their PRs.

## For the reviewer

Once the PR is open, save each of these, on stdin; its `--help` has its shape:

- **A tour**, `treefy tour set`, which a change under 150 lines with nothing must-read goes without: a step for each node or change worth reading, in flow order, saying what to look at and why in a sentence or two. A call to something the change adds comes with that change, or after the step that shows it. In a workspace, add your repo's steps with `treefy tour add`, never write over the others'.
- **A pre-review**, `treefy prereview set`, by a fresh agent that didn't make the change (a subagent where you can; if it's yours, say so in its intro): a ✓, ? or ✗ on each place, with why. It reads the code first and the flows after, as a flow is its author's account and misses what they missed: ask it to look for what no flow covers (a value that leaks, a caller left as it was, an error no one meets) and to say it. Saving it names the changed files it says nothing of, which the person is shown. Fix what is ✗ and pre-review again, or leave it with why.
- **Its place in the merge order**, the list they merge from: `treefy task set --title "<the feature, two or three words>" --says "<what it does, one sentence>"`, the title in the person's own words from their prompt, as they'll look for it by those, with `--after <branch>` for each that has to merge before it, and `--repos <first>,<next>` with a PR in several; only your own branch's. With other PRs open, weigh it in `treefy order` against them (what others build on, what conflicts least, small and safe goes first) and give the whole list back, `treefy order set <branch> <branch> …`; again when a new PR, a merge or the person changes what goes first.

Then `treefy ready`, until nothing is left.
