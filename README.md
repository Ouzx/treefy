<h1 align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/media/readme/banner-dark.webp">
    <img alt="treefy" src="apps/web/public/media/readme/banner-light.webp">
  </picture>
</h1>

<p align="center">
  <b>PR and codebase review for agentic development.</b><br>
  Each repo keeps its flows as plain-text trees beside the code they explain,<br>
  and a review starts from the flow a change touches, not from a wall of diffs.
</p>

<p align="center">
  <a href="https://github.com/Ouzx/treefy/releases/latest"><img alt="Latest release" src="https://img.shields.io/github/v/release/Ouzx/treefy?label=release&color=0068e0"></a>
  <a href="https://github.com/Ouzx/treefy/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/Ouzx/treefy/actions/workflows/ci.yml/badge.svg?branch=main"></a>
  <a href="LICENSE"><img alt="MIT license" src="https://img.shields.io/github/license/Ouzx/treefy?color=1a7f37"></a>
</p>

<p align="center">
  <a href="https://treefy.ouzx.me">Website</a> ·
  <a href="#install">Install</a> ·
  <a href="https://treefy.ouzx.me/try/hyper-sync">Try it on a sample repo</a> ·
  <a href="FORMAT.md">The tree format</a> ·
  <a href="docs/index.md">Docs</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/media/readme/tour-dark.webp">
  <img alt="A walk through the app on hyper-sync, a sample repo: the inbox, a change read by its flows with a node's code beside it, the PR atlas, the atlas of tree docs, an agent's tour, and a note left in the review session" src="apps/web/public/media/readme/tour-light.webp">
</picture>

treefy is the `treefy` command and the app, installed together. A repo keeps its flows as **tree docs**, Markdown files whose first block is a plain-text tree (`├──`, `└──`, `│`) whose nodes name the code behind each step. `treefy review` reads a change beside the tree docs that explain it and flags what doesn't match: code no node explains, a node changed with no code behind it, a reference gone stale. The app shows it all in a window of its own: what waits on you, each change by its flows, the PRs as a map, your agent's tour and the notes you leave it.

The Claude Code plugin draws the trees in Claude's replies, and its skill keeps your repo's tree docs; any other agent gets treefy's tools from `treefy mcp`. Everything runs on your machine, on your repos, free under the MIT license. The app and the CLI collect no data: no telemetry, no account, nothing sent to us.

## Install

On Linux and macOS:

```bash
curl -fsSL https://treefy.ouzx.me/install.sh | sh
```

On Windows, in PowerShell:

```powershell
irm https://treefy.ouzx.me/install.ps1 | iex
```

One install puts in the CLI and the app together: the `treefy` command, and the app in your app menu (with a desktop shortcut on macOS and Windows). The command goes in `~/.local/bin` on Linux and macOS, and in `%LOCALAPPDATA%\Programs\treefy` on Windows, on your PATH; the app is a menu entry on Linux, `treefy.app` in `~/Applications` on macOS and a Start menu entry on Windows. Each file is checked against the release's `SHA256SUMS` before anything is installed. `TREEFY_VERSION` installs another version, and `TREEFY_INSTALL` puts the command in another folder. The [latest release](https://github.com/Ouzx/treefy/releases/latest) holds the binary for every OS, to install by hand.

No Chrome, Edge or Brave? The app opens in your default browser instead.

## Who it's for

```tree Who treefy is for
Who writes the code, and who reads it?
├── Your agent writes it, and you don't read it → the Claude plugin: what it did and why, as trees
├── Your agent writes it, and you review it → the app, with the plugin
└── You write it yourself → you don't need treefy
```

Building with agents? If you don't read the code, the Claude plugin draws what your agent did, and the decisions you made on the way, as trees you read in a minute. If you still review it, the app shows each change by the flows it touches: agents rarely slip on syntax or logic now, so reading every line at the rate they write is the wrong job. Your agent keeps those flows up to date as it writes the code.

## Quick start

