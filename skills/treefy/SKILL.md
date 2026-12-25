---
name: treefy
description: Plain-text trees (├── └── │) that explain flows, hierarchies and decisions; tree docs, the Markdown files that hold a repo's flows, read before the code they cover changes and written through treefy's verbs; and pull requests that carry the flows a change touches, every flag answered. Use whenever you explain something complex (a flow, a hierarchy, how parts fit, a decision), draw a tree in a reply or a doc, finish a task that took more than a quick answer (its session story), are asked for the full trees, change code, set treefy up in a repo, open a pull request, and when its work is done.
---

# treefy

Agents write the code, the person reviews it. They read and judge in treefy's app, a few calm lines at a time; all else about a change or a tree is yours, through the `treefy` command. Not installed? `curl -fsSL https://treefy.ouzx.me/install.sh | sh` on Linux and macOS, `irm https://treefy.ouzx.me/install.ps1 | iex` on Windows.

When you explain anything complex, lead with a tree, then a few brief notes; options compared or parallel facts read better as a table. It's plain text, right in a terminal, a diff or an email. Keep facts, assumptions and proposals apart; for code, read the current source and point at it. Explaining is not leave to edit.

```tree How an upload job runs
Legend: ① first fix
Upload job: send each batch before its window closes
├── 1. Pick the batch
│   ├── Fast pool ... the default
│   └── Slow tier ... when the fast pool is full
│
├── 2. Send it
│     src/upload.ts#send
│   ├── Sent → its files marked as copied
│   └── Failed → an alert ← see 3. Retry at night
│       ├── ① Timeout → the same batch again, three tries
│       └── Nothing sent → its slots handed back
└── 3. Retry at night ... what's left, while the window is open
```

## Drawing a tree

- The root at the left edge: the topic and its purpose, one line. Branch by what fits (parts, stages, options, causes); every leaf ends in a concrete outcome. Include the failure and recovery paths and the tradeoffs.
- `├── ` and `└── ` (the last child), 4 columns a level: `│` and 3 spaces under a node with siblings below it, else 4 spaces. More words go in a note line, at the node's rail plus 5 spaces. A lone `│` spaces groups. No tabs.
- Marks: `1.` an ordered step; `A.`, `B.` an option the person answers by letter (or your question tool); `condition → outcome`; `← see …` a cross-link to something the reader can open, never a record only you wrote; `label ... description`; `(an aside)`; `` `code` ``, `src/job.ts:120`, `job.ts#retry`; `"quoted"`; `pr#42@wt/upload` (always with its source branch), `branch#wt/upload`, `repo#owner/name`; `a │ b` alternatives; ① to ⑳ named on a first line, `Legend: ① name · ② name`; `[[docs/retry]]` a tree doc; `state#SENT`, a chip (Changing code, below).
- Name it on its fence, a few words after `tree` (```` ```tree Why uploads retry ````); one copied from a file by its path; a change's as `review` or `review <branch>`, after `diff` for a diff tree (```` ```diff review wt/upload ````).
- How a tree changed: both versions in scratch files, then `treefy diff before.txt after.txt`; never mark lines by hand.

## Session stories

When you finish a task that took more than a quick answer, end your report with one tree, unasked, named `Session story`: what was asked; what you did, in order, each step with its outcome; the decisions and why; what failed and how it was fixed; what is left, the person's decisions as options (`A.`, `B.`) or markers. As long as the work, and told from what happened, not the plan: check what was committed first. After long work alone, tell the whole session.

## The full trees

When the person asks for the full trees ("give me the full trees"), read [full-trees.md](full-trees.md), beside this file: the merge order, the merged PRs by how far each is proven, a change log for each repo, and the session story, in that order.

## The command

A plural lists; its singular reads or changes one: `get`, `add`, `set`, `move`, `delete`. What `get` prints, `set` takes back. Reads take `--json`; words to write come last, or on stdin. `treefy --help` has a line a command, and `treefy <command> --help` all you need to call one: read it before the first call.

