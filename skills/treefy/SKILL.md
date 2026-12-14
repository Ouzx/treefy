---
name: treefy
description: Rules for the plain-text trees (├── └── │) that explain flows, hierarchies and decisions; for tree docs, the Markdown files that hold a repo's flows as its docs, read before the code they cover changes and updated with it; and for pull requests, whose body carries the flows a change touches, their changes marked, with every flag answered. Use whenever you explain something complex (a flow, a hierarchy, how parts fit, a decision), whenever you draw a tree in a reply or a doc, when you finish a task that took more than a quick answer (its session story), before you change code, when the person asks to set treefy up in a repo, every time you open a pull request, and when its work is done.
---

# treefy

A tree is plain text drawn with box characters. treefy renders it as an interactive view (folding, search, colored marks), but the text stays the source of truth: it must read right in a terminal, a diff or an email. Never add markup that plain text can't carry.

When you explain anything complex, in a reply or a doc (a flow, a hierarchy, how parts fit, a decision), lead with a tree, then a few brief notes. Comparing options, mapping items to attributes or listing parallel facts reads better as a markdown table. Keep facts, assumptions and proposals apart, and for code, read the current source and point at it. Explaining is not leave to edit.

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

The steps below run the `treefy` command. If it isn't installed, install it, with the app beside it: `curl -fsSL https://treefy.ouzx.me/install.sh | sh` on Linux and macOS, `irm https://treefy.ouzx.me/install.ps1 | iex` on Windows.

## What goes in

- Root it at the left edge: the topic and its purpose.
- Branch by whatever fits (parts, stages, options, causes); every leaf ends in a concrete meaning or outcome.
- Number ordered steps (`1.` at the start of a node) and write decisions as `condition → outcome`.
- To ask the person to choose, use your own question tool when you have one (in Claude Code, the one that shows choices). A tree can lay out the options for a decision, each labelled `A.`, `B.`, `C.` at the start of its node (`A. Keep 3 quick tries → fewer alerts`); viewers draw each letter as a chip, and the person answers by letter.
- Include the failure and recovery paths and the tradeoffs, not only the happy path.
- Mark with `←` the cross-links a hierarchy would hide, to things the reader can open: another node, a tree doc, a doc people wrote, code. Never to a record only you wrote or the reader has never seen (an ADR you added, a plan file): say the decision in words instead.
- For code, read the current source and point at it: `src/upload.ts:42` or `upload.ts#nextBatch`.

## How it is drawn

The canonical form, which treefy's Tidy would rewrite any tree into:

