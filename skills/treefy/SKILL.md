---
name: treefy
description: Plain-text trees (├── └── │) that explain flows, hierarchies and decisions; tree docs, the Markdown files that hold a repo's flows, read before the code they cover changes and written through treefy's verbs; and pull requests that carry the flows a change touches, every flag answered. Use whenever you explain something complex (a flow, a hierarchy, how parts fit, a decision), draw a tree in a reply or a doc, finish a task that took more than a quick answer (its session story), are asked for the full trees, change code, set treefy up in a repo, open a pull request, and when its work is done.
---

# treefy

A tree is plain text drawn with box characters. Viewers make it interactive, but the text is the source: it must read right in a terminal, a diff or an email. When you explain anything complex (a flow, a hierarchy, how parts fit, a decision), lead with a tree, then a few brief notes; comparing options or listing parallel facts reads better as a markdown table. Keep facts, assumptions and proposals apart, and for code, read the current source and point at it. Explaining is not leave to edit.

```tree How an upload job runs
Legend: ① first fix · ② second fix
Upload job: send each batch to storage before its window closes
├── 1. Pick the batch → `nextBatch()` (src/upload.ts:42)
│   ├── Fast pool ... the default
│   └── Slow tier ... when the fast pool is full
│
├── 2. Send it
│   ├── Success → mark files copied
│   └── Failed → alert ← see 3. Nightly retry
│       ├── ① Timeout → retry the same batch (3 tries)
│       └── ② Nothing sent → slots handed back
│             (spare → placeholder; real → requeued)
└── 3. Nightly retry: every placeholder while the window is open
```

Every step below runs the `treefy` command. If it isn't installed, install it, with the app beside it: `curl -fsSL https://treefy.ouzx.me/install.sh | sh` on Linux and macOS, `irm https://treefy.ouzx.me/install.ps1 | iex` on Windows.

## Drawing a tree

- Root it at the left edge: the topic and its purpose, one line. Branch by what fits (parts, stages, options, causes); every leaf ends in a concrete outcome. Include the failure and recovery paths and the tradeoffs.
- `├── ` and `└── ` (the last child), 4 columns a level: `│` and 3 spaces under a node with siblings below it, else 4 spaces. A node too long for one line goes on in a note line, at its rail plus 5 spaces. A lone `│` spaces groups. No tabs.
- Marks: `1.` an ordered step; `A.`, `B.` an option the person answers by letter (or your question tool, when you have one); `condition → outcome`; `← see …` a cross-link to something the reader can open, never a record only you wrote; `label ... description`; `(an aside)`; `` `code` ``, `src/job.ts:120`, `job.ts#retry`; `"quoted"`; `pr#42@wt/upload`, `branch#wt/upload`, `repo#owner/name` a pull request (always with its source branch after `@`), branch or repo, drawn with its icon; `a │ b` alternatives; ① to ⑳ named on a first line, `Legend: ① name · ② name`; `[[docs/retry]]` a tree doc.
- Name it on its fence, a few words after `tree` (```` ```tree Why uploads retry ````); a tree copied from a file by the file's path (```` ```tree docs/upload.md ````); a change's as `review`, or `review <branch>`, after `diff` for a diff tree (```` ```diff review wt/upload ````). Write each line as a person would say it, short and plain.
- To show how a tree changed, write both versions to scratch files and run `treefy diff before.txt after.txt`; never mark lines by hand.

## Session stories

When you finish a task that took more than a quick answer (you changed files, tracked down a problem, worked through several steps), end your report with one tree, unasked, named ```` ```tree Session story ````: what was asked; what you did, in order, each step with its outcome; the decisions made and why, and what failed and how it was fixed; what is left, the decisions still the person's as options (`A.`, `B.`) or legend markers. Keep it as long as the work, and tell it from what happened, not from the plan: check what was committed before you say it's done. After long work the person left you to do alone, tell the whole session.

## The full trees

When the person asks for the full trees ("give me the full trees"), answer with this set, in this order, each tree in a fence of its own, and few words around them:

1. ```` ```tree Merge order ````, when a pull request is open in any of the repos: a numbered node for each piece of work, in the order `treefy order` gives (arranged by you first, if nobody has), with what it does in one sentence; its pull requests under it (`pr#42@wt/upload`), and what it waits for (`← after 1`). With none open, one line says so in place of the tree.
2. ```` ```tree Validation of the merged PRs ````, when work of the session reached a main branch, whoever merged it: is it live, and does it work? Settle what you can yourself first, by reading alone: the deploy's result, logs, numbers, real records, as far as the person already lets you into production, and never by changing anything there. Then each change goes in one group, by how far it's proven; a group with none is left out:
   - All together: which releases went out and how they went, what is down or still on an older version, whether anything new breaks.
   - Proven in production: the real case that proves it, what was seen and when. A merge, a deploy or a test proves nothing here.
   - No trouble, but its own case hasn't been seen yet: what you looked at, and since when.
   - Checked before the merge: where, and on what data. A test plan nobody ticked is no check.
   - Not tried yet, as far as you can see: the steps for the person, `Legend: ① try it by hand` on them, first the one that would hurt most. Each step is where to go, what to do → what they should see, and what they'd see if it's broken; take them from the code, as a PR's own test plan can miss the case. Say which step writes real data, reaches a customer or costs money, and give one that only reads where there is one.
   - Can't be judged yet: what it waits for, a release, a switch, another pull request.
   - Nothing to validate: docs, tests.

   A node is a change its user would name, then its pull request (`→ api pr#42@wt/upload`; one pushed without one, its commit), its evidence in a note line below: a pull request of several changes has a node for each, and one change merged to several branches a single node, judged where production runs. What you didn't look at or couldn't find, say so; where more access would settle some, ask for it once, after the trees. With nothing merged, one line says so.