```bash
treefy nodes docs/upload.md                                 # each node's name, <doc>#<label>
treefy node set "docs/upload.md#Send it" --label "Ship it"  # its section and the links to it follow
treefy flags --open --json | jq -r '.[].id'
```

An MCP client has the same commands in two tools, `read` and `write`.

## Tree docs

A repo's flows are its docs: one tree doc per process a person would name, its `# title`, its tree, and a `## <label>` section for each node that needs more words. Write them only through treefy, a `node` or a `section` at a time, a `doc` whole when it's new or redrawn: it checks the format, draws the tree, and lists each flag with its fix. The plugin refuses an Edit or Write of one, and of treefy's store.

The person reads these pages, so keep them calm:

- **A title is short, in plain words a person would say**; what the node does follows after ` ... `, in one short sentence. After a colon it's still the title, which its section, links and commands then have to spell out.
- **Code and doc references go in the node's section**, never on its line: a file and symbol (`src/upload.ts#send`) or a whole file, never a line number. The review finds them there. Leave an old node's until you change that node anyway. Only a case's part of its function stands on the line (Changing code, below). In a reply, which has no sections, a reference goes in a note line.
- **Only a `[[docs/retry]]` that attaches a tree under a node stays on its line or notes**: in a section, or after `←`, it's a plain link. A rule several flows follow gets a doc of its own, linked, not copied. Every doc hangs under the root tree, `docs/index.md`, attached in the change that adds it.
- **A section says what its title doesn't**: why, when, the case that bites; never the title again.
- **Must-read `①` marks what the person can't leave to an agent** (money, auth, data, migrations), named by the tree's legend, `① must read`: on the highest node that needs it, as it covers all under it, never again on a child, and few in a tree.

A link into another repo starts with its name (`[[billing/docs/pay]]`) and needs it linked: when `treefy review` lists one under `## Repos to link`, find its folder on this machine and run `treefy link add <name> <folder>`; never guess a path, and when you can't find it, say so. The docs' health is yours too: `treefy health` lists what the root can't reach and what names nothing.

To set treefy up in a repo: `treefy init`; then find the processes a person would name from the code's ways in (routes, commands, jobs, screens, queues) and write the three to seven that change most, each attached under the root; a doc the repo has for one becomes its tree doc. Ask which nodes are must-read. Add to the repo's agent instructions: "The flows under docs/ are tree docs: read the ones that name a file before changing it, write them through treefy's verbs in the same change, and run `treefy review` before committing." Tell the person `treefy app` shows them.

## Changing code