- Fence a tree as a `tree` block (```` ```tree ````); older docs' `text` blocks still read. Two trees in one block are split by one blank line, each root at the left edge.
- Name the tree on its fence, a few words after `tree`, or after `diff` for a diff tree (```` ```tree Why uploads retry ````): viewers show it as the tree's title, so it needs no sentence before it to say what it is.
- A tree copied from a file of the repo, a tree doc's above all, is named by that file's path from the repo's top instead (```` ```tree docs/upload.md ````): Open in treefy then opens the file in the app, not the tree alone.
- A tree of a change (what you changed, or the flows `treefy review` printed for it) is named `review`, for the change `treefy review` reads where you work, or `review <branch>` (or a worktree or a commit, as `treefy review` takes them), a diff tree after `diff` (```` ```diff review wt/upload ````): Open in treefy then opens that change's review in the app.
- Write each line as a person would say it: start it with a capital letter, keep it short and plain, and leave out what the reader doesn't need.
- Branches `├── ` and `└── ` (the last child). Indent 4 columns: `│` plus 3 spaces under a node with siblings below it, else 4 spaces.
- A node too long for one line continues on a note line: no branch, at the node's rail plus 5 spaces.
- A lone `│` at the rail leaves a gap between groups of siblings.
- A tree's lone root stands for its whole flow: in a review, picking it covers every change its tree explains; any other node covers its own line. So write the root as the flow's one-line summary, and put each code reference on the node that does that work, not on the root.
- No tabs, no trailing spaces.

## Marks

Marks change how a line looks, never its words. A line reads `[step] [label ... ] condition → outcome [← cross-link]`.

| Write | For |
| --- | --- |
| `condition → outcome → next` | a decision or a step's result |
| `text ← see the retry branch` | a cross-link, to the end of the line |
| `label ... description` | label and description pairs: siblings' dots line up, the longest label gets 3 |
| `(an aside)`, after a space | a muted aside; `confirm(input)` stays plain text |
| `` `code` ``, `src/job.ts:120`, `job.ts#retry` | code, and code references that open the source |
| `"quoted"` | a literal string |
| `landed: read it │ not landed: send it` | alternatives, a `│` with a space each side |
| ① to ⑳, named on a first line `Legend: ① name · ② name` | markers a reader can filter by (a fix, a round, an owner) |
| `#42`, `90210` | references and long numbers |
| `[[docs/retry]]`, `[[docs/retry#send it]]` | a link to another tree doc by its path from the repo root, `.md` left out, or to one node in it by its label (see Tree docs) |

To show how a tree changed, don't mark lines by hand: write both versions to scratch files and run `treefy diff before.txt after.txt`, which marks exactly the lines that changed.

## Session stories

When you finish a task that took more than a quick answer (you changed files, fixed or tracked down a problem, worked through several steps), end your report with a session story, unasked: one tree, named on its fence (```` ```tree Session story ````), of the work since the person asked for it. Skip it for a question answered from what you know, a lookup or a one-line change. After long work the person left you to do on your own (a list of tasks, hours of work, the person away from the screen), tell the whole session from its start.

- What was asked, then what you did, in order, each step with its outcome.
- The decisions made along the way and why, the person's and yours, and what failed and how it was fixed.
- What is left: what isn't done or checked, and the decisions that are still theirs, laid out as options (`A.`, `B.`) or marked with a legend marker they can filter by (`Legend: ① decided · ② still yours`).

Keep it as long as the work: a few lines for a small fix, more for a long session. Tell it from what happened, not from the plan: check what was committed or changed before you say it's done. It is the story of the work, not the repo's flows: bring a tree doc's tree in only when the person asks for it or the work changed it.

## Tree docs

A repo's flows are its docs, one tree doc per process a person would name. A tree doc is a Markdown file: its `# title`, the tree in a `tree` fence right under it, then a `## ` section for each node that needs more words, headed with the node's label (its words before `...`, `→` or `←`, without step number, markers or asides).

````markdown
# Uploads

```tree
Upload job: send each batch before its window closes
├── 1. pick the batch → src/upload.ts#nextBatch
└── 2. send it → src/upload.ts#send ← see [[docs/retry]]
```

## send it

Up to 5 uploads at once; a failure retries by the rules in the other doc.
````

- A node is something a person would name; its details go in its section. Tables, state machines and reasons stay as tables or prose there.
- Point at code by file and symbol (`src/upload.ts#send`) or by whole file; line numbers go stale.
- A rule more than one flow follows gets its own tree doc, linked, not copied.
- A node whose own words hold `[[path]]` (or `[[path#label]]`, or `[[path|words to show]]`) attaches that tree doc: viewers open it in place under the node. A link after `←` stays a plain link. A node that only attaches trees is navigation and needs no code behind it.
- A link into another repo starts with that repo's name: `[[billing/docs/pay]]`. When a doc points into another repo, link it to the project with `treefy link <name> <path>` (`treefy link` lists them), so the link opens in the app and the review checks it there. The links are kept out of the repo, for this project only.
- `treefy review` names each repo the docs link into that isn't linked yet, under `## Repos to link`. Link each yourself: find that repo's folder on this machine (a folder of that name beside the repo, or one of its workspace's submodules), check it is that repo, and run `treefy link <name> <its folder>`. Never guess a path: when you can't find it, say so, and the person links it in the app (Settings → Linked repos) or dismisses it there.
- Mark what the person can't leave to an agent (money, auth, data, migrations) must-read: a legend line in the tree's fence, `Legend: ① must read`, and `①` on those nodes. Their changes, and those of every node under them, are read first and checked one at a time.
- The root tree is `docs/index.md` (or `index.md`): create it with a repo's first tree doc. Every tree doc hangs under a node the root reaches: a new one is attached in the same change that adds it. Without a root doc, nothing checks reach.

### Setting treefy up in a repo

When the person asks you to set treefy up in a repo, or a repo you work in has no tree docs and they want them:

1. Find the processes a person would name: read the code's ways in (routes, commands, jobs, screens, queues, scheduled work) and list the processes they start. Ask about the ones you can't tell apart.
2. Start with the few flows that change most, three to seven, not every file: a tree doc each under `docs/`, drafted from the code. Its title, the tree in a `tree` fence, each node pointing at its code by file and symbol, and a section for each node that needs more words. A doc the repo already has for a process becomes its tree doc, and the old one goes.
3. Write the root tree, `docs/index.md`: the repo in a few areas, each node attaching its tree docs (`[[docs/upload]]`), so every doc hangs under it. Ask the person which nodes are must-read, and mark them.
4. Run `treefy docs` (every tree doc, with its title) and `treefy review` until no flag is left but the ones you'd answer, then commit the docs on their own.
5. Add a line to the repo's agent instructions (`CLAUDE.md`, `AGENTS.md`) so every agent keeps them true: "The flows under docs/ are tree docs: read the ones that name a file before changing it, update them in the same change, and run `treefy review` before committing."
6. Tell the person they can open it with `treefy app`, which shows the repo's flows and every change by them.

From then on, each change keeps them true, as below, and a process you touch that has no tree doc yet gets one.

When you change code:

1. Before: `treefy docs <file>...` lists the tree docs whose nodes name the files you will touch, with those nodes. Read those docs first. With no files, it lists every tree doc.
2. In the same change, update the nodes, sections and references it makes wrong. A process you touch that has no tree doc gets one, drafted from the code (and from its old doc, which the tree doc replaces). A typo or a version bump touches no process.
   Write tree docs through treefy, never as files: `treefy doc edit <path>` (the tree on stdin; `--title <title>` for its title), `treefy section set <path>#<label>` (the words on stdin; `<path>#` for the root's), `treefy doc add <path> <title>` for a new one, or MCP's `doc` and `section`; the treefy plugin enforces it.
   Where you guess as you go (an assumption, a choice you couldn't check, a case you didn't try), say so: `treefy doubt <file>:<first>[-<last>] "<why>"`. The person reads it first, on the change that adds those lines, and the PR body carries it. `treefy doubt` lists the change's; `treefy doubt --drop <id>` removes one you've since settled. Always in must-read code.
3. After: `treefy review` shows each flow the change touches beside its code, and flags what doesn't match. It reviews the current branch's own commits, or the uncommitted changes before its first; a word names another branch, worktree or commit. Fix what the flags point at:
   - a change no node explains → point the node that explains it at the code, or add that node
   - a node change with no code behind it → point the node at its code
   - a stale reference → point it at what is there now; a link into a repo not linked → link that repo (above)
   - a section that names no node → head it with its node's label
   - a tree doc the root can't reach → attach it under a node

   What is right as it is (a rename, a doc catching up with old code, another worktree changing the same doc) is answered in the PR body.

With the treefy plugin installed, your first edit of a file brings these nodes to you, and your stop is held once while the change has open flags.

## Pull requests

Every PR you open carries the flows it changes, so a reviewer sees the change on GitHub with no extension: each tree doc's tree as a `diff` block, added lines green and removed lines red, with the sections that changed; the flags, each with your answer; and the changed files as a tree, each linked to its hunk. The steps take `main` as the branch the PR merges into. The review compares against where the branch left `main`, so run `git fetch origin main` first.

1. Commit the change and its tree docs, and review it (above) until its flags are only ones to answer.
2. Write the body in a scratch file outside the repo: `treefy review --body > /path/to/body.md` writes `## Flow` (each tree doc the change touches or that explains its code, its changes marked), `## Flags` and `## Changed files`. Leave the flows as printed. Above them, add what changed and why in a few sentences. Answer each flag on its line: `- <flag> → <answer>`. Lines that close the body, such as an attribution line, go at the end.
3. Check that every flag is answered, open the PR, put the changed files, linked into its diff, under `## Changed files`, and update the body, in one shell call:

   ```bash
   body=/path/to/body.md
   treefy check "$body" &&
   url=$(gh pr create --base main --title "<title>" --body-file "$body") &&
   treefy files origin/main "$url/files" "$body" &&
   gh pr edit "$url" --body-file "$body"
   ```

   `check` stops it there, naming each flag the body leaves unanswered.

   A PR stacked on another branch merges into that branch, not `main`: give `gh pr create --base <branch>`, and check the body against the commits since it, as review takes a word: write the body with `treefy review --body commit:<branch>..HEAD`, `treefy check "$body" commit:<branch>..HEAD`, and list the files with `treefy files <branch> "$url/files" "$body"` (not `origin/main`), so `treefy ready` finds the body current.

Updating a PR you opened: rebuild the body the same way, keep the answers that still hold, and `gh pr edit` it.

## Notes and tours

In the treefy app (`treefy app`) the person reviews in a session: notes, questions and references for you, in the order they wrote them, each on a node of a tree doc, a change, lines of a file, a flag, or on nothing. The session open on their screen is the one `treefy notes` reads, so they never pass you an id. Sessions and the tours you write are kept in the outermost repo, so they reach you in a submodule or a worktree of one.

- When you start or continue work, and whenever the person says they reviewed, run `treefy notes`: the open notes of the session they have open, oldest first, with where each points (`--session <id>` reads one they name; its file is `.git/treefy/sessions/<id>.json`). A note marked BTW is a side question: answer it briefly in its reply, change nothing for it, and carry on with what you were doing. Act on each in order, then resolve it with what you did, which they read beside their note: `treefy notes --resolve <id> --reply "<what you did>"`.
- When a change is ready for review, after you open its PR, save a tour with `treefy tour --write -`, the tour on stdin (a heredoc), with no file to write first. Walk the reviewer through the change in flow order, one step per node or change worth reading: why it is there, and what to check. Keep a step's code whole: a step that shows a call to something the change adds shows that change too, or comes after the step that does, never the call alone.
- Then have it pre-reviewed by a fresh agent, one that didn't make it (a subagent where you can start one): it reads the change by its flows (`treefy review`, the tree docs, the code) and judges each changed node, and code no node explains, as a tour step headed `## ✓ <title>` (fine to skim), `## ? <title>` (worth a look) or `## ✗ <title>` (wrong), its place in `at:` or `code:` under it and why in a sentence or two, the whole change judged in the `# title`. It saves it with `treefy prereview --write -`, on stdin. The person reads the ✗ and ? first and skims the ✓. Fix what is ✗ and pre-review again, or leave it with why.

````markdown
# Send only full batches

Storage refused empty batches, so the job stops sending them.

## send it
at: docs/upload.md › send it
code: src/upload.ts#send

It returns before the upload when the batch is empty. Check that a batch of one still goes out.

## the nightly retry
code: src/retry.ts:12-30

A batch skipped is no failure, so nothing retries it.
````

Under a step's heading, `at:` names a tree doc and one of its nodes by its label, and `code:` a file, with `:<first>-<last>` or `#<symbol>`; both are optional. Write paths from your repo's top; where the workspace's top repo has the same path, or several files end with it, write it from the workspace's top (`lib/src/upload.ts`). `tour --write` checks the tour against the change and the tree docs, and lists every problem without saving it. `tour` with no `--write` prints the saved tour, to edit and write again.

## When a PR's work is done

Each time you finish the work on a PR and it is ready to merge (merging stays the person's), update the tree docs the change made wrong, then run `treefy ready`. It lists at once everything treefy still asks of the change, each with the command that settles it: flags neither fixed nor answered in the PR's body, a body whose flows are out of date, a tour or pre-review missing or older than the last commit, the places the pre-review calls ✗, and the notes left open on it. It reads the whole change wherever you run it, or name the branch or the worktree's path: in a workspace, a branch is one change across every repo that has it, each repo's flags answered in its own PR, with one tour and one pre-review that need a step in each repo, so add your repo's steps to the saved ones (`treefy tour` prints the tour) instead of writing over the others'. Do each and run it again until it says nothing is left; a ✗ you leave, with why in the PR body, is the one item it may still list. Then tell the person the PR is ready.