3. ```` ```tree Change log of <repo> ````, one for each repo the session changed: what is different now for whoever uses it, grouped by the parts they know, never by commit or file; what was removed; and where it stands: released and in which version, pushed, or only on this machine.
4. ```` ```tree Session story ````, of the whole session, as above.

Read them from the repos as they stand, not from memory: `git log`, `git status`, `gh pr list`, `gh pr list --state merged` and `gh release list` in each repo the session touched. A deploy's result is often on the merge commit alone: `gh api repos/{owner}/{repo}/commits/<sha>/status`, and a cancelled one may have gone out with the next.

## Tree docs

A repo's flows are its docs: one tree doc per process a person would name, its `# title`, its tree, and a `## <label>` section for each node that needs more words. Write them only through treefy, which checks the format, draws the tree as Tidy does, and lists each flag the review raises with its fix; the treefy plugin refuses an Edit or Write of a tree doc, and of treefy's store:

- `treefy doc add <path> "<title>"` and `treefy doc edit <path> [--title "<title>"]`, the whole tree on stdin; `treefy section set <path>#<label>`, the words on stdin (`<path>#` for the root's words; none removes them). A title alone, or no words, wants `</dev/null`. MCP's `doc` and `section` do the same.
- A node is something a person would name. Point it at its code by file and symbol (`src/upload.ts#send`) or whole file, never by line; its details go in its section. A rule several flows follow gets a doc of its own, linked, not copied.
- `[[docs/retry]]` in a node's words attaches that doc under it. A link into another repo starts with its name (`[[billing/docs/pay]]`) and needs that repo linked: when `treefy review` lists one under `## Repos to link`, find its folder on this machine and run `treefy link <name> <folder>`; never guess a path, and when you can't find it, say so.
- Mark what the person can't leave to an agent (money, auth, data, migrations) must-read: `Legend: ① must read` first in the tree, `①` on those nodes. Their changes are read first, one at a time.
- Every doc hangs under the root tree, `docs/index.md`, attached in the change that adds it.

To set treefy up in a repo, run `treefy init`: the root tree, a first flow and the store. Then find the processes a person would name from the code's ways in (routes, commands, jobs, screens, queues) and write the three to seven that change most, each attached under the root; a doc the repo has for one becomes its tree doc. Ask which nodes are must-read. Add to the repo's agent instructions: "The flows under docs/ are tree docs: read the ones that name a file before changing it, write them through treefy's verbs in the same change, and run `treefy review` before committing." Tell the person `treefy app` shows them.

When you change code:

1. Before: `treefy docs <file>...` lists the tree docs whose nodes name those files, with those nodes. Read them first; the plugin hands them to you on your first edit of a file.
2. In the same change, update what it makes wrong, through the verbs; a process you touch with no tree doc gets one. Where you guess (an assumption, a choice you couldn't check, a case you didn't try), say so: `treefy doubt <file>:<first>[-<last>] "<why>"`, always in must-read code; `treefy doubt --drop <id>` once it's settled.
3. After: `treefy review` shows each flow the change touches beside its code, and flags what doesn't match: fix what each points at. What is right as it is (a rename, a doc catching up with old code, another worktree changing the same doc) is answered in the PR body. The plugin holds your stop once while flags are open.

## Pull requests

Every PR you open carries the flows it changes as diff trees, the flags each with your answer, and the changed files linked to their hunks, so a reviewer sees it on GitHub with nothing installed. Against `main`, after `git fetch origin main`:

1. Commit the change and its tree docs, reviewed until only flags to answer are left.
2. `treefy review --body > /path/to/body.md`, outside the repo, writes `## Flow`, `## Flags` and `## Changed files`. Leave the flows as printed, add what changed and why above them, and answer each flag on its line: `- <flag> → <answer>`. Lines that close the body, as an attribution, go last.
3. In one shell call, `check` stopping it at any flag left unanswered:

   ```bash
   body=/path/to/body.md
   treefy check "$body" &&
   url=$(gh pr create --base main --title "<title>" --body-file "$body") &&
   treefy files origin/main "$url/files" "$body" &&
   gh pr edit "$url" --body-file "$body" &&
   for part in $(treefy review --comments /path/to/flows); do gh pr comment "$url" --body-file "$part"; done
   ```

   GitHub takes at most 65,536 characters in a body: flows past half of that continue in comments, which `treefy review --comments <folder>` writes, a file each, nothing when the body holds them all. In a workspace, run these from its top with the branch's name: its PR answers the whole change's flags and links each repo's own PR for their flows.

A PR stacked on another branch: `--base <branch>`, `treefy review --body commit:<branch>..HEAD` (and `--comments <folder> commit:<branch>..HEAD`), `treefy check "$body" commit:<branch>..HEAD` and `treefy files <branch> …`. To update a PR, rebuild its body the same way, keeping the answers that still hold, and edit its `## Flow, continued` comments in place with the new parts: `gh api -X PATCH "repos/{owner}/{repo}/issues/comments/<id>" -F body=@<part>`, the id the number its link ends in.

## Notes, tours and pre-reviews

- When you start or continue work, and whenever the person says they reviewed, run `treefy next`: what to do now, a line each with the command that settles it, the open notes on your change first (those on other changes only counted: they have their own agents), then the change's doubts and what `treefy ready` lists. The open notes come from `treefy notes`, oldest first, with where each points; the plugin hands them to you as a session starts. Act on each in order (a BTW note: answer it briefly, change nothing), then `treefy notes --resolve <id> --reply "<what you did>"`; a note marked edited changed since you read it. A line "Image to open: <path>" is a picture the person pasted: look at it before you act.
- After you open a PR, save a tour with `treefy tour --write -`, the tour on stdin (a heredoc): in flow order, one step per node or change worth reading, why it's there and what to check. Keep a step's code whole: a call to something the change adds comes with that change, or after the step that shows it.
- Then save a review message with `treefy message --write -`, on stdin: what the person reviewing in treefy should know first, as Markdown, in a few short paragraphs (where to start, what is risky, what you weren't sure of). The app's PR view shows it in place of the PR's description, which stays written for GitHub; it never goes there.
- Then have a fresh agent, one that didn't make the change (a subagent where you can), pre-review it by its flows: the same shape, each step headed `## ✓ <title>` (fine to skim), `## ? <title>` (worth a look) or `## ✗ <title>` (wrong) with why, the whole change judged in the `# title`, saved with `treefy prereview --write -`. Fix what is ✗ and pre-review again, or leave it with why.
- Last, give it its place in the merge order, the list the person merges from: `treefy task --says "<what it does, one sentence>"`, with `--after <branch>` for each branch that has to merge before it (what its PRs are stacked on is known already) and, with a PR in several repos, `--repos <first>,<next>`. Say only your own branch's, again when what it waits for changes. Then arrange the list: `treefy order` prints every open PR's work with its size, commits, what it merges after and whose lines it changes too; weigh yours against the others (what others build on, what conflicts least, what is small and safe goes first), and give the whole order back with `treefy order <branch> <branch> …`, the first to merge first. Do it again when a new PR, a merge or a word from the person changes what should go first.
- One task is one branch name, in every repo it touches. A branch named otherwise joins it: `treefy task <branch> --with <the task's branch>`.

````markdown
# Send only full batches

Storage refused empty batches, so the job stops sending them.

## send it
at: docs/upload.md › send it
code: src/upload.ts#send

It returns before the upload when the batch is empty. Check that a batch of one still goes out.
````

`at:` names a tree doc and a node by its label, `code:` a file with `:<first>-<last>` or `#<symbol>`, from your repo's top (from the workspace's top where that's ambiguous); both are optional. Each write checks the tour against the change and lists every problem, saving nothing; with no `--write`, `tour` and `prereview` print the saved one.

## When a PR's work is done

Never tell the person a change is done before `treefy ready` says nothing is left: run it as your last step, each time a PR's work is done (merging stays the person's), after updating the tree docs it made wrong, and do what it lists, each item with the command that settles it: a change no flow explains, open flags, a body whose flows are out of date, a tour or a pre-review missing or older than the last commit, no line or no place in the merge order, the places called ✗, open notes. Run it again until nothing is left but a ✗ you leave with why in the body. "Nothing to review" means nothing changed where you ran it: run it where your change is. In a workspace, a branch is one change across its repos: add your repo's steps to the saved tour (`treefy tour` prints it) instead of writing over the others'. Then tell the person the PR is ready.

The person reviews by the trees, so a change with none shows them an empty page. Where no tree doc covers the code you change, on a branch that has no docs at all too, draw the flow it's part of in the same change: a node a step, each naming its code. A tree in the PR's description doesn't stand in for it, and "no tree doc covers it yet" is no answer to a flag. If you stop with work left, say what is left.
