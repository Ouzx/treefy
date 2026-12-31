<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/media/readme/banner-dark.webp">
    <img alt="treefy" src="apps/web/public/media/readme/banner-light.webp">
  </picture>
</h1>

<p align="center">
  <b>Review what your agents change, flow by flow.</b><br>
  Each repo keeps its flows as plain-text trees beside the code they explain,<br>
  and a review reads a change by the flows it touches, not as files A to Z.
</p>

<p align="center">
  <a href="https://github.com/Ouzx/treefy/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/Ouzx/treefy?label=release&color=0068e0"></a>
  <a href="https://github.com/Ouzx/treefy/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Ouzx/treefy/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/github/license/Ouzx/treefy?color=1a7f37"></a>
</p>

<p align="center">
  <a href="https://treefy.ouzx.me">Website</a> ·
  <a href="#install">Install</a> ·
  <a href="https://treefy.ouzx.me/try">Try it in your browser</a> ·
  <a href="FORMAT.md">The tree format</a> ·
  <a href="docs/index.md">Docs</a>
</p>

<p align="center">
  <a href="https://cdn.jsdelivr.net/gh/Ouzx/treefy@main/apps/web/public/media/readme/film.mp4"><img alt="A few seconds of treefy's launch film, silent: a light runs down the tree of a change, step by step, to the one its agent calls wrong. Press it to watch the film" src="apps/web/public/media/readme/film.webp"></a><br>
  <a href="https://cdn.jsdelivr.net/gh/Ouzx/treefy@main/apps/web/public/media/readme/film.mp4">▶ Watch the film</a>, 31 seconds, with sound
</p>

treefy is a review toolset for code your agents write: the `treefy` command and an app on your machine, installed together, and a Claude Code plugin. A repo keeps its flows as **tree docs**, Markdown files whose first block is a plain-text tree (`├──`, `└──`, `│`) whose nodes name the code behind each step. treefy reads every change by those flows, flags what doesn't match, and keeps what your agent tells you short enough to read. Its Diff tab reviews any PR better than GitHub's, with tree docs or without them: file by file, with your checks, your agent's calls, notes to it, the keys and the verdict. Free under the MIT license, and it runs on your machine.

## The idea

A change isn't a list of files. Adding a feature touches several places at once: a rule here, its caller there, a helper, a test. A review tool lists them file by file, A to Z, and leaves you to work out which belong together and why:

```text
src/log.ts · src/net.ts · src/retry.test.ts · src/retry.ts · src/upload.ts
```

treefy puts each change under the step of the flow it changes, with your agent's reasons beside it:

```tree The same change, by its flow
Retries: a failed send waits, then tries again
├── 1. Wait twice as long each time, 30 s at most → src/retry.ts#delay
│     delay() added; retry() sleeps for delay(attempt), not a second
├── 2. Try again → src/retry.ts#retry
│   └── Offline → wait for the network first → src/net.ts#online
│         online() added; send() waits for it before its first try
└── 3. Give up after five tries → src/upload.ts#send
```

Press a node and every change it explains comes up, in whatever file it sits; check them off and the node is reviewed. The test needs no node. The line in `src/log.ts` that no node explains is listed after the flows, so nothing slips through unread. In the Wizard, your agent's tour sets the order: which change to read first, and why.

## Who it's for

```tree Who treefy is for
Who writes the code, and who reads it?
├── Your agents write it, and you review it → treefy is for you
├── Your agents write it, and nobody reads it → you don't need treefy
└── You write it yourself → you don't need treefy
```

Your agents write the code, you review it. You use the app, for reading and judging alone; everything else about a change or a tree is your agent's, through the command.

Agents rarely slip on syntax or logic now, so reading every line at the rate they write is the wrong job. What's left to check is the shape: what changed, in which flow, and why. Your agent keeps the flows up to date as it writes the code.

## Answers you can read

Agents write a lot: replies that run for paragraphs, docs nobody opens, PR descriptions nobody reads to the end. treefy's skill has your agent lead with a tree and a few brief notes, the shape first and the details under each step:

```tree A reply, as a tree
Why uploads stall on a train
├── 1. The network drops mid-send → five tries spent in seconds, the batch failed
├── 2. Fixed here → each try waits twice as long, 30 s at most
│   └── Offline → wait for the network, spend no try
└── 3. Next PR → keep failed batches queued, resume where one stopped
```