1. **Open the app** from your app menu. With no repo connected yet, it asks for one: a folder on your machine, or a GitHub repo by its link. Or start it in a repo:

   ```bash
   cd your-repo
   treefy app
   ```

   Run it again in another repo and the app already running takes that repo and shows it: one app, however often you start it.

2. **Add the Claude Code plugin** at Claude Code's prompt, for the trees in Claude's replies and the skill that keeps your tree docs:

   ```text
   /plugin install treefy --marketplace Ouzx/treefy
   ```

Not ready to install? The previews run the real app on public sample repos: [hyper-sync](https://treefy.ouzx.me/try/hyper-sync), [ouzx.me](https://treefy.ouzx.me/try/ouzx-me) and [treefy itself](https://treefy.ouzx.me/try/treefy).

## The app

`treefy app` serves the outermost repo around the folder it starts in (a submodule's or a worktree's workspace) at `http://127.0.0.1:8733`. Opened from the app menu, outside any repo, it serves the repos you connected before; with none yet, it opens on the form that connects one. More join from the project switcher: **Browse…** picks a folder in your system's dialog, and **GitHub link…** takes a link that `gh` clones once; a repo with submodules checked out offers to connect them as repos of their own. The repos you connect are kept in `~/.config/treefy/repos.json` (`$XDG_CONFIG_HOME/treefy` when that is set), so the next `treefy app` serves them too. `⌘K` searches everything, `?` lists the keys and `P` opens the settings; the keys are laid out as a game's: the number row for the views, W A S D to move, Space to mark. The pictures here are the app on [hyper-sync](https://treefy.ouzx.me/try/hyper-sync), a sample repo.

### Overview: what waits on you

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/media/readme/overview-dark.webp">
  <img alt="The Overview of hyper-sync: the tree docs in numbers, an inbox of PRs by whose turn it is, each with its flows, lines and flags, and the repo's health" src="apps/web/public/media/readme/overview-light.webp">
</picture>

Every branch, worktree and PR in one inbox, by whose move it waits on: your turn, the agent's, ready to merge, in progress, merged lately. Each row says why it sits there and offers what's next. Beside it, the repo's health (the tree docs the root tree reaches, the flows changed in more than one place) and a small atlas.

### Review a change by its flows

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/media/readme/review-dark.webp">
  <img alt="Reviewing a PR: the root tree on the left, the Settings flow as a diff tree with its added Toggle node picked, and the code that node explains on the right" src="apps/web/public/media/readme/review-light.webp">
</picture>

The root tree, every doc's review state in it; the flow a change touches as a diff tree; and the code changes each node explains. Press a node and its changes come up; check each one off. Code no node explains is flagged, so nothing slips through unread. A stacked PR shows its stack above, a map draws each flow's nodes against the files, and each flag takes an answer: the PR body the app writes carries them, and passes `treefy check` once every flag has one.

### The PR atlas

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/media/readme/prs-dark.webp">
  <img alt="The PR atlas: five PRs as colored lines off main, two of them stacked, each with its checks" src="apps/web/public/media/readme/prs-light.webp">
</picture>

Open PRs, drafts, stacks and local branches as lines off the branch they merge into, as a subway map draws them, with their checks, conflicts and restacks. **Merge when ready**, **Restack** and **Clean up** each ask first and say exactly what will change.

### Files

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/media/readme/files-dark.webp">
  <img alt="Files: src/daemon/ipc.rs as a PR leaves it, its lines under the nodes that name them, with the file's outline beside it" src="apps/web/public/media/readme/files-light.webp">
</picture>

Every file as VS Code's explorer lists them, and a file with each line under the nodes whose symbol holds it. Blame, a line's history, where a name is defined and where it's used, and a search of the code and its history are a key away.

### The Wizard: your agent's tour

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/media/readme/wizard-dark.webp">
  <img alt="The Wizard playing an agent's tour of a PR: its steps down the side, the step's words, its node in its flow and the code it changed" src="apps/web/public/media/readme/wizard-light.webp">
</picture>

The tour your agent wrote with `treefy tour --write`, a step at a time: its words, the node in its flow, and the changes to check. With no tour written, the Wizard walks every node with something to review, the core first.

### The review session

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/media/readme/session-dark.webp">
  <img alt="The review session floating over a review: a question the agent answered, a must-fix and an FYI, each on its place in the change" src="apps/web/public/media/readme/session-light.webp">
</picture>

Notes for your agent, in the order you write them: on a node, a change, some lines or nothing, each a must-fix, a question or an FYI. The session floats on every page; press `c` on what you picked, or write straight in. Your agent reads the session you have open with `treefy notes`, so you never pass it an id, and resolves each note with a reply the app shows beside yours. A must-fix keeps the change from approval while it's open.

## How tree docs work

A tree doc is a Markdown file whose first block after its title is a tree. A node names the code behind it, a file, a symbol or a line; a `[[wikilink]]` opens another tree doc in place under the node; a `## ` section holds the words a node needs, headed by its label.

````markdown
# Uploads

```text
Upload job: send each batch before its window closes
├── 1. pick the batch → src/upload.ts#nextBatch
└── 2. send it → src/upload.ts#send ← see [[retry rules]]
```

## send it

Up to 5 uploads at once; a failure retries by the rules in the other doc.
````

The root tree, `docs/index.md` (or `index.md`), reaches every other doc; the app's Docs tab draws them as an atlas, lit along the paths to a change.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/web/public/media/readme/docs-dark.webp">
  <img alt="The atlas of hyper-sync's tree docs: the root tree in the middle, the docs a PR changes ringed, the paths to them lit, and the one doc the root can't reach marked" src="apps/web/public/media/readme/docs-light.webp">
</picture>

A review links each hunk to the nodes whose code it changes, by symbol or by path, and draws each flow the change touches as a diff tree:

```diff
 Upload job: send each batch before its window closes
 ├── 1. pick the batch → src/upload.ts#nextBatch
+│     newest first, 20 at most
 ├── 2. send it → src/upload.ts#send ← see [[retry rules]]
+└── 3. mark them sent → src/upload.ts#markSent
```

Then it flags what doesn't match:

| Flag | When |
| --- | --- |
| unexplained | A change to code links to no node; tests and Markdown need none |
| unbacked | A node added, removed or changed has no code change behind it |
| stale | A reference names a file, symbol, line, tree doc or node that isn't there |
| orphan | A section names no node |
| unreachable | The root tree can't reach a tree doc |
| overlap | Another worktree changes a tree doc this change touches |

The format, the review and every rule, each with its test, are in [FORMAT.md](FORMAT.md).

## The CLI

| Command | What it does |
| --- | --- |
| `treefy app [--port N] [--no-open] [--review]` | The app, for the outermost repo around here; `--review` opens it at the change `treefy review` reads |
| `treefy review [<branch> \| <worktree> \| <commit>] [--json \| --body]` | A change beside its tree docs: each flow it touches as a diff tree, the flags, each hunk with its nodes. With no word, the branch here when it has commits of its own, else the uncommitted changes |
| `treefy check <body.md> [<branch> \| <worktree> \| <commit>]` | Fails when a PR body leaves a flag unanswered; answer each as `- <flag> → <answer>` |
| `treefy files <base> <url> [<body.md>]` | The files changed since the branch left `<base>`, as a tree linked to the PR's diff page, written under the body's `## Changed files` |
| `treefy docs [<path>...]` | The tree docs whose nodes name these files, with those nodes; with none, every tree doc |
| `treefy diff <before> <after>` | A diff tree for each tree that changed between two files, or two `<rev>:<path>` |
| `treefy notes [--session <id> \| --all] [--json]` | The open notes of the review session open in the app; `--sessions` lists the sessions |
| `treefy notes --resolve <id> [--reply <text>]` | Marks a note resolved, with the reply the app shows beside it |
| `treefy tour [<branch> \| <worktree> \| <commit>] [--write <tour.md>]` | Checks a tour against the change's review and saves it for the Wizard, or prints the one saved |
| `treefy mcp` | treefy's tools for any MCP client, over stdio |
| `treefy --version` | The version |

`review` takes a branch (its commits since it left `main`, in the repo and each submodule with that branch), a worktree's uncommitted changes (a path, starting with `.` or `/`) or a commit; `commit:<from>..<to>` names a range, as for a stacked PR. `review --body` prints the parts of a PR's body: `## Flow` with each flow's diff tree, `## Flags` to answer, and the `## Changed files` heading `files` writes under. Notes and tours are kept in the outermost repo, so they reach a workspace's submodules and their worktrees.

## Give any agent treefy's tools

`treefy mcp` serves five tools to any MCP client over stdio, each call naming its repo: `notes`, `resolve`, `tour`, `review` and `docs`. For VS Code's agents, add it to `.vscode/mcp.json` in the repo, or to your own MCP settings:

```json
{
  "servers": {
    "treefy": { "type": "stdio", "command": "treefy", "args": ["mcp"] }
  }
}
```

## The Claude Code plugin

The repository is a Claude Code plugin: it draws the trees in Claude's replies, and its `treefy` skill keeps your repo's tree docs. At the prompt, `/plugin install treefy --marketplace Ouzx/treefy`, then `y` to add the marketplace and a scope; from a shell, `claude plugin install treefy --marketplace Ouzx/treefy`; in Claude's desktop app, **+** by the prompt box, **Plugins**, **Add marketplace** with `Ouzx/treefy`, then **Add plugin**. To try it for one session without installing: `claude --plugin-dir /path/to/treefy`.

The skill teaches Claude the tree format and to keep a repo's flows as tree docs, read before the code they cover changes and updated with it, and writes each PR's body from them: the flows it changes with their changes marked, every flag answered, and its changed files. Its commands run the `treefy` command, which it tells the agent to install when it's missing, and its PR step the GitHub CLI (`gh`). When you ask, it also sets treefy up in a repo: tree docs for the flows that change most, the root tree, and a line in the repo's agent instructions.

## Docs

- [FORMAT.md](FORMAT.md): the tree format, tree docs and the review, rule by rule.
- [docs/index.md](docs/index.md): treefy's own flows, as tree docs under the root tree: [the app](docs/web.md), [the review](docs/review.md), [notes and tours](docs/notes.md), [agents' tools](docs/agents.md), [releasing](docs/release.md).
- [design/](design/README.md): the plan, the decisions and the status.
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

The repository is an [Orkide](https://github.com/Ouzx/orkide) monorepo, Orkide its `upstream`: pnpm workspaces, turbo, Vitest and Ultracite. treefy's parts are `packages/core` (the core every part runs on, to the spec in FORMAT.md), `apps/cli`, `apps/local` (the app and its server) and the mod at the root, beside the site's Workers, `apps/web` and `apps/api`. `pnpm test` runs every package's tests and `pnpm test:mod` the mod's, with `claude plugin test` on every surface. Bun runs the CLI and the local server from a plain clone, with no packages installed; it isn't the test runner. From source, the first `treefy app` installs the UI's packages with [pnpm](https://pnpm.io) where they're missing and builds it into `apps/local/dist` with Vite. A snapshot page holds the app and a repo's reviews in one HTML file, as the previews do: `cd apps/local && bun run build`, then `bun apps/local/snapshot.ts --out page.html <repo>`. How a release is made is in [docs/release.md](docs/release.md).

The pictures in this README are the app on the public preview, captured headless with `pnpm --filter @orkide/web capture`, then encoded with `pnpm --filter @orkide/web media` ([docs/media-prompts.md](docs/media-prompts.md)).

## Limits

- The binaries are unsigned: on Windows, SmartScreen warns the first time (**More info**, then **Run anyway**); on macOS, if one won't run, **System Settings → Privacy & Security → Open Anyway**.
- A renamed file shows in a PR's changed files as a delete and an add.

## License

MIT, in [LICENSE](LICENSE). If treefy helps your work, [CITATION.cff](CITATION.cff) says how to cite it; that is a request, not a condition.