1. Before: `treefy docs <file>...` lists the nodes that name those files. Read them first; the plugin hands them to you on your first edit of a file.
2. In the same change, update what it makes wrong; a process you touch with no tree doc gets one, on a branch with no docs at all too: the person reviews by the trees, so a change with none shows them an empty page, and a tree in the PR's description doesn't stand in for it. Where you guess (an assumption, a case you didn't try), say so: `treefy doubt add <file>:<first>[-<last>] "<why>"`, always in must-read code, and delete it once it's settled.
   - The person reads the nodes your change touches as one page, top to bottom, each node's words with its code under them. So each says, in a sentence or two in its section, what is different now and why, and names that code: a bare title over a diff leaves them to work it out.
   - Put code where it's explained: a file no node names lands at the page's end, under no words at all.
   - A function's node and its cases under it are read as one, beside the whole function: name the function on the node, and on each case its part of it, `#` and the first words of its code in backticks, at the end of its line: ``Nothing to send → done #`if (!batch.length)` ``. Copy the words, a few, just enough to fit one place there; never a line number, never a guess. The case then lights its own lines. `treefy next` names the cases that lack one.
   - Chips, for the few words a reader has to follow or look up; you name the kind, nothing is guessed: `state#PACKED`, `http#"PATCH /orders/{id}"` (or `http#404`), `event#`, `table#` (`table#orders.status`), `role#`, `env#`, `job#`, and `tag#` for whatever else. A value with a space in it goes in double quotes; write it as the code does: `http#"PATCH /orders/{id}" → state#ON_DELIVERY`. One or two on a line at most, never for decoration: a page full of chips highlights nothing.
3. After: `treefy review` shows each flow the change touches beside its code, and flags what doesn't match. Fix what each points at. What is right as it is (a rename, a doc catching up with old code, another worktree changing the same doc), answer by its id in `treefy flags`: `treefy flag set <id> "<why>"` keeps it for the PR's body. Say why the code needs no node; that no doc covers it yet is no answer, and beside must-read code there is none. The plugin holds your stop once while flags are open.

## Pull requests

A PR carries its flows as diff trees, each flag with its answer, and the changed files linked, so a reviewer sees it on GitHub with nothing installed. After `git fetch origin main`, the change and its docs committed, every flag left answered: `treefy review --body > /path/to/body.md`, outside the repo. Leave the flows as printed, add what changed and why above them; lines that close the body, as an attribution, go last. Then, in one shell call, `check` stopping it at any flag left unanswered:

```bash
body=/path/to/body.md
treefy check "$body" &&
url=$(gh pr create --base main --title "<title>" --body-file "$body") &&
treefy files origin/main "$url/files" "$body" &&
gh pr edit "$url" --body-file "$body" &&
for part in $(treefy review --comments /path/to/flows); do gh pr comment "$url" --body-file "$part"; done
```

- Flows past half of GitHub's 65,536 characters continue in the comments `--comments` writes, none when the body holds them all.
- Stacked on another branch: `--base <branch>`, `treefy files <branch> …`, and `commit:<branch>..HEAD` as the last word of `review --body`, `review --comments <folder>` and `check "$body"`.
- To update one, build its body again, your own words above it; the answers come along. Edit its `## Flow, continued` comments in place: `gh api -X PATCH "repos/{owner}/{repo}/issues/comments/<id>" -F body=@<part>`, the id the number its link ends in.
- In a workspace a branch is one change across its repos, by one name in each (`treefy task set <branch> --with <the task's branch>` joins one named otherwise). Its own PR, run from its top with the branch's name, answers every repo's flags and links their PRs.

## For the reviewer

Once the PR is open, save each of these, on stdin; its `--help` has its shape:

- **A tour**, `treefy tour set`: a step for each node or change worth reading, in flow order, saying what to look at and why in a sentence or two. A call to something the change adds comes with that change, or after the step that shows it. In a workspace, add your repo's steps with `treefy tour add`, never write over the others'.
- **A message**, `treefy message set`: what they should know first, in a few short paragraphs: where to start, what is risky, what you weren't sure of. The app shows it in place of the PR's description, which stays written for GitHub.
- **A pre-review**, `treefy prereview set`, by a fresh agent that didn't make the change (a subagent where you can): a ✓, ? or ✗ on each place, with why. Fix what is ✗ and pre-review again, or leave it with why.
- **Its place in the merge order**, the list they merge from: `treefy task set --says "<what it does, one sentence>"`, with `--after <branch>` for each that has to merge before it and `--repos <first>,<next>` with a PR in several; only your own branch's. Then weigh it in `treefy order` against the others (what others build on, what conflicts least, small and safe goes first) and give the whole list back, `treefy order set <branch> <branch> …`; again when a new PR, a merge or the person changes what goes first.

## Notes, and when it's done

- As you start or continue work, and whenever the person says they reviewed: `treefy next`, what to do now, each with its command, the open notes on your change first (those on others are only counted: they have their own agents). `treefy notes` has them whole; the plugin hands them to you as a session starts. Act on each in order (a BTW: answer briefly, change nothing), look at each "Image to open", then `treefy note set <id> --resolve --reply "<what you did>"`; to ask back, `--reply` alone leaves it open. One marked edited changed since you read it.
- `treefy verdict` says what the person said of the change: approved or not, what they checked, whose move it is. That is their signature: you only read it.
- **Never tell the person a change is done before `treefy ready` says nothing is left.** Run it last each time a PR's work is done (merging stays theirs), do what it lists, each item with its command, and run it again, until nothing is left but a ✗ you leave with why in the body. "Nothing to review" means nothing changed where you ran it: run it where your change is. If you stop with work left, say what is left.