| Where | What your agent writes |
| --- | --- |
| Its replies | A tree for a flow, a hierarchy or a decision, with a decision's options as `A.`, `B.`, `C.` to answer by letter; the plugin draws it to fold and read |
| Your repo | Tree docs: one per flow a person would name, each node pointing at its code, read before the code changes and updated with it; a legend's `must read` marks the nodes you read first, a change at a time |
| Each PR | The flows it changes as diff trees, every flag answered, and its changed files as a tree |

## Install

On Linux and macOS:

```bash
curl -fsSL https://treefy.ouzx.me/install.sh | sh
```

On Windows, in PowerShell:

```powershell
irm https://treefy.ouzx.me/install.ps1 | iex
```

| Way | What you get |
| --- | --- |
| One line, above | The `treefy` command (on Windows, on your PATH; on Linux and macOS in `~/.local/bin`, with the line that adds it to your PATH when it isn't there) and the app in your app menu (with a desktop shortcut on macOS and Windows), each file checked against the release's `SHA256SUMS` first |
| [A release](https://github.com/Ouzx/treefy/releases/latest), by hand | The binary for your OS alone; the app is inside it: run `treefy app` |
| From source | `git clone https://github.com/Ouzx/treefy && cd treefy`, `pnpm install`, `pnpm --filter @treefy/cli build:bin host`: the binary is `apps/cli/dist/treefy-cli`. Or run it from the clone, `bun apps/cli/treefy.ts app`. Needs [Bun](https://bun.sh) and [pnpm](https://pnpm.io) |

The command goes in `~/.local/bin` on Linux and macOS (`TREEFY_INSTALL` picks another folder) and `%LOCALAPPDATA%\Programs\treefy` on Windows; `TREEFY_VERSION` installs another version. The app opens in a window of its own through Chrome, Edge, Brave, Chromium or Vivaldi, else in your default browser.

Then add the Claude Code plugin, at Claude Code's prompt:

```text
/plugin install treefy --marketplace Ouzx/treefy
```

## Start

1. **Open the app** from your app menu, or in a repo:

   ```bash
   cd your-repo
   treefy app
   ```

   With no repo connected yet, it asks for one: a folder, or a GitHub repo by its link. Run it again in another repo and the app already open takes that one too.

2. **No tree docs yet?** The Overview's **Initialize treefy now** leaves your agent a note in the review session to set treefy up, as the skill says: a tree doc for each of the three to seven flows that change most, and the root tree that reaches them. Or ask your agent to set treefy up.

3. **Let your agent work.** It reads the tree docs a change touches, updates them with the code and runs `treefy review` before committing. Then review its change in the app, and leave it notes.

Not ready to install? [The preview](https://treefy.ouzx.me/try) runs the real app in your browser, on [four small sample projects](https://github.com/Ouzx/treefy-samples) in one workspace, with changes to review, one of them over two repos. [treefy itself](https://treefy.ouzx.me/try/treefy) is there too, every flow of it a tree doc. It fits a phone's width, too.

## The app

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/media/readme/tour-dark.webp">
  <img alt="A walk through the app on treefy's samples: what's next and the merge order, a change of two PRs in two repos by its flows, its agent's tour down to a line marked wrong, a note left on it, then the same line in Review and in Diff" src="apps/web/public/media/readme/tour-light.webp">
</picture>

`treefy app` serves the outermost repo around where it starts (a submodule's or a worktree's workspace) and the repos you connected before, at `http://127.0.0.1:8733`. More join from the project switcher: **Browse…** picks a folder in your system's dialog, **GitHub link…** takes a link that `gh` clones once, and a repo with submodules checked out offers to connect them as repos of their own. The first time, it offers a short tour of itself on a made-up repo, the review session included. The pictures here are the app on [treefy-samples](https://github.com/Ouzx/treefy-samples), four small projects made to be reviewed.

### Overview: the project at a look

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/media/readme/overview-dark.webp">
  <img alt="The Overview of the samples: their commits as one wave, a color a repo, the docs, PRs and branches in numbers, each change by whose turn it is, with its flows and lines, and the merge order beside them" src="apps/web/public/media/readme/overview-light.webp">
</picture>

Every branch, worktree and PR in one list, by whose move it waits on: yours, the agent's, ready to merge, in progress, merged lately. Each row says why it sits there, the flows it touches and what's next. Press it and you're reviewing. Around the list, where each branch stands against the base, the recent commits, the repo in numbers, how its tree docs stand and their map, and who has been at work.

### The merge order: every open PR, in the order to merge it

Beside that list: one line for each piece of work, a branch name in every repo of a workspace being one piece, with one sentence on what it does and its PRs in the order they merge. treefy works the order out from what each PR is stacked on, what each agent says its branch waits for, and size; a merge or a new base moves it at once.

### Review: a change by its flows

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/media/readme/review-dark.webp">
  <img alt="Reviewing a change of two PRs in two repos: the tree of both on the left, the node 5. Say what anyone may know picked and marked wrong by a fresh agent, and its words and its code on the right" src="apps/web/public/media/readme/review-light.webp">
</picture>

The whole repo's tree on the left, every doc in its place, what the change leaves alone folded away. Beside it, all the change says and does is one page, a node after another: its words, the changed ones marked, then the code behind them, in whatever file it sits. Pick a node and the page goes to it; scroll the page and the tree comes along. Check a node once you've read it; the count at the top is of files, as GitHub's is. What your agent calls wrong (`✗`), worth a look (`?`) or must-read is marked on its node, and the code no node explains comes last. Anything a node or your agent names, a file, a function, another doc, opens right there over the page, and closes to the same spot. The flags are your agent's to answer, through the command.

### The Wizard: your agent's tour

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/media/readme/wizard-dark.webp">
  <img alt="The Wizard playing an agent's tour of a change: its steps down the side, some marked by a fresh agent, and one open, with its node in its flow, its words and the code it changed" src="apps/web/public/media/readme/wizard-light.webp">
</picture>

The tour your agent wrote with `treefy tour --write`, a step at a time: its words, the node in its flow, and the changes to check. With no tour, the Wizard walks every node with something to review: the pre-review's `✗` and `?` first, then doubts and must-read changes, then the core, its `✓` last. **Mark reviewed, next** marks all of a step.

### The review session: talk to your own agent

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/media/readme/session-dark.webp">
  <img alt="The review session floating over a review: a question the agent answered, a must-fix under it, each with its place in the change, and the box for the next note" src="apps/web/public/media/readme/session-light.webp">
</picture>

treefy runs no model of its own. The review session is how you talk to the agent you already use, from where you review: a must-fix, a question, an FYI or a BTW on a node, a change, some lines, the words of a PR's description, or nothing at all, with an image pasted in where words won't do. Press `F` on what you picked, and a small box opens there; Enter sends it, and you read on. `T` opens the session with every note. Your agent reads the session you have open with `treefy notes`, so you never pass it an id, and answers each note beside yours. A must-fix keeps the change from approval while it's open.

### PRs, Files, Docs and Diff

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/media/readme/prs-dark.webp">
  <img alt="The PR atlas on one repo: its PRs as colored lines off main, one stacked on another with a failing check, its details beside the map" src="apps/web/public/media/readme/prs-light.webp">
</picture>

| View | What it shows |
| --- | --- |
| PRs | Open PRs, drafts, stacks and local branches as lines off the branch they merge into, as a subway map draws them, and what each waits for in words. **Merge when ready**, **Restack** and **Clean up** each ask first and say exactly what will change |
| Files | Every file as VS Code's explorer lists them; blame, a line's history, a peek at a definition and its uses, and a search of the code and its history |
| Docs | The tree docs on a map around the root tree, and each flow to read beside it |
| Diff | Any change file by file, as GitHub's Files changed: Review's cards, checks, calls, expanders, session, keys and verdict, the list of files beside them, no tree docs needed; a repo with none offers to set them up. On a PR, your verdict goes to GitHub as your review, asked first, and a file you checked whole is marked Viewed there |
| Timesheet | How long you read each change, a week at a time, over every project; the change open has its time in the top bar. Counted while the window is in front and you are there, kept on your computer alone |

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/media/readme/files-dark.webp">
  <img alt="Files: a picture as a PR leaves it, the stamp before and after, the files the PR changed dotted in the list" src="apps/web/public/media/readme/files-light.webp">
</picture>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/media/readme/diff-dark.webp">
  <img alt="Diff: a change file by file, what's new since your last check alone, old beside new, a line saying that a change you checked is gone, the files reviewed above, the files' list beside them" src="apps/web/public/media/readme/diff-light.webp">
</picture>

### Keys

The keys are laid out as a game's, the left hand on W A S D and the right on the arrows, and the ones that move, the tree motions, go the same way on every page and in every dialog. Letters match by where they sit, so W A S D stay together on AZERTY or Dvorak. After a key, the pane the keys are on lights up. `?` in the app opens on the dozen a review takes, then lists every key by where it works.

| Key | Does |
| --- | --- |
| `1` to `7` | Overview, Review, Wizard, Diff, then PRs, Files, Docs at the right |
| `W` `S` | Up and down the list at hand: nodes, then a node's changes, its description first; steps, files |
| `A` `D` | Out and in: into a node's changes where you left them, else at its description, and back to the tree |
| `Q` `E` | The tabs of a dialog, and in Files the files or the search |
| `↑` `↓` or `Shift` `W` `S`, `Shift` `↑` `↓`, `←` `→` | Scroll what you read, the right side, whatever side the keys are on: a few lines or a page; the code picked sideways |
| `Space`, `Ctrl` `Space` | Mark what you picked reviewed; mark it not reviewed |
| `Enter` twice, `Backspace` twice | In Review and the Wizard, the whole node or step reviewed; in Diff, every change listed; not reviewed |
| `Shift` `Enter`, `Shift` `Backspace` | The next node or step, the one before; past a flow's end, into the next flow |
| `Enter`, `Esc` | Open a row on Overview and PRs; back out, closing the top layer first |
| `Alt` `W`, `Alt` `S` | The change before or the next; with `Shift`, more of the file above or below what you read, the view staying where it is |
| `Shift` `Space`, `Shift` `Q` | Fold the card picked; what's new since your last check, or all of the change |
| `Alt` `Q`, `Alt` `E` | In Review, the flow before or after |
| `Shift` `←` `→` | The page's main line left or right: between Review's tree and the code, beside the Wizard's steps, Files' list or a map |
| `F`, `T` or `F4` | A note on what you picked, written right there; the review session with every note, `F4` from its text box too |
| `Alt` `T` or `Alt` `N` | A new review session |
| `R`, `Shift` `R` | Approve; request changes; on a PR, sent to GitHub as your review once you say so |
| `G` | The next change whose turn is yours |
| `Shift` `M`, `Shift` `X`, `Shift` `D` | A PR's merge when ready, clean up, review in a worktree, on the PR side and Overview's rows |
| `Shift` `F` | The noise filter: hide what's reviewed, tests, generated files |
| `⌘` `K`, `⌘` `P` or `/` | The box: any view, change, flow, node, file or command; `prs:`, `branches:`, `commits:` and `projects:` narrow it, each found by any of its words (number, title, branch, repo, author, state, label, file), `⌘` `Shift` `P` opens it at its commands |
| `` ` `` twice, three times | The box at `prs:`, to switch to a PR by its name; at `projects:`, to switch the project |
| `⌘` `F` | Find in the page on Review, the Wizard and Diff; elsewhere, search the code |
| `⌘` `Z`, `⌘` `Shift` `Z` | Undo the last mark, resolve or git action, back where it was made; redo |
| `.` | Open VS Code at the line you're on |

`⌘` is `Ctrl` outside a Mac; `Ctrl` `Space` is `Ctrl` on a Mac too, as `⌘` `Space` is the Mac's search.

## Tree docs and the review

A tree doc is a Markdown file whose first block after its title is a tree. A node names the code behind it, a file, a symbol or a line; a `[[wikilink]]` opens another tree doc in place under the node; a `## ` section holds the words a node needs, headed by its label.

````markdown
# Uploads

```tree
Upload job: send each batch before its window closes
├── 1. pick the batch → src/upload.ts#nextBatch
└── 2. send it → src/upload.ts#send ← see [[retry rules]]
```

## send it

Up to 5 uploads at once; a failure retries by the rules in the other doc.
````

The root tree, `docs/index.md` (or `index.md`), reaches every other doc.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/media/readme/docs-dark.webp">
  <img alt="The atlas of the samples' tree docs: the root tree in the middle, a branch for each repo, the docs a change touches ringed and the paths to them lit" src="apps/web/public/media/readme/docs-light.webp">
</picture>

`treefy review` links each hunk to the nodes whose code it changes, by symbol or by path, draws each flow the change touches as a diff tree:

```diff
 Upload job: send each batch before its window closes
 ├── 1. Pick the batch
+│     newest first, 20 at most
 ├── 2. Send it
+└── 3. Mark them sent
```

and flags what doesn't match:

| Flag | When |
| --- | --- |
| unexplained | A change to code links to no node; tests, Markdown, styles, generated files, imports and version bumps need none |
| unbacked | A node added, removed or changed has no code change behind it |
| stale | A reference names a file, symbol, line, tree doc or node that isn't there |
| orphan | A section names no node |
| unreachable | The root tree can't reach a tree doc |
| overlap | Another worktree changes a node this change changes, in another way |

A flag that points at a mistake gets fixed; the rest are answered, each by its id with `treefy flag set`, and the PR's body gives the answers; `treefy check` fails a body that leaves one out. The format, the review and every rule, each with its test, are in [FORMAT.md](FORMAT.md).

## The CLI

A plural lists, and its singular reads or changes one thing: `get`, `add`, `set`, `move`, `delete`. What `get` prints, `set` takes back. A command that reads takes `--json`, words to write come last or on stdin, and a node goes by `<doc>#<label>`, so one command's output feeds the next. `treefy --help` has them all, and `treefy <command> --help` how to call one.

```bash
treefy node set "docs/upload.md#Send it" --label "Ship it"   # its section and every link to it follow
treefy flags --open --json | jq -r '.[] | "\(.id) \(.text)"'  # what to fix or answer, by id
treefy tour get "Ship it" | sed 's/five/ten/' | treefy tour set "Ship it"
```

| Command | What it does |
| --- | --- |
| `docs [<file>...]` | Every tree doc, or the ones whose nodes name these files, with those nodes |
| `doc`, `nodes`, `node`, `section` | A tree doc, one node of it, or a node's section: read, add, change, rename, move or delete it, checked and drawn as Tidy draws it. `doc merge` settles docs in conflict by their nodes. A renamed or moved node takes its section along, and the links to it follow; so do those to a doc that moves. The review's flags on what it wrote are listed, each with its fix |
| `health` | How all the docs stand: what the root can't reach, what names nothing, what two changes write |
| `link` | The repos this project's docs link into: `[[billing/docs/pay]]` opens `docs/pay.md` in the repo linked as `billing`. Kept for the project, out of its repo |
| `init` | Sets treefy up in a repo with no tree doc: the root tree, a first flow and the store |
| `next` | What to do now: the open notes on the change, its doubts and what `ready` lists, each with the command that settles it |
| `ready` | What's left before the whole change is ready to merge, in each repo it spans: open flags, a body out of date, the tour and the pre-review, its place in the merge order, open notes. Exit 1 until nothing is |
| `review` | A change by its flows, as below; `--body` prints a PR's body, `--comments <folder>` writes what goes past its room |
| `flags`, `flag` | What doesn't match, each by its id, and the answer your agent keeps to it for the PR's body |
| `doubts`, `doubt` | Where the agent was unsure, kept by the lines' words so it follows them into the branch and its PR |
| `symbol <name>` | Where a name of code is defined, and every line that uses it |
| `verdict` | What you said of the change: approved or not, what you checked, whose move it is. Read alone: no command sets it |
| `time` | How long you read each change, day by day, every project's: the app's timesheet |
| `notes`, `note` | Your review session's notes: your agent reads them, replies, and resolves each; or leaves one |
| `tour`, `prereview` | What your agent writes for you: the walk through the change, and a fresh agent's `✓`, `?` or `✗` on each place. Whole, or one step at a time, checked against the change |
| `prs`, `pr` | The PRs of every repo here: state, checks, stack, conflicts, and the links drawn between them |
| `task`, `order` | A branch's line in the merge order, and that order of every PR open |
| `pr write` | Opens the branch's PR, or writes the open one's text again: your agent's words, its flows, flags and files |
| `check <body.md>` | Fails when a PR's body leaves a flag unanswered; `--commit <message file>` is the commit-msg hook's |
| `files <base> <url> [<body.md>]` | The changed files as a tree of links, written under the body's `## Changed files` |
| `app [--review]` | The app, for the outermost repo around here; `--review` opens it at the change here |
| `draw [<file>]` | A tree, from what comes in (a reply pasted, `pbpaste`), on a page of its own in the app, or the file or the change its fence names |
| `diff <before> <after>` | A diff tree for each tree that changed between two files, or two `<rev>:<path>` |
| `clean`, `remove` | What's stale in the store, deleted with `--yes`, never marks or notes; and the whole store, after a y/N. Never a tree doc |

`review` takes a branch (its commits since it left `main`, in the repo and each submodule with that branch), a worktree's uncommitted changes (a path, starting with `.` or `/`) or a commit; `commit:<from>..<to>` names a range, as for a stacked PR; with no word, the branch here when it has commits of its own, else the uncommitted changes. `review --body` prints the parts of a PR's body: `## Flow` with each flow's diff tree, `## Flags` with their answers, `## Doubts` when the agent recorded any on the change, and the `## Changed files` heading `files` writes under. GitHub takes at most 65,536 characters in a body, so the docs past half of that go in comments headed `## Flow, continued`; a workspace's PR links each repo's own PR for the branch in place of its flows. Notes and tours are kept in the outermost repo's git folder, so they reach a workspace's submodules and their worktrees; the store has a format version, and treefy migrates an older one as it opens it.

## Any agent: `treefy mcp`

`treefy mcp` gives any MCP client the same commands over stdio, in two tools: `read`, for those that change nothing, and `write`. Each call names its repo and the command's words, as `["node", "get", "docs/upload.md#Send it"]`. For VS Code's agents, add it to `.vscode/mcp.json` in the repo, or to your own MCP settings:

```json
{
  "servers": {
    "treefy": { "type": "stdio", "command": "treefy", "args": ["mcp"] }
  }
}
```

## The Claude Code plugin

The repository is a Claude Code plugin that does three things:

- **It draws the trees in Claude's replies**, in Claude's desktop app, as the app draws them: rails and dots, steps and options as badges, code as chips, a diff tree in diff colors. Long lines wrap, the rails running down beside them. Press a step's badge, or a node's dot, to fold it, click a row to highlight the one you're on, or pick a legend's marker to filter by it (again, to show the whole tree); on the desktop a marker's pill names it when you point at it. On the desktop, **Open in treefy** beside a tree shows it on a page of its own in the app, whole and in full (`treefy draw`); a tree copied from anywhere draws there too, pasted into the app. The terminal and the editors show the same tree as text, and so does Claude's phone app for now: over Remote Control it doesn't ask a session to draw its replies, so the plugin is never asked (it draws there as soon as the app does).
- **It carries the treefy skill**, which has Claude answer in trees, keep your tree docs true, put the flows in every PR, start from `treefy next`, read your notes (the plugin hands the open ones over as a session starts) and resolve each with what it did, and, when you ask, set treefy up in a repo. While it works it records where it guessed (`treefy doubt`), and before your review a fresh agent pre-reviews the change (`treefy prereview`). When a PR's work is done, it runs `treefy ready` and does what is left. After long work done on its own, it ends with one tree of the whole session: what it did, what it decided and what is left.
- **It guards the tree docs**, on every surface: Claude's edit of a tree doc, or of treefy's store, is refused, naming the `treefy` verb that writes it; its first edit of any other file brings it the tree-doc nodes that name the file (must-read ones asking for doubts), and its stop is held once with what `treefy ready` still lists for its branch (its open flags, before the first commit). For those two it asks the `treefy` you installed and says nothing without it.

The skill runs the `treefy` command you installed, and tells Claude how to install it when it's missing; its PR step uses the GitHub CLI (`gh`).

| From | Install |
| --- | --- |
| Claude Code's prompt | `/plugin install treefy --marketplace Ouzx/treefy`, then `y` to add the marketplace and pick a scope |
| A shell | `claude plugin install treefy --marketplace Ouzx/treefy` |
| Claude's desktop app | **+** by the prompt box, **Plugins**, **Add marketplace** with `Ouzx/treefy`, then **Add plugin**; for its new versions, turn on **Sync automatically** for it under [your plugins](https://claude.ai/customize/plugins), **Add**, **Manage marketplaces** |
| One session, to try it | `claude --plugin-dir /path/to/treefy` |

## Questions

| Question | Answer |
| --- | --- |
| Is it an editor? | No. treefy reads and reviews; `.` opens VS Code at the line you're on, and the box opens it on GitHub |
| Who keeps the tree docs up to date? | Your agent, as it writes the code: the skill has it read the tree docs a change touches first, update them in the same change through treefy's verbs, which check them, and run `treefy review` before committing |
| Do I need Claude? | No. The app and the CLI work on any repo, whoever wrote the code; any agent can run the CLI or use `treefy mcp`. The plugin and its skill are Claude Code's |
| Does it send my code anywhere? | No. The app and the CLI run on your machine and collect no data: no telemetry, no account. If you ask it to, by **Record how I use treefy** in the settings, the app writes how you use it, never a name, a path or a word, to a file on your computer, for you alone; off at first, and sent nowhere. They read your repos with git; PRs come through GitHub's own CLI, `gh`, signed in as you |
| Does it need GitHub? | Only for PRs: their checks, reviews and merging. Branches, worktrees and commits review with git alone |
| Which languages? | Any. A node names a file, a line or a symbol, and treefy finds a symbol the way most languages define one: `function`, `def`, `fn`, `func`, `class`, `const` and their like |
| Which systems? | macOS on Apple silicon and Intel, Linux on x64 and ARM64, Windows on x64 |
| What does it cost? | Nothing, now or later: MIT, no account, no plan |

## Docs

- [FORMAT.md](FORMAT.md): the tree format, tree docs and the review, rule by rule.
- [docs/index.md](docs/index.md): treefy's own flows, as tree docs under the root tree: [the app](docs/web.md), [the review](docs/review.md), [notes and tours](docs/notes.md), [a tree in a reply](docs/reply.md), [agents' tools](docs/agents.md), [releasing](docs/release.md). The site's Workers and packages, as Orkide keeps them, are tree docs too, under [docs/flows/](docs/flows/index.md), so the whole repo is covered.
- [design/](design/README.md): the plan, the decisions and where the work stands.
- [CLAUDE.md](CLAUDE.md): where agents working on treefy start.

## Develop

```bash
pnpm install
pnpm check
pnpm typecheck
pnpm test
pnpm test:mod
pnpm build
bun apps/cli/treefy.ts app
```

The repository is an [Orkide](https://github.com/Ouzx/orkide) monorepo, Orkide its `upstream`: pnpm workspaces, turbo, Vitest and Ultracite. treefy's parts are `packages/core` (the core every part runs on, to the spec in FORMAT.md), `apps/cli`, `apps/local` (the app and its server) and the plugin at the root (`mod/`, `skills/`), beside the site's Workers, `apps/web` and `apps/api`. `pnpm test` runs every package's tests and `pnpm test:mod` the plugin's, through `claude plugin test`. Bun runs the CLI and the local server from a plain clone, with no packages installed; it isn't the test runner. From source, the first `treefy app` installs the UI's packages with pnpm where they're missing and builds it into `apps/local/dist` with Vite. A snapshot page holds the app and a repo's reviews in one HTML file, as the previews do: `cd apps/local && bun run build`, then `bun apps/local/snapshot.ts --out page.html <repo>`. How a release is made is in [docs/release.md](docs/release.md).

The pictures in this README are this checkout's app on [treefy-samples](https://github.com/Ouzx/treefy-samples), captured headless with `pnpm --filter @orkide/web capture`, then encoded with `pnpm --filter @orkide/web media` ([docs/media-prompts.md](docs/media-prompts.md)).

## Limits

- The binaries are unsigned: on Windows, SmartScreen warns the first time (**More info**, then **Run anyway**); on macOS, if one won't run, **System Settings → Privacy & Security → Open Anyway**.
- The app is checked on Linux; its window, folder dialog and keys haven't been tried on a real Mac or Windows machine yet.
- A renamed file shows in a PR's changed files as a delete and an add.
- The app's phone layout is checked in a headless browser at phone widths, not on a real phone.

## License

MIT, in [LICENSE](LICENSE). If treefy helps your work, [CITATION.cff](CITATION.cff) says how to cite it; that is a request, not a condition.
