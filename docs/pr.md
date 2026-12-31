# A pull request's flow

```tree
A pull request's flow: every PR carries the flows it changes, their changes marked, every flag answered, and its changed files (skills/treefy/pull-requests.md, apps/cli/treefy.ts)
├── 1. The flows and the flags → `treefy review --body` → packages/core/src/body.ts#parts
│   ├── Each tree doc the change touches or that explains its code → its tree diff, then each section it changed → packages/core/src/body.ts#flows
│   ├── Each flag on a line of its own, with the answer kept to it
│   ├── No tree doc touched → no `## Flow`
│   ├── Flows past half a body's room → the rest in comments headed Flow, continued, each within GitHub's limit, a doc never cut; `treefy review --comments <folder>` writes each → packages/core/src/body.ts#parts, apps/cli/verbs/review.ts#prPartsOf
│   └── A workspace's own PR → each repo with a PR of its own for the branch linked, its flows left to that PR → apps/cli/shared/repo.ts#elsewhereOf
├── 2. The body → its author's words on top, the generated parts folded under them, an answer after each flag, the closing lines last
│   ├── The author's words → what it does, three places to look first at most, what was checked and what wasn't; past 1,500 characters, treefy check and treefy pr write say so (ADR-176, packages/core/src/body.ts#wordsOf, apps/cli/verbs/pr.write.ts#tooLong)
│   ├── A flag left unanswered → no PR → packages/core/src/body.ts#unanswered
│   │     treefy check lists forty at most, then how many more, as many files no node explains is often a folder .gitignore should leave out (apps/cli/verbs/check.ts#SHOWN)
│   │     each answer read back by its flag (packages/core/src/body.ts#answered)
│   └── A PR stacked on another → written and checked against its own base: treefy review --body and treefy check <body> commit:<base>..<head>, the changed files listed against that base → apps/cli/shared/repo.ts#folder, apps/cli/verbs/ready.ts#readyOf
├── 3. Open the PR, or write its text again → `treefy pr write`, in one go: the words, the flows, the flags, the files, and the comments the flows go on in (ADR-176) → apps/cli/verbs/pr.write.ts#writePr
│     nothing sent while a flag is unanswered or origin lacks the branch as it is here; with no words given, the ones it has stay
│     its part of the body stands between two marks unseen on GitHub, so words someone put in it are seen, and nothing is written over them unasked (packages/core/src/body.ts#marked, packages/core/src/body.ts#wordsOf)
│     what closes the body → what stands under the last line of dashes in the words, none in code (apps/cli/verbs/pr.write.ts)
│     before it, each commit: the commit-msg hook's treefy check --commit <message file>, the flags of what's staged, reviewed as the commit it makes, each fixed or answered → apps/cli/verbs/commit.ts#commitFlags
│     answered under a "Flags answered:" paragraph, a line naming the flag's place before its ": " as a token, a file or a doc › node, a doc's node by its label's words before " · " too; git's comment lines and what follows its scissors line answer nothing (apps/cli/verbs/commit.ts#answers, apps/cli/verbs/commit.ts#answeredIn, apps/cli/verbs/commit.ts#placeOf)
│     what's left unstaged doesn't count, and a doc the commit leaves alone does once the commit breaks its reference; a merge's commit goes through (apps/cli/verbs/commit.ts, apps/cli/treefy.ts)
├── 4. The changed files as a tree, each linked to its first hunk → apps/cli/verbs/files.ts#files
│     written under the body's `## Changed files` heading (apps/cli/verbs/files.ts#into)
│     a tree that would take the body past GitHub's limit → its links left out, else each folder with its files counted (packages/core/src/body.ts#LIMIT)
└── 5. Ready to merge → `treefy ready`: what's left of the whole change, at once, each with its command; nothing left → exit 0 → apps/cli/verbs/ready.ts#readyOf
      with a PR open, the commits here that it lacks too, or that GitHub has it at another one, as a verdict on this one is refused there (apps/cli/verbs/ready.ts#pushLeft, apps/cli/shared/repo.ts#prOf)
    ├── A repo of it whose code no flow explains at all, past twenty lines → the flow drawn: an answer doesn't stand in for it → apps/cli/verbs/ready.ts#bareLeft
    ├── In each repo the branch is in: flags its own open PR's body doesn't answer, read by gh; a PR stacked on another branch read since it; with no open PR, every flag; in the workspace's own repo, the ones no PR of the change answers
    ├── In each repo: a doc whose flows its PR doesn't show as they are now, whole in its body or a comment they continue in → write them again → packages/core/src/body.ts#carries
    ├── Nothing changed in it, or its submodules moved and nothing else → nothing to review: no tour, pre-review or place asked for, an open note still → exit 0 → apps/cli/verbs/ready.ts#nothingIn
    ├── No tour or pre-review, one older than what came after it, or one with no step in one of its repos → apps/cli/verbs/ready.ts#readyOf
    │     tests alone, comments alone and a merge git makes by itself leave both as they are; the ones the pre-review never read are named (ADR-175, packages/core/src/review/later.ts#laterIn)
    │     comments alone is read off the whole file, in the languages where a line that reads as one is one: code that a block comment puts out of use, or back, is a change to read (packages/core/src/review/later.ts)
    │     a test goes by its own name, as a folder called spec may hold what a program reads (packages/core/src/review/later.ts#TEST); a commit that only records what the repos inside took is read there
    │     no tour asked for under 150 changed lines with nothing must-read (apps/cli/verbs/ready.ts#small)
    ├── No line in the merge order, no repo said to merge first with a PR in several, or work it waits for that waits for it → apps/cli/verbs/ready.ts#placeLeft ← see [[docs/tasks]]
    ├── The places a current pre-review calls ✗
    ├── The doubts said on it whose lines were edited since, which its reviewer would never read → apps/cli/verbs/ready.ts#lostIn
    ├── The notes open on the change, in any session
    └── Apart from what's left, passing or not: the code that needs no node, counted by rule and by kind, then each file its agent excused, with why → apps/cli/verbs/ready.ts#spared
          then how many nodes only their chips changed in, one check for the reviewer (ADR-169)
```

## The flows and the flags

The review compares the branch against where it left `main`, its merge base: changes `main` got since are not the PR's. A flag that points at a mistake is fixed before the PR ([[docs/change]]); the rest are answered, each by its id with `treefy flag set`, and the body gives each on its line, `- <flag> → <answer>`.

## Each flag on a line of its own, with the answer kept to it

packages/core/src/body.ts#flagged writes the answer `treefy flag set` kept, or the one an open PR of the change gives already, so a body built again loses none (apps/cli/verbs/review.ts#prPartsOf).

## Flows past half a body's room

GitHub takes at most 65,536 characters in a PR body or a comment (ADR-128). The body holds the docs, in order, while it stays within half that, as `treefy review --body` prints it; the other half is the room for what its author adds: why, the answers, the changed files' tree. The docs past it go in comments, packed in order as many as fit each, each headed `## Flow, continued (<i>/<n>)`, and the body's `## Flow` names them first. A doc is never cut: one whose flows alone pass the limit gets a comment of its own, which GitHub refuses, so split that doc. `treefy review --comments <folder>` writes each as `flow-<i>.md` there and prints its path, nothing when the body holds them all; post each with `gh pr comment <url> --body-file <file>`, and on an update edit each in place.

## A workspace's own PR

A branch across a workspace's repos is one change, and the workspace's own PR answers all of its flags. Its flows would be every repo's again, past GitHub's limit for any real change, so each repo with an open PR of its own for the branch, as `gh pr view` reads it there, is linked in its `## Flow` instead, and its flows are checked in that PR. A repo of the change with no PR of its own still has its flows in the workspace's.

## Ready to merge

The treefy skill has an agent run `treefy ready` each time it finishes a PR's work, after updating the tree docs, so the person never has to ask for the steps one by one: it lists what is left of them, each with the command that settles it, and exits 1 until nothing is. It reads the whole change, as the core reviews it from the workspace's top (packages/core/src/review.ts#review): a branch in every repo that has it, wherever `treefy ready` runs, and a worktree named by its path as `treefy ready` run in it, its branch once it has commits of its own, the entry the app shows for the PR. Each repo's part is checked against its own PR, as `treefy review --body` and `treefy check` read it there: the body is the one `gh pr view` reads for the branch's open PR in that repo, its answers there; without `gh`, GitHub or an open PR, no flag counts as answered. A branch named `412` has its own PR read, never the PR of that number, as `gh` would take it; and a repo on GitHub whose PR `gh` could not read, as on a network that dropped, has that listed as left, in `gh`'s words, since an answer missing there would go unsaid (apps/cli/shared/repo.ts#prOf). A link the change broke in a repo it isn't in is listed too: no PR of it can answer that one, so it stays till it's fixed there or an answer is kept to it (`treefy flag set`). Its flows are current when each doc of the part shows in the body or in a comment headed `## Flow, continued` whole, as `treefy review --body` writes it, with no section after it that only an older copy has; the workspace's own part leaves a repo with a PR of its own to that PR. A PR whose base isn't the integration branch is stacked, and is read as `treefy check` reads its body, `commit:<base>..<branch>`, origin's base, which GitHub compares against, or else the local one: a local base behind origin's would add commits the PR doesn't have. A tour or pre-review is older than the change when a commit after it, in any of the change's repos, does more than change tests or comments or merge what the change goes into as git merges it by itself; an uncommitted change has none. A comment that turns a check off is no comment there, and a merge settled by hand is a change. A branch across a workspace's repos is one change with one tour and one pre-review ([[docs/review]]), so each must have a step in every repo of it: an agent in another repo may have written over that repo's part. A ✗ left on purpose, with why in the body, stays listed. A clean checkout, a branch that stands where its base does and one that only moves its submodules have nothing to walk through, so it says there is nothing to review and passes: run over every repo, a clean answer means what it says.
